import { useAuth } from "@clerk/react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Redirect, useLocation, useSearch } from "wouter";
import { Navbar } from "@/components/Navbar";

export function handleSetupHref(next: string) {
  return `/account/choose-handle?next=${encodeURIComponent(next)}`;
}

export function handleReturnPath(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/dashboard";
  try {
    const url = new URL(value, "https://www.bazunk.com");
    if (url.origin === "https://www.bazunk.com" &&
        !/^\/(?:sign-up|sign-in|account\/choose-handle)(?:\/|$)/.test(url.pathname)) {
      return url.pathname + url.search + url.hash;
    }
  } catch {}
  return "/dashboard";
}

export function ChooseHandlePage() {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [, navigate] = useLocation();
  const params = new URLSearchParams(useSearch());
  const next = handleReturnPath(params.get("next"));
  const edit = params.get("edit") === "1";
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const request = useCallback(async (method: "GET" | "PATCH", signal?: AbortSignal, handle?: string) => {
    const token = await getToken();
    if (!token) throw new Error("Sign in again to continue.");
    const response = await fetch("/api/listings/profile/me", {
      method,
      signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: handle === undefined ? undefined : JSON.stringify({ username: handle }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || "Unable to save your Bazunk username.");
    return data as { username?: string | null };
  }, [getToken]);

  useEffect(() => {
    if (!isSignedIn) return;
    const controller = new AbortController();
    setLoading(true);
    request("GET", controller.signal).then(profile => {
      if (controller.signal.aborted) return;
      if (profile.username && !edit) navigate(next, { replace: true });
      else setUsername(profile.username ?? "");
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [isSignedIn, request, edit, next, navigate]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await request("PATCH", undefined, username);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your Bazunk username.");
    } finally {
      setSaving(false);
    }
  }

  if (isLoaded && !isSignedIn) {
    const setup = handleSetupHref(next) + (edit ? "&edit=1" : "");
    return <Redirect to={`/sign-in?redirect_url=${encodeURIComponent(setup)}`} />;
  }

  return <>
    <Navbar />
    <main className="mx-auto max-w-lg px-4 py-10">
      <form onSubmit={save} className="space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-bold">{edit ? "Change your Bazunk username" : "Choose your Bazunk username"}</h1>
        <p className="text-sm text-muted-foreground">This public handle will appear on your Dashboard, listings and Bazunk Social. Your email is used for sign-in.</p>
        <label className="block font-semibold" htmlFor="account-username">Username</label>
        <div className="flex items-center gap-2 rounded-lg border bg-background px-3">
          <span aria-hidden="true">@</span>
          <input id="account-username" className="min-w-0 flex-1 bg-transparent py-2"
            placeholder="dealzprices" autoComplete="username" maxLength={31}
            aria-describedby="account-username-hint" required value={username}
            disabled={loading || saving} onChange={event => setUsername(event.target.value)} />
        </div>
        <p id="account-username-hint" className="text-sm text-muted-foreground">Use 3–30 letters, numbers, dots, underscores or hyphens.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex items-center gap-4">
          <button type="submit" disabled={loading || saving || !username.trim()}
            className="rounded-lg bg-[#c44808] px-4 py-2 font-bold text-white disabled:opacity-60">
            {loading ? "Loading…" : saving ? "Saving…" : "Save username"}
          </button>
          {edit && <Link href={next} className="text-sm underline">Cancel</Link>}
        </div>
      </form>
    </main>
  </>;
}
