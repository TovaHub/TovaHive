export const siteHref = document.documentElement.dataset.base!;
export function projectRoute(slug: string) {
  return "/projects/" + encodeURIComponent(slug) + "/";
}
export function projectMcpUrl(slug: string) {
  const remoteBackend = import.meta.env.DEV && import.meta.env.VITE_STAFF_API_ORIGIN;
  if (remoteBackend) return new URL(projectRoute(slug) + "mcp", remoteBackend).href;
  return new URL(siteHref + projectRoute(slug).slice(1) + "mcp", window.location.origin).href;
}
