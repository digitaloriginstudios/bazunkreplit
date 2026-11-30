import { useState, type FormEvent } from "react";
import { Heart, MessageCircle, Share2 } from "lucide-react";
import { useFeature } from "@/components/FeatureGate";
import { activityButton, activityError, activityField, useSocialActivity } from "@/lib/socialActivity";

type LikeState = { liked: boolean; likeCount: number };
type Comment = { id: string; username: string; body: string; own: boolean };
type Comments = { comments: Comment[]; next: string | null };

export function ShortEngagement({ id, initial }: { id: string; initial: LikeState }) {
  const request = useSocialActivity();
  const likesEnabled = useFeature("social_likes");
  const commentsEnabled = useFeature("social_comments");
  const sharingEnabled = useFeature("social_sharing");
  const [like, setLike] = useState<LikeState | null>(null);
  const [thread, setThread] = useState<Comments | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [manualLink, setManualLink] = useState("");
  const path = `shorts/${id}`;
  const current = like ?? initial;

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(activityError(err));
    } finally {
      setBusy(false);
    }
  }

  async function loadComments(cursor?: string) {
    const page = await request<Comments>(`${path}/comments${cursor ? `?before=${encodeURIComponent(cursor)}` : ""}`);
    setThread((previous) => ({
      comments: cursor && previous ? [...previous.comments, ...page.comments] : page.comments,
      next: page.next,
    }));
  }

  function postComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    void run(async () => {
      const { comment } = await request<{ comment: Comment }>(`${path}/comments`, {
        method: "POST",
        body: { body: draft },
      });
      setThread((previous) => previous && { ...previous, comments: [comment, ...previous.comments] });
      setDraft("");
    });
  }

  async function share() {
    setNotice("");
    setManualLink("");
    const url = new URL("/social/shorts", window.location.origin);
    url.searchParams.set("video", id);
    try {
      if (navigator.share) {
        await navigator.share({ title: "Bazunk Short", url: url.href });
        return;
      }
      await navigator.clipboard.writeText(url.href);
      setNotice("Link copied.");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setManualLink(url.href);
    }
  }

  if (!likesEnabled && !commentsEnabled && !sharingEnabled) return null;

  return (
    <section aria-label="Short interactions" className="space-y-2">
      <div className="social-short-actions flex flex-wrap gap-2">
        {likesEnabled && <button type="button" className={activityButton} aria-pressed={current.liked}
          aria-label={`${current.liked ? "Unlike" : "Like"} this Short, ${current.likeCount} likes`} disabled={busy}
          onClick={() => void run(async () => setLike(await request<LikeState>(`${path}/like`, {
            method: current.liked ? "DELETE" : "PUT",
          })))}>
          <Heart size={16} className="mr-1 inline" aria-hidden="true" fill={current.liked ? "currentColor" : "none"} />
          <span className="social-short-action-label">{current.liked ? "Liked" : "Like"} · </span><span>{current.likeCount}</span>
        </button>}
        {commentsEnabled && <button type="button" className={activityButton} aria-label={thread ? "Hide comments" : "Comments"} aria-expanded={thread !== null} disabled={busy}
          onClick={() => thread ? setThread(null) : void run(() => loadComments())}>
          <MessageCircle size={16} className="mr-1 inline" aria-hidden="true" />
          <span className="social-short-action-label">{thread ? "Hide comments" : "Comments"}</span>
        </button>}
        {sharingEnabled && <button type="button" className={activityButton} aria-label="Share" onClick={() => void share()}>
          <Share2 size={16} className="mr-1 inline" aria-hidden="true" /><span className="social-short-action-label">Share</span>
        </button>}
      </div>
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {manualLink && sharingEnabled && <label className="block text-sm">
        Short link
        <input className={activityField} value={manualLink} readOnly onFocus={(event) => event.target.select()} />
      </label>}
      {thread && commentsEnabled && (
        <div className="space-y-2 rounded-xl border p-3 text-sm">
          <form className="space-y-2" onSubmit={postComment}>
            <label className="block">Write a comment
              <textarea className={activityField} maxLength={500} rows={2} disabled={busy}
                value={draft} onChange={(event) => setDraft(event.target.value)} />
            </label>
            <button type="submit" className={activityButton} disabled={busy || !draft.trim()}>Post comment</button>
          </form>
          {thread.comments.length === 0 && <p>No comments yet.</p>}
          <ul className="max-h-48 space-y-2 overflow-y-auto overscroll-contain">
            {thread.comments.map((comment) => <li key={comment.id} className="rounded-lg bg-muted/40 p-2">
              <p className="break-words font-semibold">@{comment.username}</p>
              <p className="whitespace-pre-wrap break-words">{comment.body}</p>
              {comment.own && <button type="button" className="mt-1 underline" disabled={busy}
                onClick={() => void run(async () => {
                  await request(`${path}/comments/${comment.id}`, { method: "DELETE" });
                  setThread((previous) => previous && {
                    ...previous, comments: previous.comments.filter((item) => item.id !== comment.id),
                  });
                })}>Delete comment</button>}
            </li>)}
          </ul>
          {thread.next && <button type="button" className={activityButton} disabled={busy}
            onClick={() => void run(() => loadComments(thread.next ?? undefined))}>More comments</button>}
        </div>
      )}
    </section>
  );
}
