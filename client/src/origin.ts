function configuredOrigin(): string | null {
  const raw = import.meta.env.VITE_SERVER_ORIGIN;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const url = new URL(trimmed);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("VITE_SERVER_ORIGIN must be an http(s) origin");
  }
  return url.origin;
}

function httpPath(path: "/leaderboard" | "/health"): string {
  const origin = configuredOrigin();
  return origin ? `${origin}${path}` : path;
}

export function leaderboardUrl(): string {
  return httpPath("/leaderboard");
}

export function healthUrl(): string {
  return httpPath("/health");
}

export function hasServerOrigin(): boolean {
  const raw = import.meta.env.VITE_SERVER_ORIGIN;
  return typeof raw === "string" && raw.trim() !== "";
}

function localHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

export function pageHasServer(): boolean {
  return hasServerOrigin() || localHost(location.hostname);
}

export function socketUrl(): string {
  const origin = configuredOrigin();
  if (!origin) {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${location.host}/ws`;
  }
  const url = new URL(origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws";
  url.search = "";
  url.hash = "";
  return url.toString();
}
