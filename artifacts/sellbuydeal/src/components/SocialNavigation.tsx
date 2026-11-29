import {
  Bookmark,
  Clapperboard,
  Compass,
  House,
  ListChecks,
  Plus,
  UserRound,
  Shirt,
  Settings,
} from "lucide-react";
import type { MouseEvent } from "react";
import { Link, useLocation, useSearch } from "wouter";
import {
  useRawSettings,
  useSettingsLoaded,
} from "@/context/SiteSettingsContext";
import { isFeatureEnabled } from "@/components/FeatureGate";

const destinations = [
  { link: "/social", name: "Feed", icon: House },
  {
    link: "/social/discover",
    name: "Discover",
    icon: Compass,
    flag: "social_discovery",
  },
  {
    link: "/social/shorts",
    name: "Shorts",
    icon: Clapperboard,
    flag: "social_shorts",
  },
  {
    link: "/collections",
    name: "Collections",
    icon: Bookmark,
    flag: "social_collections",
  },
  {
    link: "/social/polls",
    name: "Polls",
    icon: ListChecks,
    flag: "social_polls",
  },
  {
    link: "/creators",
    name: "Creators",
    icon: Shirt,
    flag: "social_creators",
  },
];

function openProfile(event: MouseEvent<HTMLAnchorElement>) {
  if (event.currentTarget.hash !== "#social-profile") return;
  const profile = document.querySelector<HTMLDetailsElement>("#social-profile");
  if (profile) profile.open = true;
}

function focusComposer(event: MouseEvent<HTMLAnchorElement>) {
  if (event.currentTarget.hash !== "#social-create") return;
  const composer = document.getElementById("social-post-body");
  if (composer) composer.focus({ preventScroll: true });
  else {
    const profile = document.querySelector<HTMLDetailsElement>("#social-profile");
    if (profile) profile.open = true;
  }
}

export function SocialNavigation({
  shell = false,
  createHref = "#social-create",
  profileHref = "#social-profile",
}: { shell?: boolean; createHref?: string; profileHref?: string } = {}) {
  const [location] = useLocation();
  const search = useSearch();
  const settings = useRawSettings();
  const loaded = useSettingsLoaded();
  if (!loaded || !isFeatureEnabled(settings, "social")) return null;
  return (
    <nav
      aria-label="Bazunk Social navigation"
      className={shell ? "social-side-nav" : "mb-5 flex flex-wrap gap-2 rounded-2xl border bg-card p-2"}
    >
      {destinations
        .filter((item) => !item.flag || isFeatureEnabled(settings, item.flag))
        .map(({ link, name, icon: Icon }) => {
          const current =
            link === "/social"
              ? location === link && !new URLSearchParams(search).has("settings")
              : location === link || location.startsWith(link + "/");
          return (
            <Link
              key={link}
              href={link}
              aria-current={current ? "page" : undefined}
              data-social-destination={name.toLowerCase()}
              className={shell ? "social-side-link" : `inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${current ? "bg-[#4A5CE8] text-white" : "text-foreground hover:bg-muted"}`}
            >
              <Icon aria-hidden="true" size={16} />
              {name}
            </Link>
          );
        })}
      {isFeatureEnabled(settings, "social_profiles") && (
        <Link href="/social?settings=profile" data-social-destination="settings" aria-current={location === "/social" && new URLSearchParams(search).has("settings") ? "page" : undefined} className={shell ? "social-side-link" : "inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-foreground hover:bg-muted"}>
          <Settings size={16} aria-hidden="true" /> Social settings
        </Link>
      )}
      {shell && <>
        <a href={createHref} onClick={focusComposer} className="social-side-link social-mobile-create"><Plus size={19} aria-hidden="true" /> Create</a>
        <a href={profileHref} onClick={openProfile} className="social-side-link social-mobile-profile"><UserRound size={19} aria-hidden="true" /> Profile</a>
      </>}
    </nav>
  );
}
