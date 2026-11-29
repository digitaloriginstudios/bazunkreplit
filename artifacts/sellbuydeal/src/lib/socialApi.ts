const apiBase = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? "" : "https://bazunk-api-ifqs.onrender.com")
).replace(/\/+$/, "");

export function marketplaceApiUrl(path: string) {
  return `${apiBase}${path}`;
}

export function socialApiUrl(path: string) {
  return marketplaceApiUrl(`/api/social/${path}`);
}
