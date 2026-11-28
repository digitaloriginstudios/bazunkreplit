import { useState, type FormEvent } from "react";
import { Link, useSearch } from "wouter";
import { Navbar } from "@/components/Navbar";
import { activityButton, activityField } from "@/lib/socialActivity";
import { useSeoMetadata } from "@/hooks/useSeoMetadata";

export function SocialCopyrightPage() {
  const search = useSearch();
  const suppliedUrl =
    new URLSearchParams(search).get("url")?.slice(0, 512) ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  useSeoMetadata({
    title: "Report a copyright concern | Bazunk",
    description: "Report copyrighted content on Bazunk Social.",
    url: "https://www.bazunk.com/legal/social-copyright",
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/legal/social-copyright", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          claimant: data.get("claimant"),
          contact: data.get("contact"),
          url: data.get("url"),
          work: data.get("work"),
          confirmed: data.get("confirmed") === "on",
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.reference !== "string")
        throw new Error(
          result?.error || "Could not send the report. Try again shortly.",
        );
      setReference(result.reference);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not send the report.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Navbar />
      <main className="mx-auto min-h-[65vh] max-w-2xl space-y-5 px-4 py-10">
        <h1 className="text-3xl font-black">Report a copyright concern</h1>
        <p>
          If you own the rights or represent the rights holder, tell us which
          Bazunk Social content you believe infringes them.
        </p>
        {reference ? (
          <section
            role="status"
            className="space-y-2 rounded-xl border bg-card p-4"
          >
            <h2 className="font-bold">Report received</h2>
            <p className="break-all">Your reference is {reference}.</p>
            <p>
              Bazunk will review the report and may contact you at the email
              address you provided.
            </p>
            <button className={activityButton} onClick={() => setReference("")}>
              Report another item
            </button>
          </section>
        ) : (
          <form
            className="space-y-4 rounded-xl border bg-card p-4 sm:p-6"
            onSubmit={submit}
          >
            <fieldset disabled={busy} className="space-y-4">
              <label className="block font-semibold">
                Name or organisation
                <input
                  name="claimant"
                  className={activityField}
                  required
                  maxLength={120}
                  autoComplete="name"
                />
              </label>
              <label className="block font-semibold">
                Contact email
                <input
                  name="contact"
                  className={activityField}
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                />
              </label>
              <label className="block font-semibold">
                Bazunk Social content link
                <input
                  name="url"
                  defaultValue={suppliedUrl}
                  className={activityField}
                  type="url"
                  required
                  maxLength={512}
                  placeholder="https://www.bazunk.com/social/shorts?video=…"
                />
              </label>
              <label className="block font-semibold">
                Copyrighted work and how it was used
                <textarea
                  name="work"
                  className={activityField}
                  rows={5}
                  required
                  minLength={20}
                  maxLength={2000}
                  aria-describedby="copyright-guidance"
                />
              </label>
              <p
                id="copyright-guidance"
                className="text-sm text-muted-foreground"
              >
                Include enough detail to identify the original work and the
                specific material you are reporting. You can include a link to
                the original.
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input
                  className="mt-1"
                  name="confirmed"
                  type="checkbox"
                  required
                />{" "}
                I own the rights or am authorised to act for the rights holder,
                and the details I supplied are accurate.
              </label>
              <p className="text-sm">
                We use your contact details to review this report.{" "}
                <Link className="underline" href="/privacy">
                  Privacy policy
                </Link>
              </p>
              {error && (
                <p role="alert" className="text-red-600">
                  {error}
                </p>
              )}
              <button className={activityButton}>
                {busy ? "Sending…" : "Send copyright report"}
              </button>
            </fieldset>
          </form>
        )}
      </main>
    </>
  );
}
