import { SocialRolloutControls } from "./SocialRolloutControls";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import {
  readSocialOpsLocation,
  socialContentKinds,
  socialOpsHref,
  socialOpsPanels,
  type SocialContentKind,
} from "./socialOpsNavigation";
import { AdminLayout } from "./AdminLayout";
import { ListingImage, socialListingHref, type SocialListing } from "@/components/SocialMarketplace";
import { useAdmin } from "@/context/AdminContext";
import {
  activityButton,
  activityError,
  activityField,
  productPrice,
} from "@/lib/socialActivity";

type Overview = {
  counts: {
    profileReports: number;
    videoReports: number;
    videoReviews: number;
    copyrightCases: number;
    pendingUploads: number;
    staleUploads: number;
    weeklyPlays: number;
    activePlacements: number;
  };
};
type Usage = {
  observedAt: string;
  from: string;
  to: string;
  configured: boolean;
  analyticsConfigured: boolean;
  storage: { minutes: number; limit: number | null; videos: number } | null;
  deliveryMinutes: number | null;
};
type ProfileCase = {
  id: string;
  username: string;
  reason: string;
  createdAt: string;
};
type CopyrightCase = {
  id: string;
  contact: string;
  claimant: string;
  contentPath: string;
  work: string;
  createdAt: string;
  resolvedAt: string | null;
  outcome: "dismissed" | "actioned" | null;
  resolution: string | null;
};
type Signal = {
  orderId: string;
  code: string;
  signal: "creator_party_to_order" | "shared_payment_reference";
  status: string | null;
  createdAt: string;
};
type Request = <T>(
  path?: string,
  method?: string,
  body?: object,
  signal?: AbortSignal,
) => Promise<T>;

const readableCount = (value: number) =>
  new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 }).format(value);
const panel = "space-y-3 rounded-xl border bg-card p-4 text-card-foreground";

