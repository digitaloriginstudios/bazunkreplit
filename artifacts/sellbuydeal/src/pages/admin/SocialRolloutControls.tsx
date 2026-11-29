import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Switch } from "@/components/ui/switch";
import { useAdmin } from "@/context/AdminContext";
import { activityButton, activityError } from "@/lib/socialActivity";

type Flag = { key: string; label: string; enabled: boolean };
type Rollout = { environment: string; readOnly: boolean; flags: Flag[] };

export function SocialRolloutControls() {
  const { authFetch } = useAdmin();
  const [rollout, setRollout] = useState<Rollout | null>(null);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void authFetch("/api/admin/social-rollout", { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.flags) || !data.flags.length)
          throw new Error(data?.error || "Social switches are unavailable.");
        if (!controller.signal.aborted) setRollout(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(activityError(err));
      });
    return () => controller.abort();
  }, [authFetch, reload]);

  async function apply(key: string, enabled: boolean) {
    if (!rollout || rollout.readOnly || pending) return;
    const flags = rollout.flags.filter((flag) => key === "all" || flag.key === key);
    setPending(key);
    setError("");
    setNotice("");
    try {
      const response = await authFetch("/api/admin/social-rollout", {
        method: "PATCH",
        body: JSON.stringify({
          key,
          enabled,
          environment: rollout.environment,
          expected: Object.fromEntries(flags.map((flag) => [flag.key, flag.enabled])),
        }),
      });
      const result = await response.json().catch(() => null);
      if (Array.isArray(result?.flags)) setRollout({ ...rollout, flags: result.flags });
      if (!response.ok || !Array.isArray(result?.flags))
        throw new Error(result?.error || "Could not save Social settings. Try again.");
      window.dispatchEvent(new Event("bazunk-settings-updated"));
      const label = key === "all" ? "All Social features" : flags[0].label;
      setNotice(`${label} turned ${enabled ? "on" : "off"} in ${rollout.environment}.`);
    } catch (err) {
      setError(activityError(err));
    } finally {
      setPending(null);
    }
  }

  const flags = rollout?.flags ?? [];
  const count = flags.filter((flag) => flag.enabled).length;
  const masterEnabled = flags.find((flag) => flag.key === "social")?.enabled;
  const disabled = rollout?.readOnly || pending !== null;
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 text-card-foreground" aria-labelledby="social-rollout-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold" id="social-rollout-heading">Social rollout</h2>
        <Link className={activityButton} href="/admin/feature-toggles">
          History and rollback
        </Link>
      </div>
      {error && <p role="alert">{error}</p>}
      {!rollout && (
        error ? (
          <button type="button" className={activityButton} onClick={() => { setError(""); setReload(reload + 1); }}>
            Retry loading switches
          </button>
        ) : <p role="status">Loading Social switches…</p>
      )}
      {rollout && (
        <>
          <p className="text-sm">
            Environment <strong>{rollout.environment}</strong>
            {rollout.readOnly && " · Read-only"}
          </p>
          {rollout.readOnly && <p className="text-sm">Open the active production or staging API to change switches.</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3">
            <div>
              <h3 className="font-semibold">All Social features</h3>
              <p className="text-sm">{count} of {flags.length} on</p>
              {masterEnabled === false && <p className="text-sm">Bazunk Social is off for customers.</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={activityButton} disabled={disabled || count === flags.length} onClick={() => void apply("all", true)}>
                Turn all on
              </button>
              <button type="button" className={activityButton} disabled={disabled || count === 0} onClick={() => void apply("all", false)}>
                Turn all off
              </button>
            </div>
          </div>
          <p role="status" className="text-sm">{pending ? "Saving Social settings…" : notice}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {flags.map((flag) => (
              <li key={flag.key} className="rounded-lg border text-sm">
                <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0 break-words">{flag.label}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span aria-hidden="true" className="min-w-6 text-right font-medium">{flag.enabled ? "On" : "Off"}</span>
                    <Switch
                      type="button"
                      checked={flag.enabled}
                      disabled={disabled}
                      aria-label={flag.label}
                      onCheckedChange={(enabled) => void apply(flag.key, enabled)}
                    />
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
