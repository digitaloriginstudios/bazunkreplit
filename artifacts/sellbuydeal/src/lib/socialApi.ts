const apiBase = (
  import.meta.env.VITE_API_URL ||
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? "" : "https://bazunk-api-ifqs.onrender.com")
).replace(/\/+$/, "");

export function socialApiUrl(path: string) {
  return `${apiBase}/api/social/${path}`;
}
