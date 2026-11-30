import { CloudUpload, Clapperboard, ShoppingBag, ChevronUp, ChevronDown, Flag, Settings } from "lucide-react";
import { SocialLayout } from "@/components/SocialLayout";
import { useAuth } from "@clerk/react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ShortEngagement } from "@/components/ShortEngagement";
import { ShortPlayer, type ShortPlayback } from "@/components/ShortPlayer";
import {
  activityButton,
  activityError,
  activityField,
  productPrice,
  useSocialActivity,
  type ProductOption,
  type SocialProduct,
} from "@/lib/socialActivity";

type Kind = "short" | "unboxing";
type Short = {
  liked?: boolean;
  likeCount?: number;
  sponsor?: string | null;
  id: string;
  caption: string;
  kind: Kind;
  username: string;
  displayName: string;
  products: (SocialProduct | null)[];
};
type OwnShort = {
  id: string;
  caption: string;
  kind: Kind;
  status: string;
  failure: string | null;
  products: ProductOption[];
  analytics: {
    opens: number;
    plays: number;
    completions: number;
    productClicks: number;
  };
};
type Order = { id: string; title: string; deliveredAt: string };
const reports = [
  ["spam", "Spam"],
  ["abuse", "Abuse"],
  ["copyright", "Copyright"],
  ["unsafe", "Unsafe content"],
  ["other", "Other"],
];

async function checkVideo(file: File) {
  if (file.size > 100_000_000)
    throw new Error("Choose a video no larger than 100 MB.");
  const temporary = URL.createObjectURL(file);
  const video = document.createElement("video");
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("The video could not be read.")),
        8000,
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("Use a supported video such as MP4 or WebM."));
      };
      video.preload = "metadata";
      video.src = temporary;
    });
    if (
      video.videoHeight <= video.videoWidth ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      video.duration > 90
    ) {
      throw new Error("Choose a vertical video up to 90 seconds long.");
    }
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(temporary);
  }
}

function transferVideo(url: string, file: File, onProgress: (percent: number) => void, method: "POST" | "PUT" = "POST", headers?: Record<string, string>) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, url);
    for (const [name, value] of Object.entries(headers ?? {})) request.setRequestHeader(name, value);
    request.timeout = 300_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    };
    request.onload = () => request.status >= 200 && request.status < 300
      ? resolve() : reject(new Error("The video upload failed. Try uploading the file again."));
    request.onerror = () => reject(new Error("The video could not be uploaded. Check your connection and try again."));
    request.ontimeout = () => reject(new DOMException("The upload timed out.", "TimeoutError"));
    if (method === "PUT") {
      request.send(file);
    } else {
      const body = new FormData();
      body.set("file", file);
      request.send(body);
    }
  });
}

