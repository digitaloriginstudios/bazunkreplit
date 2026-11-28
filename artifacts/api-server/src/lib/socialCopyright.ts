const uuid = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
const socials = new Map([
  ["/social", new RegExp(`^(?:story=${uuid}|post=[1-9][0-9]{0,17})$`)],
  ["/social/shorts", new RegExp(`^video=${uuid}$`)],
]);
const pathPattern = new RegExp(
  `^/(?:creators/${uuid}|collections/[a-z0-9-]{1,100}|social/polls/${uuid})$`,
);

export function copyrightContentPath(input: unknown) {
  if (typeof input !== "string" || input.length > 512) return null;
  try {
    const url = new URL(input.trim(), "https://www.bazunk.com");
    if (
      !["https://www.bazunk.com", "https://bazunk.com"].includes(url.origin) ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname === "/collections/join"
    )
      return null;
    const query = url.searchParams.toString();
    if (pathPattern.test(url.pathname) && !query) return url.pathname;
    if (socials.get(url.pathname)?.test(query))
      return `${url.pathname}?${query}`;
  } catch {
    /* Invalid URL. */
  }
  return null;
}
