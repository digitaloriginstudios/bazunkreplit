import {
  Bookmark,
  Clapperboard,
  Compass,
  House,
  ListChecks,
  Shirt,
  Settings,
} from "lucide-react";
import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { flushSync } from "react-dom";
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

export function SocialNavigation() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const settings = useRawSettings();
  const loaded = useSettingsLoaded();
  const track = useRef<HTMLDivElement>(null);
  const settingsOpen = location === "/social" && new URLSearchParams(search).has("settings");

  useLayoutEffect(() => {
    const row = track.current;
    if (!row) return;
    const positionIndicator = () => {
      const selected = row.querySelector<HTMLElement>('[aria-current="page"]');
      row.style.setProperty("--tab-left", `${selected?.offsetLeft ?? 0}px`);
      row.style.setProperty("--tab-width", `${selected?.offsetWidth ?? 0}px`);
      if (selected) {
        const left = selected.offsetLeft;
        const right = left + selected.offsetWidth - row.clientWidth;
        row.scrollLeft = Math.min(left, Math.max(row.scrollLeft, right));
      }
    };
    positionIndicator();
    const observer = new ResizeObserver(positionIndicator);
    observer.observe(row);
    return () => observer.disconnect();
  }, [location, search, loaded, settings]);

  function changeTab(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !document.startViewTransition ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    event.preventDefault();
    if (href === location + (search ? `?${search}` : "")) return;
    document.startViewTransition(async () => {
      flushSync(() => navigate(href));
      const path = href.split("?")[0];
      const ready = () => document.querySelector<HTMLElement>(".social-route-content")?.dataset.socialRoute === path;
      if (ready()) return;
      // Keep the previous view visible while a lazy route finishes loading.
      await new Promise<void>(resolve => {
        const observer = new MutationObserver(() => {
          if (ready()) finish();
        });
        const timeout = window.setTimeout(finish, 700);
        function finish() {
          observer.disconnect();
          window.clearTimeout(timeout);
          resolve();
        }
        observer.observe(document.body, { childList: true, subtree: true });
      });
    });
  }

  if (!loaded || !isFeatureEnabled(settings, "social")) return null;
  const tabs = destinations.filter(item => !item.flag || isFeatureEnabled(settings, item.flag));
  if (isFeatureEnabled(settings, "social_profiles"))
    tabs.push({ link: "/social?settings=profile", name: "Social settings", icon: Settings });

  return (
    <nav aria-label="Bazunk Social navigation" className="social-tab-bar">
      <div ref={track} className="social-tab-track">
        {tabs.map(({ link, name, icon: Icon }) => {
          const current = name === "Social settings" ? settingsOpen : link === "/social"
            ? location === link && !settingsOpen
            : location === link || location.startsWith(link + "/");
          return (
            <Link key={link} href={link} onClick={event => changeTab(event, link)}
              aria-current={current ? "page" : undefined} className="social-tab">
              <Icon aria-hidden="true" size={19} />
              {name}
            </Link>
          );
        })}
        <span className="social-tab-indicator" aria-hidden="true" />
      </div>
    </nav>
  );
}
