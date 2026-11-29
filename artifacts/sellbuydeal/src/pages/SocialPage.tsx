import "@/components/social-storefront.css";
import { Clapperboard, CloudUpload } from "lucide-react";
import { SocialTrending } from "@/components/SocialMarketplace";
import { socialApiUrl } from "@/lib/socialApi";
import { SocialNavigation } from "@/components/SocialNavigation";
import { SellerStories } from "@/components/SellerStories";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@clerk/react";
import { Link, useSearch } from "wouter";
import { SocialFeed } from "@/components/SocialFeed";
import { SocialPeople } from "@/components/SocialPeople";
import { Navbar } from "@/components/Navbar";
import { useFeature } from "@/components/FeatureGate";

type Profile = { username: string; displayName: string; bio: string };
const emptyProfile: Profile = { username: "", displayName: "", bio: "" };

async function profileRequest(
  token: string | null,
  profile?: Profile,
  signal?: AbortSignal,
) {
  if (!token) throw new Error("Please sign in again.");
  const response = await fetch(socialApiUrl("profile"), {
    method: profile ? "PUT" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: profile ? JSON.stringify(profile) : undefined,
    signal,
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Social profile is unavailable.");
  return data.profile as Profile | null;
}

function SocialProfileForm() {
  const { getToken, userId } = useAuth();
  const feedEnabled = useFeature("social_feed");
  const [relationshipVersion, setRelationshipVersion] = useState(0);
  const [profile, setProfile] = useState(emptyProfile);
  const [hasProfile, setHasProfile] = useState(false);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    setError("");
    const timeout = setTimeout(() => {
      request.abort();
      setError("Could not load your Social profile. Try again.");
    }, 10_000);
    getToken()
      .then((token) => profileRequest(token, undefined, request.signal))
      .then((result) => {
        if (request.signal.aborted) return;
        setProfile(result ?? emptyProfile);
        setHasProfile(result !== null);
        setReady(true);
      })
      .catch((err) => {
        if (!request.signal.aborted) setError(err.message);
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [getToken, userId, attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      const result = await profileRequest(await getToken(), profile);
      if (result) {
        setProfile(result);
        setHasProfile(true);
      }
      setSaved(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save your profile.",
      );
    } finally {
      setSaving(false);
    }
  }

  const fieldClass = "w-full rounded-lg border bg-background px-3 py-2";
  return (
    <>
      {ready && feedEnabled && (
        <SocialFeed
          hasProfile={hasProfile}
          relationshipVersion={relationshipVersion}
        />
      )}
      <details
        id="social-profile"
        open={!hasProfile || Boolean(error)}
        className="social-card social-profile-card"
      >
        <summary className="cursor-pointer text-xl font-bold">
          Your social profile
        </summary>
        <div className="mt-4">
          {error && (
            <p className="mb-3 text-red-600" role="alert">
              {error}
            </p>
          )}
          {!ready && !error && <p role="status">Loading profile…</p>}
          {!ready && error && <button type="button" className="social-button" onClick={() => setAttempt((value) => value + 1)}>Retry loading profile</button>}
          {ready && (
            <form onSubmit={save} className="space-y-4">
              <fieldset disabled={saving} className="space-y-4">
                <label className="block font-medium">
                  Username
                  <input
                    className={fieldClass}
                    required
                    minLength={3}
                    maxLength={24}
                    pattern="[A-Za-z0-9_]{3,24}"
                    autoComplete="off"
                    aria-describedby="social-username-hint"
                    value={profile.username}
                    onChange={(e) => {
                      setSaved(false);
                      setProfile({ ...profile, username: e.target.value });
                    }}
                  />
                  <span
                    id="social-username-hint"
                    className="text-sm font-normal text-muted-foreground"
                  >
                    3–24 letters, numbers or underscores.
                  </span>
                </label>
                <label className="block font-medium">
                  Display name
                  <input
                    className={fieldClass}
                    required
                    maxLength={60}
                    value={profile.displayName}
                    onChange={(e) => {
                      setSaved(false);
                      setProfile({ ...profile, displayName: e.target.value });
                    }}
                  />
                </label>
                <label className="block font-medium">
                  Bio
                  <textarea
                    className={fieldClass}
                    maxLength={280}
                    rows={3}
                    value={profile.bio}
                    onChange={(e) => {
                      setSaved(false);
                      setProfile({ ...profile, bio: e.target.value });
                    }}
                  />
                </label>
                <button
                  type="submit"
                  className="rounded-xl bg-[#4A5CE8] px-4 py-2 font-semibold text-white disabled:opacity-60"
                >
                  {saving ? "Saving…" : "Save profile"}
                </button>
              </fieldset>
              {saved && <p role="status">Profile saved.</p>}
            </form>
          )}
        </div>
      </details>
      {ready && (
        <SocialPeople
          hasProfile={hasProfile}
          onRelationshipChange={() =>
            setRelationshipVersion((version) => version + 1)
          }
        />
      )}
    </>
  );
}

export function SocialPage() {
  const { isSignedIn, userId } = useAuth();
  const profilesEnabled = useFeature("social_profiles");
  const shortsEnabled = useFeature("social_shorts");
  const discoveryEnabled = useFeature("social_discovery");
  const collectionsEnabled = useFeature("social_collections");
  const pollsEnabled = useFeature("social_polls");
  const creatorsEnabled = useFeature("social_creators");
  const search = useSearch();
  const story = new URLSearchParams(search).get("story") ?? undefined;
  const post = new URLSearchParams(search).get("post");
  const next =
    post && /^[1-9][0-9]{0,17}$/.test(post)
      ? `/social?post=${post}`
      : story && /^[a-f0-9-]{36}$/.test(story)
        ? `/social?story=${story}`
        : "/social";
  const signInHref = `/sign-in?redirect_url=${encodeURIComponent(next)}`;
  return (
    <>
      <Navbar social />
      <main className="social-storefront">
        <div className="social-layout">
          <SocialNavigation shell createHref={isSignedIn ? "#social-create" : signInHref}
            profileHref={isSignedIn ? (profilesEnabled ? "#social-profile" : "/dashboard") : signInHref} />
          <div className="social-main">
            <header className="social-title">
              <h1>Bazunk Social</h1>
              <p>Shop, share and discover products with a community that loves great finds.</p>
            </header>
            <div className="social-mobile-explore">
              {collectionsEnabled && <Link href="/collections">Collections</Link>}
              {pollsEnabled && <Link href="/social/polls">Polls</Link>}
              {creatorsEnabled && <Link href="/creators">Creators</Link>}
              {discoveryEnabled && <Link href="/social/discover">Discover</Link>}
            </div>
            <div className="social-stories empty:hidden"><SellerStories manage focus={story} /></div>
            <div id="social-create" className="social-feed-main">
              {!profilesEnabled ? (
                <p className="social-card social-profile-card">Social profiles are currently unavailable.</p>
              ) : isSignedIn ? (
                <SocialProfileForm key={userId} />
              ) : (
                <section className="social-card social-profile-card">
                  <h2>Create a post</h2>
                  <p>Sign in to share finds, follow creators and save products you like.</p>
                  <Link href={signInHref} className="social-button social-primary">
                    {post ? "Sign in to see this post" : story ? "Sign in to see this story" : "Sign in to join Social"}
                  </Link>
                </section>
              )}
            </div>
          </div>
          <aside aria-label="Create and shop" className="social-right">
            {shortsEnabled && <section className="social-card social-short-card" aria-labelledby="social-short-title">
              <h2 id="social-short-title"><Clapperboard aria-hidden="true" /> Upload a Short</h2>
              <p>Share a quick video and tag the products you love.</p>
              <Link className="social-dropzone" href="/social/shorts?upload=1">
                <CloudUpload size={34} aria-hidden="true" />
                <strong>Upload a vertical video</strong>
                <span>Up to 90 seconds and 100 MB</span>
                <span className="social-button social-primary">Choose video</span>
              </Link>
            </section>}
            <SocialTrending />
          </aside>
        </div>
      </main>
    </>
  );
}
