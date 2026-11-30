export const socialOpsPath = "/admin/social-ops";

export const socialOpsPanels = [
  ["overview", "Overview"],
  ["content", "Content"],
  ["generator", "Listing generator"],
  ["profiles", "Profile reports"],
  ["copyright", "Copyright"],
  ["commissions", "Commission signals"],
  ["media", "Stream usage"],
  ["settings", "Rollout settings"],
] as const;

export const socialContentKinds = [
  ["posts", "Feed posts"],
  ["shorts", "Shorts and unboxings"],
  ["stories", "Stories"],
  ["polls", "Polls"],
  ["collections", "Public collections"],
  ["creatorPosts", "Creator posts"],
  ["creators", "Creator storefronts"],
] as const;

type Panel = (typeof socialOpsPanels)[number][0];
export type SocialContentKind = (typeof socialContentKinds)[number][0];

export function socialOpsHref(panel: Panel, kind: SocialContentKind = "posts") {
  if (panel === "overview") return socialOpsPath;
  return panel === "content" && kind !== "posts"
    ? `${socialOpsPath}?panel=content&kind=${kind}`
    : `${socialOpsPath}?panel=${panel}`;
}

export function readSocialOpsLocation(search: string) {
  const params = new URLSearchParams(search);
  return {
    panel: socialOpsPanels.find(([panel]) => panel === params.get("panel"))?.[0] ?? "overview",
    kind: socialContentKinds.find(([kind]) => kind === params.get("kind"))?.[0] ?? "posts",
  };
}
