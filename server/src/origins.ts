const PAGES_ORIGIN = "https://stephanusnicopratama.github.io";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin === PAGES_ORIGIN) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  if (url.pathname !== "/" || url.search || url.hash) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return LOCAL_HOSTS.has(host);
}