function useOpsRequest() {
  const { authFetch } = useAdmin();
  return useCallback(
    async <T,>(
      path = "",
      method = "GET",
      body?: object,
      signal?: AbortSignal,
    ): Promise<T> => {
      const response = await authFetch(`/api/admin/social-ops${path}`, {
        method,
        signal,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (response.status === 204) return undefined as T;
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          result?.error || "Social administration request failed.",
        );
      return result as T;
    },
    [authFetch],
  );
}

function useLoaded<T>(request: Request, path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true);
    setError("");
    setData(null);
    void request<T>(path, "GET", undefined, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(activityError(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [request, path, version]);
  return { data, error, busy, refresh: () => setVersion((value) => value + 1) };
}

function LoadState({ error, busy }: { error: string; busy: boolean }) {
  return (
    <>
      {busy && <p role="status">Loading…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function ResolveForm({
  onSave,
  choices,
}: {
  onSave: (note: string, outcome: string) => Promise<void>;
  choices?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await onSave(
        String(data.get("note") ?? ""),
        String(data.get("outcome") ?? ""),
      );
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={resolve} className="space-y-2">
      <fieldset disabled={busy} className="space-y-2">
        {choices && (
          <label className="block text-sm">
            Outcome
            <select
              name="outcome"
              className={activityField}
              required
              defaultValue=""
            >
              <option value="">Choose an outcome</option>
              <option value="actioned">Action completed</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </label>
        )}
        <label className="block text-sm">
          Review note
          <textarea
            name="note"
            required
            maxLength={500}
            rows={2}
            className={activityField}
          />
        </label>
        <button className={activityButton}>
          {busy ? "Saving…" : "Record review"}
        </button>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}

function OpsOverview({ request }: { request: Request }) {
  const { data, error, busy } = useLoaded<Overview>(request, "");
  return (
    <section className="space-y-4">
      <SocialRolloutControls />
      <LoadState error={error} busy={busy} />
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                ["Open profile reports", data.counts.profileReports],
                ["Open video reports", data.counts.videoReports],
                ["Videos awaiting moderation", data.counts.videoReviews],
                ["Open copyright cases", data.counts.copyrightCases],
                ["Pending uploads", data.counts.pendingUploads],
                ["Uploads waiting over an hour", data.counts.staleUploads],
                ["Play records in the last 7 days", data.counts.weeklyPlays],
                ["Active placements", data.counts.activePlacements],
              ] as const
            ).map(([label, value]) => (
              <div className={panel} key={label}>
                <dt className="text-sm">{label}</dt>
                <dd className="text-2xl font-bold">{readableCount(value)}</dd>
              </div>
            ))}
          </dl>
          <section className={panel}>
            <h2 className="font-bold">Related admin tools</h2>
            <div className="flex flex-wrap gap-2">
              <Link className={activityButton} href="/admin/social-shorts">
                Shorts moderation
              </Link>
              <Link className={activityButton} href="/admin/social-discovery">
                Placements and rewards
              </Link>
              <Link className={activityButton} href="/admin/affiliates">
                Affiliate ledger
              </Link>
              <Link className={activityButton} href="/admin/users">
                Account moderation
              </Link>
              <Link className={activityButton} href="/admin/feature-toggles">
                Feature toggles
              </Link>
            </div>
          </section>
        </>
      )}
    </section>
  );
}

type ContentRow = {
  id: string;
  title: string;
  status: string;
  createdAt: string;
  username: string;
};

function contentLink(kind: SocialContentKind, id: string) {
  const links: Partial<Record<SocialContentKind, string>> = {
    posts: "/social?post=",
    shorts: "/social/shorts?video=",
    stories: "/social?story=",
    polls: "/social/polls/",
    collections: "/collections/",
    creators: "/creators/",
  };
  return links[kind] ? links[kind] + encodeURIComponent(id) : null;
}

function ContentInventory({ request, kind }: { request: Request; kind: SocialContentKind }) {
  const [, navigate] = useLocation();
  const [input, setInput] = useState("");
  const [username, setUsername] = useState("");
  const [pagination, setPagination] = useState({ kind, page: 0 });
  const page = pagination.kind === kind ? pagination.page : 0;
  const setPage = (page: number) => setPagination({ kind, page });
  const { data, error, busy } = useLoaded<{
    items: ContentRow[];
    next: number | null;
  }>(
    request,
    `/content?kind=${kind}&page=${page}&username=${encodeURIComponent(username)}`,
  );
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Content inventory</h2>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(0);
          setUsername(input.trim().replace(/^@/, ""));
        }}
      >
        <label className="min-w-40 flex-1 text-sm">
          Content type
          <select
            className={activityField}
            value={kind}
            onChange={(event) => {
              navigate(socialOpsHref("content", event.target.value as SocialContentKind));
            }}
          >
            {socialContentKinds.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-40 flex-1 text-sm">
          Creator username
          <input
            className={activityField}
            value={input}
            maxLength={25}
            onChange={(event) => setInput(event.target.value)}
          />
        </label>
        <button className={activityButton}>Apply filter</button>
      </form>
      <LoadState error={error} busy={busy} />
      {data && !data.items.length && <p>No content matches this filter.</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {data?.items.map((item) => {
          const href = contentLink(kind, item.id);
          return (
            <li className={panel} key={item.id}>
              <p className="break-words font-bold">
                {item.title || "@" + item.username}
              </p>
              <p className="text-sm">
                @{item.username} · {item.status} ·{" "}
                {new Date(item.createdAt).toLocaleDateString()}
              </p>
              <p className="break-all text-sm">ID {item.id}</p>
              {href && (
                <Link className="text-sm underline" href={href}>
                  Open on storefront
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        {page > 0 && (
          <button
            className={activityButton}
            disabled={busy}
            onClick={() => setPage(page - 1)}
          >
            Previous page
          </button>
        )}
        {data?.next != null && (
          <button
            className={activityButton}
            disabled={busy}
            onClick={() => setPage(data.next!)}
          >
            Next page
          </button>
        )}
      </div>
    </section>
  );
}

function ProfileQueue({ request }: { request: Request }) {
  const [after, setAfter] = useState<string | null>(null);
  const { data, error, busy, refresh } = useLoaded<{
    cases: ProfileCase[];
    next: string | null;
  }>(request, `/profiles${after ? `?after=${after}` : ""}`);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Profile reports</h2>
      <LoadState error={error} busy={busy} />
      {data && !data.cases.length && (
        <p>No open profile reports on this page.</p>
      )}
      {data?.cases.map((item) => (
        <article key={item.id} className={panel}>
          <p className="font-bold">
            @{item.username} · {item.reason}
          </p>
          <p className="text-sm">{new Date(item.createdAt).toLocaleString()}</p>
          <Link className="text-sm underline" href="/admin/users">
            Open account moderation
          </Link>
          <ResolveForm
            onSave={async (note) => {
              await request(`/profiles/${item.id}`, "PATCH", { note });
              refresh();
            }}
          />
        </article>
      ))}
      <div className="flex gap-2">
        {after && (
          <button className={activityButton} onClick={() => setAfter(null)}>
            First page
          </button>
        )}
        {data?.next && (
          <button
            className={activityButton}
            onClick={() => setAfter(data.next)}
          >
            Next page
          </button>
        )}
      </div>
    </section>
  );
}

function CopyrightQueue({ request }: { request: Request }) {
  const [closed, setClosed] = useState(false);
  const [page, setPage] = useState(0);
  const { data, error, busy, refresh } = useLoaded<{
    cases: CopyrightCase[];
    next: number | null;
  }>(request, `/copyright?closed=${closed ? "1" : "0"}&page=${page}`);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Copyright complaints</h2>
      <div className="flex flex-wrap gap-2">
        {[false, true].map((value) => (
          <button
            className={activityButton}
            key={String(value)}
            aria-pressed={closed === value}
            onClick={() => {
              setClosed(value);
              setPage(0);
            }}
          >
            {value ? "Resolved" : "Open"}
          </button>
        ))}
      </div>
      <LoadState error={error} busy={busy} />
      {data && !data.cases.length && (
        <p>No {closed ? "resolved" : "open"} complaints on this page.</p>
      )}
      {data?.cases.map((item) => (
        <article key={item.id} className={panel}>
          <h3 className="break-words font-bold">{item.claimant}</h3>
          <p className="break-all text-sm">
            {item.contact} · {new Date(item.createdAt).toLocaleString()}
          </p>
          <p className="break-all text-sm">Reference {item.id}</p>
          <a
            className="text-sm underline"
            href={item.contentPath}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open reported content
          </a>
          <p className="whitespace-pre-wrap break-words text-sm">{item.work}</p>
          {closed ? (
            <p className="break-words text-sm">
              {item.outcome === "actioned" ? "Action completed" : "Dismissed"} ·{" "}
              {item.resolution}
            </p>
          ) : (
            <ResolveForm
              choices
              onSave={async (note, outcome) => {
                await request(`/copyright/${item.id}`, "PATCH", {
                  note,
                  outcome,
                });
                refresh();
              }}
            />
          )}
        </article>
      ))}
      <div className="flex gap-2">
        {page > 0 && (
          <button className={activityButton} onClick={() => setPage(page - 1)}>
            Previous page
          </button>
        )}
        {data?.next != null && (
          <button
            className={activityButton}
            onClick={() => setPage(data.next!)}
          >
            Next page
          </button>
        )}
      </div>
    </section>
  );
}

function CommissionQueue({ request }: { request: Request }) {
  const { data, error, busy, refresh } = useLoaded<{ signals: Signal[] }>(
    request,
    "/commission-signals",
  );
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Commission signals</h2>
      <p className="text-sm">
        Review signals from the past 30 days. Use the Affiliate ledger for
        payment or commission actions.
      </p>
      <Link className={activityButton} href="/admin/affiliates">
        Open Affiliate ledger
      </Link>
      <LoadState error={error} busy={busy} />
      {data && !data.signals.length && <p>No open commission signals.</p>}
      {data?.signals.map((item) => (
        <article key={`${item.orderId}:${item.signal}`} className={panel}>
          <h3 className="font-bold">
            {item.signal === "creator_party_to_order"
              ? "Creator is a party to the order"
              : "Payment reference spans different buyers or affiliates"}
          </h3>
          <p className="break-all text-sm">
            Order {item.orderId} · Affiliate {item.code} ·{" "}
            {item.status ?? "Unverified"} ·{" "}
            {new Date(item.createdAt).toLocaleDateString()}
          </p>
          <ResolveForm
            onSave={async (note) => {
              await request("/commission-signals/review", "POST", {
                orderId: item.orderId,
                signal: item.signal,
                note,
              });
              refresh();
            }}
          />
        </article>
      ))}
    </section>
  );
}

function MediaUsage({ request }: { request: Request }) {
  const { data, error, busy, refresh } = useLoaded<Usage>(request, "/media");
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-bold">Cloudflare Stream usage</h2>
        <button className={activityButton} disabled={busy} onClick={refresh}>
          Refresh
        </button>
      </div>
      <LoadState error={error} busy={busy} />
      {data && (
        <>
          <p className="text-sm">
            Account-wide figures. Last checked{" "}
            {new Date(data.observedAt).toLocaleString()}.
          </p>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className={panel}>
              <dt className="font-bold">Storage</dt>
              <dd>
                {data.storage
                  ? `${readableCount(data.storage.minutes)} minutes across ${readableCount(data.storage.videos)} videos`
                  : "Unavailable"}
              </dd>
              {data.storage?.limit != null && (
                <dd className="text-sm">
                  Plan capacity {readableCount(data.storage.limit)} minutes
                </dd>
              )}
            </div>
            <div className={panel}>
              <dt className="font-bold">Delivery</dt>
              <dd>
                {data.deliveryMinutes != null
                  ? `${readableCount(data.deliveryMinutes)} minutes delivered`
                  : "Unavailable"}
              </dd>
              <dd className="text-sm">
                {data.from} through {data.to} UTC, end date excluded
              </dd>
            </div>
          </dl>
          {(!data.configured || !data.analyticsConfigured) && (
            <p role="status">Stream or analytics credentials are missing.</p>
          )}
        </>
      )}
    </section>
  );
}

type ListingDraft = { id: number; body: string; product: SocialListing; selected: boolean };

function ListingGenerator({ request }: { request: Request }) {
  const [drafts, setDrafts] = useState<ListingDraft[]>([]);
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const selected = drafts.filter(draft => draft.selected);

  async function preview() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await request<{ drafts: Omit<ListingDraft, "selected">[] }>("/listing-generator");
      setDrafts(result.drafts.map(draft => ({ ...draft, selected: true })));
      if (!result.drafts.length) setMessage("No eligible listings are available for a new spotlight.");
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }

  async function publish(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await request<{ published: number[]; skipped: number }>("/listing-generator", "POST", {
        username: username.trim().replace(/^@/, ""),
        drafts: selected.map(({ id, body }) => ({ id, body })),
      });
      const submitted = new Set(selected.map(draft => draft.id));
      setDrafts(previous => previous.filter(draft => !submitted.has(draft.id)));
      setMessage(`Published ${result.published.length} to the Social feed. ${result.skipped ? `${result.skipped} skipped because the listing was unavailable or already featured.` : ""}`.trim());
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }

  function update(id: number, changes: Partial<Pick<ListingDraft, "body" | "selected">>) {
    setDrafts(previous => previous.map(draft => draft.id === id ? { ...draft, ...changes } : draft));
  }

  return (
    <form className={panel} onSubmit={publish} aria-busy={busy}>
      <h2 className="text-lg font-semibold">Social listing generator</h2>
      <p className="text-sm text-muted-foreground">Preview up to 10 recent listings, edit the captions and publish the selected spotlights to the Social feed.</p>
      <button className={activityButton} type="button" disabled={busy || drafts.length > 0} onClick={preview}>Generate previews</button>
      {drafts.length > 0 && (
        <fieldset className="space-y-3" disabled={busy}>
          <legend className="sr-only">Review listing posts</legend>
          <label className="block text-sm font-medium">
            Bazunk publishing profile
            <input className={activityField} value={username} onChange={event => setUsername(event.target.value)} placeholder="@bazunk" maxLength={31} required />
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            {drafts.map(draft => (
              <div key={draft.id} className="space-y-2 rounded-lg border p-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={draft.selected} onChange={event => update(draft.id, { selected: event.target.checked })} />
                  Include {draft.product.title}
                </label>
                <Link href={socialListingHref(draft.product)} className="flex items-center gap-3 text-sm">
                  <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-md bg-muted [&>img]:h-full [&>img]:w-full [&>img]:object-cover">
                    <ListingImage listing={draft.product} />
                  </span>
                  <span>{productPrice(draft.product)} · View listing</span>
                </Link>
                <label className="block text-sm">
                  Caption for {draft.product.title}
                  <textarea className={activityField} rows={2} maxLength={1000} value={draft.body} onChange={event => update(draft.id, { body: event.target.value })} />
                </label>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className={activityButton} disabled={!selected.length || selected.some(draft => !draft.body.trim())} type="submit">Publish selected ({selected.length})</button>
            <button className={activityButton} type="button" onClick={() => setDrafts([])}>Clear previews</button>
          </div>
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </form>
  );
}

export function AdminSocialOpsPage() {
  const request = useOpsRequest();
  const { panel: selected, kind } = readSocialOpsLocation(useSearch());
  return (
    <AdminLayout>
      <section className="mx-auto max-w-5xl space-y-4 p-4">
        <h1 className="text-2xl font-bold">Bazunk Social operations</h1>
        <nav
          className="flex flex-wrap gap-2"
          aria-label="Social operations sections"
        >
          {socialOpsPanels.map(([value, label]) => (
            <Link
              className={activityButton}
              aria-current={selected === value ? "page" : undefined}
              key={value}
              href={socialOpsHref(value)}
            >
              {label}
            </Link>
          ))}
        </nav>
        {selected === "overview" && <OpsOverview request={request} />}
        {selected === "content" && <ContentInventory request={request} kind={kind} />}
        {selected === "generator" && <ListingGenerator request={request} />}
        {selected === "profiles" && <ProfileQueue request={request} />}
        {selected === "copyright" && <CopyrightQueue request={request} />}
        {selected === "commissions" && <CommissionQueue request={request} />}
        {selected === "media" && <MediaUsage request={request} />}
        {selected === "settings" && <SocialRolloutControls />}
      </section>
    </AdminLayout>
  );
}