function ShortProductTags({ selected, setSelected }: {
  selected: ProductOption[];
  setSelected: React.Dispatch<React.SetStateAction<ProductOption[]>>;
}) {
  const request = useSocialActivity();
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search() {
    setBusy(true);
    setError("");
    try {
      const data = await request<{ products: ProductOption[] }>(
        `shorts/products?q=${encodeURIComponent(query)}`,
      );
      setProducts(data.products);
      if (!data.products.length) setError("No matching products.");
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <label className="flex-1">
                Tag up to five products
                <input
                  className={activityField}
                  type="search"
                  maxLength={80}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      if (query.trim().length >= 2) void search();
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className={activityButton}
                disabled={busy || query.trim().length < 2}
                onClick={() => void search()}
              >
                Search
              </button>
            </div>
            {error && <p role="status" className="text-sm">{error}</p>}
            {products.length > 0 && (
              <ul className="max-h-40 overflow-auto rounded-lg border p-2">
                {products.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="block w-full p-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                      disabled={
                        selected.length >= 5 ||
                        selected.some((product) => product.id === item.id)
                      }
                      onClick={() =>
                        setSelected((previous) => [...previous, item])
                      }
                    >
                      {item.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selected.map((item) => (
              <p key={item.id} className="text-sm">
                {item.title}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    setSelected((previous) =>
                      previous.filter((product) => product.id !== item.id),
                    )
                  }
                >
                  Remove
                </button>
              </p>
            ))}
          </div>
  );
}

function UploadForm({ onSaved }: { onSaved: () => void }) {
  const request = useSocialActivity();
  const [kind, setKind] = useState<Kind>("short");
  const [caption, setCaption] = useState("");
  const [video, setVideo] = useState<File | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [order, setOrder] = useState("");
  const [selected, setSelected] = useState<ProductOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploadStatus, setUploadStatus] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [limits, setLimits] = useState({ maxBytes: 100_000_000, mp4Only: false });
  useEffect(() => {
    const controller = new AbortController();
    void request<typeof limits>("shorts/upload-config", { signal: controller.signal })
      .then((config) => { if (!controller.signal.aborted) setLimits(config); })
      .catch(() => {});
    return () => controller.abort();
  }, [request]);
  const detailsReady = Boolean(caption.trim()) && (kind !== "unboxing" || Boolean(order));

  useEffect(() => {
    if (kind !== "unboxing") return;
    const controller = new AbortController();
    void request<{ orders: Order[] }>("shorts/orders", {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setOrders(data.orders);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(activityError(err));
      });
    return () => controller.abort();
  }, [kind, request]);

  async function upload(file: File) {
    if (busy || uploading.current || !detailsReady) return;
    uploading.current = true;
    setVideo(file);
    setBusy(true);
    setError("");
    let uploadId: string | undefined;
    try {
      setUploadStatus("Checking video…");
      if (file.size > limits.maxBytes)
        throw new Error(`Choose a video no larger than ${limits.maxBytes / 1_000_000} MB.`);
      if (limits.mp4Only && !/\.mp4$/i.test(file.name))
        throw new Error("Choose an H.264 MP4 video.");
      await checkVideo(file);
      setUploadStatus("Preparing upload…");
      const { uploadUrl, id, uploadMethod, uploadHeaders } = await request<{
        id: string;
        uploadUrl: string;
        uploadMethod?: "PUT";
        uploadHeaders?: Record<string, string>;
      }>("shorts/upload", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        body: {
          kind,
          caption,
          bytes: file.size,
          orderId: kind === "unboxing" ? order : undefined,
          productIds: kind === "short" ? selected.map((item) => item.id) : [],
        },
      });
      uploadId = id;
      setUploadStatus("Uploading video…");
      await transferVideo(uploadUrl, file, setProgress, uploadMethod, uploadHeaders);
      onSaved();
    } catch (err) {
      if (uploadId)
        void request(`shorts/${uploadId}/upload`, { method: "DELETE" }).catch(
          () => {},
        );
      setError(err instanceof DOMException && err.name === "TimeoutError"
        ? "The upload timed out. Try again."
        : activityError(err));
    } finally {
      uploading.current = false;
      setUploadStatus("");
      setProgress(null);
      setBusy(false);
    }
  }

  return (
    <form id="shorts-uploader" noValidate className="social-card social-upload-form" onSubmit={(event) => event.preventDefault()}>
      <h2 className="mb-2 text-xl font-bold">Upload a Short</h2>
      <p className="mb-4 text-sm text-muted-foreground">Add your details, then choose a vertical video. Upload starts immediately and the Short publishes after processing.</p>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block">
          Video type
          <select
            className={activityField}
            value={kind}
            onChange={(event) => {
              setError("");
              setKind(event.target.value as Kind);
            }}
          >
            <option value="short">Short</option>
            <option value="unboxing">Verified-purchase unboxing</option>
          </select>
        </label>
        <label className="block">
          Description
          <textarea
            className={activityField}
            maxLength={500}
            required
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
        {kind === "unboxing" ? (
          <label className="block">
            Delivered order
            <select
              className={activityField}
              required
              value={order}
              onChange={(event) => setOrder(event.target.value)}
            >
              <option value="">
                {orders.length ? "Choose an order" : "No eligible orders"}
              </option>
              {orders.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title} ·{" "}
                  {new Date(item.deliveredAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <ShortProductTags selected={selected} setSelected={setSelected} />
        )}
        {!detailsReady && <p className="text-sm text-muted-foreground">Enter a description{kind === "unboxing" ? " and select a delivered order" : ""} to choose a video.</p>}
        <div className="social-dropzone" onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (event.dataTransfer.files[0] && !busy) {
              if (detailsReady) void upload(event.dataTransfer.files[0]);
              else setError("Add a description and any required order details before choosing your video.");
            }
          }}>
          <CloudUpload size={32} aria-hidden="true" />
          <strong>Drag and drop a vertical video</strong>
          <span>{limits.mp4Only ? "H.264 MP4 · " : ""}Up to 90 seconds and {limits.maxBytes / 1_000_000} MB</span>
          <input hidden ref={videoInput} type="file" accept={limits.mp4Only ? "video/mp4,.mp4" : "video/*"} aria-label="Vertical video"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }} />
          <button type="button" className="social-button social-primary" disabled={!detailsReady} onClick={() => videoInput.current?.click()}>
            {video && error ? "Choose another video" : "Choose video"}
          </button>
          {video && <span className="max-w-full break-all">{video.name}</span>}
        </div>
        {video && error && !busy && (
          <button type="button" className="social-button" disabled={!detailsReady} onClick={() => void upload(video)}>Retry upload</button>
        )}
        <p role="status" className="text-sm">{uploadStatus}</p>
        {progress !== null && <div>
          <progress aria-label="Video upload progress" value={progress} max={100} />
          <span>{progress}%</span>
        </div>}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </fieldset>
    </form>
  );
}

