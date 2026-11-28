import { useEffect, useState, type FormEvent } from "react";
import { Link } from "wouter";
import { useAdmin } from "@/context/AdminContext";
import {
  activityButton,
  activityError,
  activityField,
} from "@/lib/socialActivity";

type Flag = { key: string; label: string; enabled: boolean };
type Meta = { environment: string; readOnly: boolean; warning?: string };

export function SocialRolloutControls({ flags }: { flags: Flag[] }) {
  const { authFetch } = useAdmin();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [changes, setChanges] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<Flag | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void authFetch("/api/admin/feature-toggles/meta", {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Deployment environment is unavailable.");
        const data = (await response.json()) as Partial<Meta>;
        if (
          typeof data.environment !== "string" ||
          typeof data.readOnly !== "boolean"
        )
          throw new Error("Deployment environment is unavailable.");
        if (!controller.signal.aborted) setMeta(data as Meta);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(activityError(err));
      });
    return () => controller.abort();
  }, [authFetch]);

  async function apply(event: FormEvent) {
    event.preventDefault();
    if (!meta || meta.readOnly || !selected || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await authFetch(
        `/api/admin/feature-flags/${encodeURIComponent(selected.key)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            environment: meta.environment,
            expectedEnabled: selected.enabled,
            enabled: !selected.enabled,
            reason: reason.trim(),
          }),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(result?.error || "Could not save the feature flag.");
      setChanges((previous) => ({
        ...previous,
        [selected.key]: result.enabled,
      }));
      setNotice(
        `${selected.label} turned ${result.enabled ? "on" : "off"} in ${meta.environment}.`,
      );
      setSelected(null);
      setReason("");
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }

  const master = flags.find((flag) => flag.key === "social");
  const masterEnabled = changes.social ?? master?.enabled;
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Social rollout</h2>
        <Link className={activityButton} href="/admin/feature-toggles">
          History and rollback
        </Link>
      </div>
      {meta && (
        <p className="text-sm">
          Environment <strong>{meta.environment}</strong>
          {meta.readOnly ? " · Read-only" : ""}
        </p>
      )}
      {meta?.readOnly && meta.warning && (
        <p className="text-sm">{meta.warning}</p>
      )}
      {master && !masterEnabled && (
        <p className="text-sm">Bazunk Social is currently off for customers.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {flags.map((flag) => {
          const enabled = changes[flag.key] ?? flag.enabled;
          return (
            <li
              key={flag.key}
              className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm"
            >
              <span className="min-w-0 break-words">
                {flag.label} <strong>{enabled ? "On" : "Off"}</strong>
              </span>
              <button
                className={activityButton}
                disabled={!meta || meta.readOnly || busy}
                aria-expanded={selected?.key === flag.key}
                aria-label={`Turn ${flag.label} ${enabled ? "off" : "on"}`}
                onClick={() => {
                  setSelected({ ...flag, enabled });
                  setReason("");
                  setError("");
                  setNotice("");
                }}
              >
                Change
              </button>
            </li>
          );
        })}
      </ul>
      {selected && (
        <form className="space-y-2 rounded-lg border p-3" onSubmit={apply}>
          <h3 className="font-semibold">
            Turn {selected.label} {selected.enabled ? "off" : "on"} in{" "}
            {meta?.environment}
          </h3>
          <label className="block text-sm">
            Reason
            <textarea
              required
              minLength={8}
              maxLength={500}
              className={activityField}
              disabled={busy}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="flex gap-2">
            <button
              className={activityButton}
              disabled={busy || reason.trim().length < 8}
            >
              {busy ? "Saving…" : "Confirm change"}
            </button>
            <button
              type="button"
              className={activityButton}
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
