/** Twitch paths that are not channel login names. */
const RESERVED = new Set([
  "directory",
  "downloads",
  "settings",
  "p",
  "popout",
  "videos",
  "schedule",
  "about",
  "clips",
  "clip",
  "search",
  "subscriptions",
  "subs",
  "wallet",
  "turbo",
  "prime",
  "creatorcamp",
  "jobs",
  "products",
  "security",
  "mod",
  "moderator",
  "team",
  "activate",
  "user",
]);

function normalizeLogin(s: string): string {
  return s.replace(/^#/, "").trim().toLowerCase();
}

/**
 * Login segment from the current Twitch page, or null if not a channel view.
 */
function channelFromPage(): string | null {
  const path = new URL(location.href).pathname;

  const popout = path.match(/^\/popout\/([^/]+)/i);
  if (popout) {
    const login = normalizeLogin(popout[1]!);
    return isChannelLogin(login) ? login : null;
  }

  const parts = path.split("/").filter(Boolean);
  const first = parts[0];
  if (!first) return null;

  const login = normalizeLogin(first);
  if (!login || RESERVED.has(login)) return null;
  if (!isChannelLogin(login)) return null;

  return login;
}

function isChannelLogin(s: string): boolean {
  /* Twitch logins are often 4–25 chars; some legacy names are 3 (e.g. xqc). */
  return /^[a-zA-Z0-9_]{3,25}$/.test(s);
}

let lastJoined: string | null = null;

function syncJoin(): void {
  const ch = channelFromPage();
  if (!ch || ch === lastJoined) return;
  lastJoined = ch;
  browser.runtime
    .sendMessage({ type: "JOIN_CHANNEL", channel: ch })
    .catch(() => {});
}

syncJoin();

window.addEventListener("popstate", syncJoin);

/** Twitch client-side navigations don't always fire popstate; poll lightly. */
setInterval(syncJoin, 2000);
