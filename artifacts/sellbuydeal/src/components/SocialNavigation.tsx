import {
  Bookmark,
  Clapperboard,
  Compass,
  House,
  ListChecks,
  Shirt,
} from "lucide-react";
import { Link, useLocation } from "wouter";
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
    name: "Shop My Style",
    icon: Shirt,
    flag: "social_creators",
  },
];

export function SocialNavigation() {
  const [location] = useLocation();
  const settings = useRawSettings();
  const loaded = useSettingsLoaded();
  if (!loaded || !isFeatureEnabled(settings, "social")) return null;
  return (
    <nav
      aria-label="Bazunk Social navigation"
      className="mb-5 flex flex-wrap gap-2 rounded-2xl border bg-card p-2"
    >
      {destinations
        .filter((item) => !item.flag || isFeatureEnabled(settings, item.flag))
        .map(({ link, name, icon: Icon }) => {
          const current =
            link === "/social"
              ? location === link
              : location === link || location.startsWith(link + "/");
          return (
            <Link
              key={link}
              href={link}
              aria-current={current ? "page" : undefined}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${current ? "bg-[#4A5CE8] text-white" : "text-foreground hover:bg-muted"}`}
            >
              <Icon aria-hidden="true" size={16} />
              {name}
            </Link>
          );
        })}
    </nav>
  );
}