function MyVideos({ revision }: { revision: number }) {
  const request = useSocialActivity();
  const [videos, setVideos] = useState<OwnShort[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const [removing, setRemoving] = useState<string | null>(null);

  const [editing, setEditing] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<ProductOption[]>([]);
  const [saving, setSaving] = useState(false);
  async function saveVideo(video: OwnShort) {
    if (saving || !description.trim()) return;
    setSaving(true);
    setError("");
    try {
      const updated = await request<Pick<OwnShort, "caption" | "status" | "products">>(`shorts/${video.id}`, {
        method: "PATCH", body: { caption: description, ...(video.kind === "short" ? { productIds: tags.map(tag => tag.id) } : {}) },
      });
      setVideos((current) => current.map((item) => item.id === video.id ? { ...item, ...updated } : item));
      setEditing(null);
    } catch (err) {
      setError(activityError(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    if (removing || !window.confirm("Remove this Short from Bazunk?")) return;
    setRemoving(id);
    setError("");
    try {
      await request(`shorts/${id}`, { method: "DELETE" });
      setVideos((current) => current.map((item) => item.id === id ? { ...item, status: "removed" } : item));
    } catch (err) {
      setError(activityError(err));
    } finally {
      setRemoving(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load() {
      try {
        const data = await request<{ videos: OwnShort[] }>("shorts/mine", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setVideos(data.videos);
        setError("");
        const pending = data.videos.filter(
          (video) => video.status === "uploading",
        );
        if (!pending.length) return;
        timer = window.setTimeout(() => void load(), 8000);
      } catch (err) {
        if (!controller.signal.aborted) setError(activityError(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [request, revision]);

  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">Approved affiliates can earn commission when a shopper buys a product tagged in their Short. <Link href="/affiliates/login" className="underline">View affiliate earnings</Link> or <Link href="/affiliates/apply" className="underline">apply to the programme</Link>.</p>
      {loading && <p role="status">Loading your videos…</p>}
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {!loading && !videos.length && !error && <p>No uploads yet.</p>}
      {videos.map((video) => (
        <article
          key={video.id}
          className="space-y-2 rounded-xl border bg-card p-4"
        >
          <p className="break-words font-semibold">{video.caption}</p>
          <p className="text-sm text-muted-foreground">
            {video.status === "uploading"
              ? "Uploading or processing"
              : video.status === "review"
                ? "Publishing shortly"
                : video.status}
          </p>
          {video.failure && (
            <p className="text-sm text-red-600">{video.failure}</p>
          )}
          {["published", "review"].includes(video.status) && (
            editing === video.id ? <form onSubmit={(event) => { event.preventDefault(); void saveVideo(video); }} className="space-y-2">
              <label className="block">Video description
                <textarea className={activityField} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} disabled={saving} />
              </label>
              {video.kind === "short" && <fieldset disabled={saving}><ShortProductTags selected={tags} setSelected={setTags} /></fieldset>}
              <button type="submit" className={activityButton} disabled={saving || !description.trim()}>Save video</button>
              <button type="button" className={activityButton} disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
            </form> : <div className="flex flex-wrap gap-2">
              <button type="button" className={activityButton} disabled={removing !== null || saving}
                onClick={() => { setEditing(video.id); setDescription(video.caption); setTags(video.products ?? []); }}>Edit video</button>
              <button type="button" className={activityButton} disabled={removing !== null || saving} onClick={() => void remove(video.id)}>
                {removing === video.id ? "Removing…" : "Remove video"}
              </button>
            </div>
          )}
          {["published", "removed"].includes(video.status) && (
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {Object.entries({
                "Unique opens": video.analytics.opens,
                "Unique plays": video.analytics.plays,
                Completions: video.analytics.completions,
                "Product clicks": video.analytics.productClicks,
              }).map(([label, total]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="font-semibold">{total}</dd>
                </div>
              ))}
            </dl>
          )}
        </article>
      ))}
    </section>
  );
}

type VideoPreferences = {videoAutoplay?: boolean;videoMuted?: boolean;videoLoop?: boolean;videoDataSaver?: boolean};
function ShortCard({ video, active, preferences }: { video: Short; active: boolean; preferences: VideoPreferences }) {
  const request = useSocialActivity();
  const [media, setMedia] = useState<ShortPlayback | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState("spam");
  const [notice, setNotice] = useState("");
  const [playbackAttempt, setPlaybackAttempt] = useState(0);

  useEffect(() => {
    if (!active) {
      setMedia(null);
      setBusy(false);
      return;
    }
    const requestController = new AbortController();
    setBusy(true);
    setNotice("");
    void request<ShortPlayback>(`shorts/${video.id}/playback`, {
      signal: requestController.signal,
    }).then((data) => {
      if (!requestController.signal.aborted) setMedia(data);
    }).catch((err) => {
      if (!requestController.signal.aborted) setNotice(activityError(err));
    }).finally(() => {
      if (!requestController.signal.aborted) setBusy(false);
    });
    return () => requestController.abort();
  }, [active, playbackAttempt, request, video.id]);

  const track = (kind: string, listingId?: number) => {
    void request(`shorts/${video.id}/events`, {
      method: "POST",
      body: { kind, listingId },
    }).catch(() => {});
  };

  return (
    <article
      data-short-id={video.id}
      aria-label={`Video by ${video.displayName}`}
      className="social-short-entry min-h-full snap-start space-y-2 rounded-2xl border p-3"
    >
      <p className="font-bold">
        {video.displayName}{" "}
        <span className="text-sm font-normal">@{video.username}</span>
      </p>
      {video.sponsor && (
        <p className="text-sm font-semibold">Sponsored by {video.sponsor}</p>
      )}
      {video.kind === "unboxing" && (
        <p className="text-sm font-semibold text-[#4A5CE8]">
          Verified-purchase unboxing
        </p>
      )}
      <div className="relative">
        {media && active ? (
          <ShortPlayer
            key={media.manifest}
            media={media}
            preferences={preferences}
            title={`Short by ${video.displayName}`}
            onPlay={() => { track("open"); track("play"); }}
            onEnded={() => track("complete")}
          />
        ) : (
          <div className="grid h-[min(43dvh,360px)] place-items-center rounded-xl bg-black text-white">
            {active && !busy ? (
              <button type="button" className={activityButton} onClick={() => setPlaybackAttempt((value) => value + 1)}>
                Retry loading video
              </button>
            ) : active ? <p role="status">Loading preview…</p> : null}
          </div>
        )}
        {video.products.some((product) => product?.available) && (
          <details className="absolute right-2 top-2 z-10 max-w-[85%] rounded-lg bg-black/90 p-2 text-white">
            <summary className="cursor-pointer px-2 py-1 text-sm font-semibold">
              <ShoppingBag size={16} className="mr-1 inline text-orange-400" aria-hidden="true" />Shop products
            </summary>
            <div className="mt-2 flex max-h-36 flex-col gap-1 overflow-auto">
              <p className="px-2 text-xs">The creator may earn commission on eligible purchases.</p>
              {video.products.flatMap((product) =>
                product?.available
                  ? [
                      <a
                        key={product.id}
                        className={activityButton}
                        href={`/listing/${encodeURIComponent(product.path)}`}
                        onClick={event => {
                          track("product", product.id);
                          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                          event.preventDefault();
                          const href = event.currentTarget.href;
                          const controller = new AbortController();
                          const timeout = window.setTimeout(() => controller.abort(), 3000);
                          void request(`shorts/${video.id}/products/${product.id}/referral`, {
                            method: "POST", signal: controller.signal,
                          }).catch(() => {}).finally(() => {
                            window.clearTimeout(timeout);
                            window.location.assign(href);
                          });
                        }}
                      >
                        {product.title} · {productPrice(product)}
                      </a>,
                    ]
                  : [],
              )}
            </div>
          </details>
        )}
        <div className="social-short-engagement">
          <ShortEngagement key={video.id} id={video.id}
            initial={{ liked: video.liked ?? false, likeCount: video.likeCount ?? 0 }} />
        </div>
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{video.caption}</p>
      <div className="flex flex-wrap gap-2">
        <button
          className={activityButton}
          aria-expanded={report}
          onClick={() => setReport(!report)}
        >
          <Flag size={16} className="mr-1 inline text-orange-600" aria-hidden="true" />{report ? "Cancel report" : "Report video"}
        </button>
        <Link
          className={activityButton}
          href={`/legal/social-copyright?url=${encodeURIComponent(`https://www.bazunk.com/social/shorts?video=${video.id}`)}`}
        >
          Report copyright
        </Link>
      </div>
      {report && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            try {
              await request(`shorts/${video.id}/report`, {
                method: "POST",
                body: { reason },
              });
              setReport(false);
              setNotice("Report sent to moderation.");
            } catch (err) {
              setNotice(activityError(err));
            }
          }}
        >
          <select
            className={activityButton}
            aria-label="Report reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            {reports.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button className={activityButton}>Send report</button>
        </form>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
    </article>
  );
}

function ShortFeed({ kind, focus }: { kind?: Kind; focus?: string }) {
  const request = useSocialActivity();
  const [videos, setVideos] = useState<Short[]>([]);
  const [active, setActive] = useState<string>();
  const [next, setNext] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const deck = useRef<HTMLDivElement>(null);
  const [preferences,setPreferences]=useState<VideoPreferences>({});
  useEffect(()=>{const controller=new AbortController();void request<VideoPreferences>("account/settings",{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setPreferences(data);}).catch(()=>{});return ()=>controller.abort();},[request]);
  const load = useCallback(
    async (page = 0, signal?: AbortSignal) => {
      setBusy(true);
      setError("");
      try {
        const data = await request<{
          videos: Short[];
          nextPage: number | null;
        }>(
          `shorts?page=${page}${kind ? `&kind=${kind}` : ""}${focus ? `&focus=${encodeURIComponent(focus)}` : ""}`,
          { signal },
        );
        if (signal?.aborted) return;
        setVideos((previous) =>
          page
            ? [
                ...previous,
                ...data.videos.filter(
                  (video) => !previous.some((item) => item.id === video.id),
                ),
              ]
            : data.videos,
        );
        if (!page) setActive(data.videos[0]?.id);
        setNext(data.nextPage);
      } catch (err) {
        if (!signal?.aborted) setError(activityError(err));
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [request, kind, focus],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(0, controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const root = deck.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            setActive((entry.target as HTMLElement).dataset.shortId);
          }
      },
      { root, threshold: 0.55 },
    );
    root
      .querySelectorAll("[data-short-id]")
      .forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [videos]);

  const index = videos.findIndex((video) => video.id === active);
  function step(direction: number) {
    const nextVideo = videos[index + direction];
    if (!nextVideo) return;
    deck.current
      ?.querySelector(`[data-short-id="${nextVideo.id}"]`)
      ?.scrollIntoView({ block: "start", behavior: "instant" });
    setActive(nextVideo.id);
  }

  return (
    <section className="space-y-2">
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {busy && !videos.length && <p role="status">Loading videos…</p>}
      {!busy && !videos.length && !error && <p>No videos yet.</p>}
      {videos.length > 0 && (
        <>
          <div className="flex gap-2">
            <button
              className={activityButton}
              disabled={index < 1}
              onClick={() => step(-1)}
            >
              <ChevronUp size={17} className="mr-1 inline text-blue-600" aria-hidden="true" />Previous video
            </button>
            <button
              className={activityButton}
              disabled={index >= videos.length - 1}
              onClick={() => step(1)}
            >
              <ChevronDown size={17} className="mr-1 inline text-blue-600" aria-hidden="true" />Next video
            </button>
          </div>
          <div
            ref={deck}
            className="h-[75dvh] snap-y snap-mandatory space-y-2 overflow-y-auto overscroll-contain"
            tabIndex={0}
            role="region"
            aria-label="Swipe through videos or use the arrow keys"
            onKeyDown={(event) => {
              if (
                event.target !== event.currentTarget ||
                !["ArrowDown", "ArrowUp"].includes(event.key)
              )
                return;
              event.preventDefault();
              step(event.key === "ArrowDown" ? 1 : -1);
            }}
          >
            {videos.map((video) => (
              <ShortCard
                key={video.id}
                video={video}
                active={active === video.id}
                preferences={preferences}
              />
            ))}
          </div>
        </>
      )}
      {next !== null && (
        <button
          className={activityButton}
          disabled={busy}
          onClick={() => void load(next)}
        >
          Load more videos
        </button>
      )}
    </section>
  );
}

function ShortsContent() {
  const request = useSocialActivity();
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const focus = params.get("video") ?? undefined;
  const openUpload = params.get("upload") === "1";
  const [chosenTab, setTab] = useState<"shorts" | "unboxings" | "mine" | null>(null);
  const [defaultTab, setDefaultTab] = useState<"shorts" | "unboxings">("shorts");
  const tab = focus ? "shorts" : chosenTab ?? (params.get("tab") === "mine" ? "mine" : defaultTab);
  useEffect(() => {
    const controller = new AbortController();
    void request<{ profile: { defaultShorts?: string } | null }>("profile", { signal: controller.signal })
      .then(({ profile }) => {
        if (!controller.signal.aborted && profile?.defaultShorts === "unboxings") setDefaultTab("unboxings");
      }).catch(() => {});
    return () => controller.abort();
  }, [request]);
  const [manualUpload, setManualUpload] = useState(false);
  const upload = openUpload || manualUpload;
  function closeUpload() {
    setManualUpload(false);
    if (openUpload) {
      params.delete("upload");
      navigate(params.size ? `/social/shorts?${params}` : "/social/shorts", { replace: true });
    }
  }
  const [revision, setRevision] = useState(0);
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-black"><Clapperboard className="mr-2 inline text-orange-600" aria-hidden="true" />Bazunk Shorts</h1>
        <Link className={activityButton} href="/social?settings=videos"><Settings size={17} className="mr-1 inline text-blue-600" aria-hidden="true" />Video settings</Link>
        <button
          className={activityButton}
          type="button"
          aria-expanded={upload}
          aria-controls={upload ? "shorts-uploader" : undefined}
          onClick={() => upload ? closeUpload() : setManualUpload(true)}
        >
          {upload ? "Close uploader" : "Upload video"}
        </button>
      </header>
      {upload && (
        <UploadForm
          onSaved={() => {
            closeUpload();
            setTab("mine");
            setRevision((value) => value + 1);
          }}
        />
      )}
      <nav className="flex flex-wrap gap-2" aria-label="Shorts filters">
        {(
          [
            ["shorts", "Shorts"],
            ["unboxings", "Unboxings"],
            ["mine", "My videos"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            className={activityButton}
            aria-pressed={tab === value}
            onClick={() => {
              if (focus) navigate("/social/shorts");
              setTab(value);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "mine" ? (
        <MyVideos revision={revision} />
      ) : (
        <ShortFeed
          key={tab}
          focus={focus}
          kind={focus ? undefined : tab === "unboxings" ? "unboxing" : "short"}
        />
      )}
    </>
  );
}

export function ShortsPage() {
  const { isSignedIn, userId } = useAuth();
  return (
      <SocialLayout className="social-uploader-page space-y-4">
        {isSignedIn ? (
          <ShortsContent key={userId} />
        ) : (
          <section className="social-card social-profile-card space-y-3">
            <h1 className="text-3xl font-black">Bazunk Shorts</h1>
            <Link
              className={activityButton}
              href={`/sign-in?redirect_url=${encodeURIComponent("/social/shorts" + window.location.search)}`}
            >
              {new URLSearchParams(window.location.search).get("upload") === "1" ? "Sign in to upload a Short" : "Sign in to watch Shorts"}
            </Link>
          </section>
        )}
      </SocialLayout>
  );
}
