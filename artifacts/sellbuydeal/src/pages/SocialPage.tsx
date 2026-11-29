import "@/components/social-storefront.css";
import { Clapperboard, CloudUpload, UserRound, ListFilter, ShieldCheck, Bell, SlidersHorizontal, Video, ShoppingBag, History, Languages, ChevronDown, MessageCircle } from "lucide-react";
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

type Profile = {
  username: string;
  displayName: string;
  bio: string;
  defaultFeed?: "latest" | "following" | "saved";
  defaultShorts?: "shorts" | "unboxings";
};
const sections = [["profile", "Edit profile"], ["feeds", "Feeds"], ["videos", "Videos"], ["privacy", "Privacy"]] as const;
type SettingsSection = (typeof sections)[number][0];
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

function SocialProfileForm({ section }: { section?: SettingsSection }) {
  const { getToken, userId } = useAuth();
  const feedEnabled = useFeature("social_feed");
  const followingEnabled = useFeature("social_follows");
  const savedEnabled = useFeature("social_saves");
  const shortsEnabled = useFeature("social_shorts");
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

  async function savePreference(event: FormEvent<HTMLFormElement>, key: "defaultFeed" | "defaultShorts") {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Please sign in again.");
      const response = await fetch(socialApiUrl("profile/preferences"), {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: data.get(key) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save your preference.");
      setProfile(result.profile);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your preference.");
    } finally {
      setSaving(false);
    }
  }

  const fieldClass = "w-full rounded-lg border bg-background px-3 py-2";
  return (
    <>
      {!section && ready && feedEnabled && hasProfile && (
        <SocialFeed
          hasProfile={hasProfile}
          relationshipVersion={relationshipVersion}
          defaultMode={profile.defaultFeed}
        />
      )}
      {(!ready || !hasProfile || !!section) && <details name="bazunk-social-settings" open id="social-profile" className="social-card social-profile-card">
        <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-700"><UserRound size={21} aria-hidden="true" /></span><span className="flex-1">{hasProfile ? "Profile and identity" : "Set up your Social profile"}</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
        {ready && !hasProfile && <p>Choose the username and display name other members will see on your posts and videos.</p>}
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
                  {saving ? "Saving…" : hasProfile ? "Save profile" : "Create Social profile"}
                </button>
              </fieldset>
              {saved && <p role="status">Profile saved.</p>}
            </form>
          )}
        </div>
        {ready && hasProfile && section && <SocialAccountFields kind="profile" />}
      </details>}
      {ready && feedEnabled && !hasProfile && !section && (
        <SocialFeed hasProfile={false} relationshipVersion={relationshipVersion} />
      )}
      {ready && hasProfile && section && (
        <>
          <details name="bazunk-social-settings" className="social-card social-profile-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-100 text-cyan-700"><ListFilter size={21} aria-hidden="true" /></span><span className="flex-1">Feed preferences</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
            {feedEnabled ? <form className="mt-4 space-y-3" onSubmit={(event) => savePreference(event, "defaultFeed")}>
              <label className="block">Default feed
                <select name="defaultFeed" className={fieldClass} defaultValue={profile.defaultFeed ?? "latest"} disabled={saving}>
                  <option value="latest">Latest</option>
                  {followingEnabled && <option value="following">Following</option>}
                  {savedEnabled && <option value="saved">Saved</option>}
                </select>
              </label>
              <button className="social-button social-primary" disabled={saving}>Save feed preference</button>
            </form> : <p>The Social feed is currently unavailable.</p>}
          </details>
          <details name="bazunk-social-settings" className="social-card social-profile-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-700"><Clapperboard size={21} aria-hidden="true" /></span><span className="flex-1">Shorts and videos</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
            {shortsEnabled ? <form className="mt-4 space-y-3" onSubmit={(event) => savePreference(event, "defaultShorts")}>
              <label className="block">Default Shorts view
                <select name="defaultShorts" className={fieldClass} defaultValue={profile.defaultShorts ?? "shorts"} disabled={saving}>
                  <option value="shorts">Shorts</option>
                  <option value="unboxings">Verified-purchase unboxings</option>
                </select>
              </label>
              <button className="social-button social-primary" disabled={saving}>Save video preference</button>
            </form> : <p>Shorts is currently unavailable.</p>}
          </details>
          <details name="bazunk-social-settings" className="social-card social-profile-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700"><ShieldCheck size={21} aria-hidden="true" /></span><span className="flex-1">Privacy and safety</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
            <SocialAccountFields kind="privacy" />
            <p className="my-3">Find an account to block it, or manage your blocked accounts.</p>
            <SocialPeople showBlockedAccounts hasProfile={hasProfile} onRelationshipChange={() => setRelationshipVersion((version) => version + 1)} />
          </details>
          <details name="bazunk-social-settings" className="social-card social-profile-card"><summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700"><Bell size={21} aria-hidden="true" /></span><span className="flex-1">Notification preferences</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary><SocialAccountFields kind="notifications" /></details>
          <details name="bazunk-social-settings" className="social-card social-profile-card"><summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-700"><SlidersHorizontal size={21} aria-hidden="true" /></span><span className="flex-1">Personalised content filtering</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary><SocialAccountFields kind="content" /></details>
          <details name="bazunk-social-settings" className="social-card social-profile-card"><summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-700"><Video size={21} aria-hidden="true" /></span><span className="flex-1">Advanced video controls</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary><SocialAccountFields kind="video" /></details>
          <details name="bazunk-social-settings" className="social-card social-profile-card"><summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-700"><ShoppingBag size={21} aria-hidden="true" /></span><span className="flex-1">Social shopping preferences</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary><SocialAccountFields kind="shopping" /></details>
          <details name="bazunk-social-settings" className="social-card social-profile-card"><summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold"><span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-100 text-blue-700"><MessageCircle size={21} aria-hidden="true" /></span><span className="flex-1">Messaging and comments</span><ChevronDown size={18} aria-hidden="true" /></summary><SocialAccountFields kind="comments" /></details>
          <SocialTranslationSettings />
          <details name="bazunk-social-settings" className="social-card social-profile-card">
            <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-teal-100 text-teal-700"><History size={21} aria-hidden="true" /></span><span className="flex-1">Activity and personal data</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
            <SocialActivityHistory />
            <p className="my-3">Download your Social profile, posts, comments, likes, saves and account relationships.</p>
            <button type="button" className="social-button social-primary" onClick={async () => {
              try {
                const token = await getToken();
                if (!token) throw new Error("Please sign in again.");
                const response = await fetch(socialApiUrl("account/export"), { headers: { Authorization: `Bearer ${token}` } });
                if (!response.ok) throw new Error("Unable to export Social data.");
                const url = URL.createObjectURL(await response.blob());
                const link = document.createElement("a");
                link.href = url;
                link.download = "bazunk-social-data.json";
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch (error) { setError(error instanceof Error ? error.message : "Export failed."); }
            }}>Download my Social data</button>
          </details>
          {error && <p role="alert">{error}</p>}
          {saved && <p role="status">Settings saved.</p>}
        </>
      )}
      {ready && hasProfile && !section && (
        <SocialPeople hasProfile={hasProfile} onRelationshipChange={() => setRelationshipVersion((version) => version + 1)} />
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
  const query = new URLSearchParams(search);
  const section = sections.find(([value]) => value === query.get("settings"))?.[0];
  const story = query.get("story") ?? undefined;
  const post = new URLSearchParams(search).get("post");
  const next = section ? `/social?settings=${section}` :
    post && /^[1-9][0-9]{0,17}$/.test(post)
      ? `/social?post=${post}`
      : story && /^[a-f0-9-]{36}$/.test(story)
        ? `/social?story=${story}`
        : "/social";
  const signInHref = `/sign-in?redirect_url=${encodeURIComponent(next)}`;
  return (
    <>
      <Navbar />
      <main className="social-storefront">
        <div className="social-layout">
          <SocialNavigation shell createHref={isSignedIn ? "#social-create" : signInHref}
            profileHref={isSignedIn ? (profilesEnabled ? "/social?settings=profile" : "/dashboard") : signInHref} />
          <div className="social-main">
            <header className="social-title">
              <h1>{section ? "Social settings" : "Bazunk Social"}</h1>
              {section && <Link className="social-button" href="/social">Back to Social</Link>}
              <p>Shop, share and discover products with a community that loves great finds.</p>
            </header>
            <div className="social-mobile-explore">
              {collectionsEnabled && <Link href="/collections">Collections</Link>}
              {pollsEnabled && <Link href="/social/polls">Polls</Link>}
              {creatorsEnabled && <Link href="/creators">Creators</Link>}
              {discoveryEnabled && <Link href="/social/discover">Discover</Link>}
            </div>
            {!section && <div className="social-stories empty:hidden"><SellerStories manage focus={story} /></div>}
            <div id="social-create" className="social-feed-main">
              {!profilesEnabled ? (
                <p className="social-card social-profile-card">Social profiles are currently unavailable.</p>
              ) : isSignedIn ? (
                <SocialProfileForm key={`${userId}:${section ?? "feed"}`} section={section} />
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
          <aside aria-label="Create and shop" className="social-right" hidden={!!section}>
            {shortsEnabled && <section className="social-card social-short-card" aria-labelledby="social-short-title">
              <h2 id="social-short-title"><Clapperboard aria-hidden="true" /> Upload a Short</h2>
              <p>Share a quick video and tag the products you love.</p>
              <Link className="social-dropzone" href="/social/shorts?upload=1">
                <CloudUpload size={34} aria-hidden="true" />
                <strong>Upload a vertical video</strong>
                <span>Up to 90 seconds</span>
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

function SocialActivityHistory() {
  const { getToken } = useAuth();
  const [activity, setActivity] = useState<{posts: {id:string;body:string;createdAt:string}[];comments:{id:string;postId:string;body:string}[]} | null>(null);
  const [status, setStatus] = useState("");
  return <div className="my-3 space-y-3">
    <button type="button" className="social-button" onClick={async () => {
      setStatus("Loading activity…");
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in again.");
        const response = await fetch(socialApiUrl("account/activity"), {headers:{Authorization:`Bearer ${token}`}});
        if (!response.ok) throw new Error("Unable to load activity.");
        setActivity(await response.json()); setStatus("");
      } catch (e) {setStatus(e instanceof Error ? e.message : "Unable to load activity.");}
    }}>View recent activity</button>
    <p role="status">{status}</p>
    {activity && <div className="space-y-3">
      <h3 className="font-bold">Recent posts</h3>
      {activity.posts.length === 0 && <p>No posts yet.</p>}
      {activity.posts.map(p => <div key={p.id} className="rounded border p-2 break-words"><p>{p.body}</p><time>{new Date(p.createdAt).toLocaleString()}</time></div>)}
      <h3 className="font-bold">Recent comments</h3>
      {activity.comments.length === 0 && <p>No comments yet.</p>}
      {activity.comments.map(c => <div key={c.id} className="rounded border p-2 break-words"><p>{c.body}</p><Link href={`/social?post=${c.postId}`}>View post</Link></div>)}
    </div>}
  </div>;
}

function SocialTranslationSettings() {
  const { getToken } = useAuth();
  const [language, setLanguage] = useState("off");
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in again.");
        const response = await fetch(socialApiUrl("account/translation"), {headers:{Authorization:`Bearer ${token}`}});
        if (!response.ok) throw new Error("Unable to load translation preference.");
        const data = await response.json();
        if (active) {setLanguage(data.language);setReady(true);}
      } catch (e) {if(active) setStatus(e instanceof Error ? e.message : "Unable to load preference.");}
    })();
    return () => {active = false;};
  }, [getToken]);
  return <details name="bazunk-social-settings" className="social-card social-profile-card">
    <summary className="flex cursor-pointer list-none items-center gap-3 text-lg font-bold [&::-webkit-details-marker]:hidden"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-100 text-cyan-700"><Languages size={21} aria-hidden="true" /></span><span className="flex-1">Language and translation</span><ChevronDown size={18} aria-hidden="true" className="text-muted-foreground" /></summary>
    <form className="mt-3 space-y-3" onSubmit={async e => {
      e.preventDefault();setStatus("Saving…");
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in again.");
        const response = await fetch(socialApiUrl("account/translation"), {method:"PATCH",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({language})});
        if (!response.ok) throw new Error("Unable to save preference.");
        setStatus("Language preference saved.");
      } catch(e) {setStatus(e instanceof Error ? e.message : "Unable to save preference.");}
    }}>
      <label className="block">Preferred translation language
        <select className="block w-full rounded border bg-background p-2" value={language} disabled={!ready} onChange={e=>setLanguage(e.target.value)}>
          {Object.entries({off:"Disabled",en:"English",es:"Spanish",fr:"French",de:"German",it:"Italian",pt:"Portuguese",pl:"Polish",ar:"Arabic",zh:"Chinese",ja:"Japanese",ko:"Korean",uk:"Ukrainian"}).map(([code,name])=><option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <button className="social-button social-primary" disabled={!ready}>Save language</button>
      <p role="status">{status}</p>
      <p className="text-sm">Automatic content translation is not yet available.</p>
    </form>
  </details>;
}

function SocialAccountFields({kind}:{kind:"profile"|"privacy"|"notifications"|"content"|"video"|"shopping"|"comments"}) {
  const {getToken}=useAuth();
  const fields = kind==="profile" ? [["avatarUrl","Profile picture HTTPS URL"],["bannerUrl","Banner HTTPS URL"],["location","Location"],["website","Website HTTPS URL"]] : kind==="privacy" ? [["hideBio","Hide biography"],["hideLocation","Hide location"],["hideWebsite","Hide website"]] : kind==="content" ? [["hideProductPosts","Hide product posts"],["hideTextPosts","Hide posts without products"],["mutedKeywords","Muted keywords (comma separated)"]] : kind==="video" ? [["videoAutoplay","Autoplay videos"],["videoMuted","Start muted"],["videoLoop","Loop videos"],["videoDataSaver","Data saver"]] : kind==="shopping" ? [["shoppingInterests","Shopping interests (comma separated)"],["shoppingFreeDelivery","Prefer free delivery"],["shoppingEco","Prefer eco-friendly products"],["shoppingVerified","Prefer verified sellers"]] : kind==="comments" ? [["disableComments","Disable new comments on my posts"]] : [["notifyFollows","New followers"],["notifyComments","Comments"],["notifyLikes","Likes"],["notifyMentions","Mentions"]];
  const [values,setValues]=useState<Record<string,string|boolean>>({});
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  useEffect(()=>{
    let active=true;
    void (async()=>{try{
      const token=await getToken();if(!token)throw Error("Sign in again.");
      const response=await fetch(socialApiUrl("account/settings"),{headers:{Authorization:`Bearer ${token}`}});
      if(!response.ok)throw Error("Unable to load settings.");
      const data=await response.json();if(active){setValues(data);setReady(true);}
    }catch(e){if(active)setStatus(e instanceof Error?e.message:"Unable to load settings.");}})();
    return ()=>{active=false;};
  },[getToken]);
  return <form className="my-4 space-y-3" onSubmit={async e=>{
    e.preventDefault();setBusy(true);setStatus("");
    try{
      const token=await getToken();if(!token)throw Error("Sign in again.");
      const patch=Object.fromEntries(fields.map(([key])=>[key,values[key]]));
      const response=await fetch(socialApiUrl("account/settings"),{method:"PATCH",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(patch)});
      const data=await response.json();if(!response.ok)throw Error(data.error||"Unable to save settings.");
      setValues(data);setStatus("Settings saved.");
    }catch(e){setStatus(e instanceof Error?e.message:"Unable to save settings.");}finally{setBusy(false);}
  }}>
    <fieldset disabled={!ready||busy} className="space-y-3">
      {fields.map(([key,label])=> (kind==="profile"||key==="mutedKeywords"||key==="shoppingInterests")?<label key={key} className="block font-medium">{label}<input className="block w-full rounded-lg border bg-background p-2" type={["avatarUrl","bannerUrl","website"].includes(key)?"url":"text"} maxLength={key==="location"?100:2048} value={String(values[key]??"")} onChange={e=>setValues(v=>({...v,[key]:e.target.value}))}/></label>:<label key={key} className="flex items-center gap-3 rounded-lg border p-3"><input type="checkbox" checked={values[key]===true} onChange={e=>setValues(v=>({...v,[key]:e.target.checked}))}/>{label}</label>)}
      <button className="social-button social-primary" type="submit">{busy?"Saving…":"Save settings"}</button>
    </fieldset>
    {["content","video","shopping"].includes(kind)&&<p className="text-sm">Preferences are saved; some playback and discovery integrations are pending.</p>}
    {kind==="notifications"&&<p className="text-sm">Preferences are saved; notification delivery integration is pending.</p>}
    <p role="status">{status}</p>
  </form>;
}
