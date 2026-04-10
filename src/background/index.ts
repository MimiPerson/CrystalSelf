import type {
  ExtensionMessage,
  StateUpdateMessage,
  ConnectionStatusMessage,
  ErrorMessage,
  ChatMessage,
} from "../types/messages";

const DEFAULT_BRIDGE_WS = "ws://127.0.0.1:3847";
const MAX_CACHED_MSG = 200;
const STORAGE_STATE = "cachedBridgeState";
const STORAGE_CHAT = "cachedChatLog";
const STORAGE_MENTIONS = "pendingMentionByChannel";

let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttemptMs = 2000;

let mentionBadgeCount = 0;
/** Lowercase channel → mention weight accumulated since last popup open. */
const mentionByChannel: Record<string, number> = {};

const twitchState: {
  connected: boolean;
  username: string | null;
  channels: string[];
} = {
  connected: false,
  username: null,
  channels: [],
};

const messageCache: Record<string, ChatMessage[]> = {};

console.log("[CrystalSelf] Background loaded (bridge WebSocket mode)");

function broadcast(message: ExtensionMessage) {
  browser.runtime.sendMessage(message).catch(() => {});
}

function sendError(message: string) {
  const msg: ErrorMessage = { type: "ERROR", message };
  broadcast(msg);
}

function persistBridgeSnapshot() {
  const snap: StateUpdateMessage = {
    type: "STATE_UPDATE",
    connected: twitchState.connected,
    username: twitchState.username,
    channels: [...twitchState.channels],
  };
  void browser.storage.local.set({ [STORAGE_STATE]: snap });
}

function applyStateUpdate(msg: StateUpdateMessage) {
  twitchState.connected = msg.connected;
  twitchState.username = msg.username;
  twitchState.channels = [...msg.channels];
  persistBridgeSnapshot();
}

function applyConnectionStatus(msg: ConnectionStatusMessage) {
  twitchState.connected = msg.connected;
  twitchState.username = msg.username;
  persistBridgeSnapshot();
}

function mentionIncrement(text: string): number {
  if (text.toLowerCase().includes("mimi_py")) return 1;
  if (/\bmimi\b/i.test(text)) return 2;
  return 0;
}

function bumpMentionBadge(msg: ChatMessage) {
  const inc = mentionIncrement(msg.text);
  if (!inc) return;
  const ch = msg.channel.toLowerCase();
  mentionByChannel[ch] = (mentionByChannel[ch] ?? 0) + inc;
  mentionBadgeCount += inc;
  const label = mentionBadgeCount > 99 ? "99+" : String(mentionBadgeCount);
  void browser.action.setBadgeText({ text: label });
  void browser.action.setBadgeBackgroundColor({ color: "#772ce8" });
  schedulePersistMentions();
}

function clearMentionBadge() {
  mentionBadgeCount = 0;
  for (const k of Object.keys(mentionByChannel)) delete mentionByChannel[k];
  void browser.action.setBadgeText({ text: "" });
  void browser.storage.local.remove(STORAGE_MENTIONS);
}

let persistMentionTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistMentions() {
  if (persistMentionTimer) return;
  persistMentionTimer = setTimeout(() => {
    persistMentionTimer = null;
    void browser.storage.local.set({ [STORAGE_MENTIONS]: { ...mentionByChannel } });
  }, 300);
}

function clonePendingMentions(): Record<string, number> {
  return { ...mentionByChannel };
}

function cacheIncomingChat(cm: ChatMessage) {
  const ch = cm.channel.toLowerCase();
  const arr = messageCache[ch] ?? [];
  messageCache[ch] = [...arr, cm].slice(-MAX_CACHED_MSG);
  schedulePersistMessages();
}

let persistChatTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistMessages() {
  if (persistChatTimer) return;
  persistChatTimer = setTimeout(() => {
    persistChatTimer = null;
    void browser.storage.local.set({ [STORAGE_CHAT]: messageCache });
  }, 400);
}

function cloneMessageCache(): Record<string, ChatMessage[]> {
  const o: Record<string, ChatMessage[]> = {};
  for (const k of Object.keys(messageCache)) {
    o[k] = [...messageCache[k]];
  }
  return o;
}

function handleBridgePayload(raw: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object" || !("type" in parsed)) return;
  const { type } = parsed as { type: string };
  switch (type) {
    case "STATE_UPDATE":
      applyStateUpdate(parsed as StateUpdateMessage);
      broadcast(parsed as ExtensionMessage);
      return;
    case "CONNECTION_STATUS":
      applyConnectionStatus(parsed as ConnectionStatusMessage);
      broadcast(parsed as ExtensionMessage);
      return;
    case "CHAT_MESSAGE": {
      const cm = parsed as ChatMessage;
      cacheIncomingChat(cm);
      bumpMentionBadge(cm);
      broadcast(cm);
      return;
    }
    case "ERROR":
    case "CHAT_EVENT":
      broadcast(parsed as ExtensionMessage);
      return;
    default:
      return;
  }
}

async function buildWsUrl(): Promise<string> {
  const s = await browser.storage.local.get(["bridgeWsUrl", "bridgeToken"]);
  const base =
    typeof s.bridgeWsUrl === "string" && s.bridgeWsUrl.trim().length > 0
      ? s.bridgeWsUrl.trim()
      : DEFAULT_BRIDGE_WS;
  const u = new URL(base);
  if (typeof s.bridgeToken === "string" && s.bridgeToken.trim()) {
    u.searchParams.set("token", s.bridgeToken.trim());
  }
  return u.toString();
}

function sendBridge(payload: Record<string, unknown>): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(payload));
  return true;
}

function scheduleReconnect() {
  if (reconnectTimer != null) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void openBridgeSocketIfNeeded().catch(() => {});
  }, reconnectAttemptMs);
  reconnectAttemptMs = Math.min(reconnectAttemptMs * 2, 60_000);
}

function attachWsHandlers(socket: WebSocket) {
  socket.onmessage = (ev) => {
    handleBridgePayload(String(ev.data));
  };
  socket.onerror = () => {
    sendError(
      "CrystalSelf bridge error — run `npm run server` (default ws://127.0.0.1:3847)."
    );
  };
  socket.onclose = () => {
    if (ws === socket) ws = null;
    scheduleReconnect();
  };
}

function onBridgeSocketOpen(socket: WebSocket) {
  reconnectAttemptMs = 2000;
  socket.send(JSON.stringify({ type: "GET_STATE" }));
  void browser.storage.local.get(["username", "accessToken"]).then((s) => {
    if (s.username && s.accessToken) {
      socket.send(
        JSON.stringify({
          type: "CONNECT",
          username: s.username as string,
          accessToken: s.accessToken as string,
        })
      );
    }
  });
}

function waitForWsOpen(socket: WebSocket, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.readyState === WebSocket.OPEN) {
      resolve();
      return;
    }
    const t = setTimeout(() => {
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("error", onErr);
      reject(new Error("WebSocket open timed out"));
    }, timeoutMs);
    function onOpen() {
      clearTimeout(t);
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("error", onErr);
      resolve();
    }
    function onErr() {
      clearTimeout(t);
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("error", onErr);
      reject(new Error("WebSocket failed"));
    }
    socket.addEventListener("open", onOpen, { once: true });
    socket.addEventListener("error", onErr, { once: true });
  });
}

async function openBridgeSocketIfNeeded(): Promise<void> {
  if (ws?.readyState === WebSocket.OPEN) return;
  if (ws?.readyState === WebSocket.CONNECTING) {
    await waitForWsOpen(ws, 15_000);
    return;
  }

  const url = await buildWsUrl();
  const socket = new WebSocket(url);
  ws = socket;
  attachWsHandlers(socket);
  await waitForWsOpen(socket, 15_000);
  onBridgeSocketOpen(socket);
}

async function hydrateFromStorage() {
  const s = await browser.storage.local.get([STORAGE_STATE, STORAGE_CHAT, STORAGE_MENTIONS]);
  const st = s[STORAGE_STATE];
  if (
    st &&
    typeof st === "object" &&
    (st as StateUpdateMessage).type === "STATE_UPDATE" &&
    Array.isArray((st as StateUpdateMessage).channels)
  ) {
    applyStateUpdate(st as StateUpdateMessage);
  }
  const chat = s[STORAGE_CHAT];
  if (chat && typeof chat === "object" && !Array.isArray(chat)) {
    for (const k of Object.keys(chat as Record<string, ChatMessage[]>)) {
      const arr = (chat as Record<string, ChatMessage[]>)[k];
      if (!Array.isArray(arr)) continue;
      messageCache[k] = arr.filter(
        (m) =>
          m &&
          typeof m === "object" &&
          typeof (m as ChatMessage).id === "string" &&
          typeof (m as ChatMessage).channel === "string"
      ) as ChatMessage[];
    }
  }
  const men = s[STORAGE_MENTIONS];
  if (men && typeof men === "object" && !Array.isArray(men)) {
    for (const k of Object.keys(men as Record<string, number>)) {
      const n = (men as Record<string, unknown>)[k];
      if (typeof n === "number" && n > 0) {
        mentionByChannel[k.toLowerCase()] = n;
      }
    }
    const total = Object.values(mentionByChannel).reduce((a, b) => a + b, 0);
    if (total > 0) {
      mentionBadgeCount = total;
      const label = total > 99 ? "99+" : String(total);
      void browser.action.setBadgeText({ text: label });
      void browser.action.setBadgeBackgroundColor({ color: "#772ce8" });
    }
  }
}

/** Hydrate disk cache, then open the bridge (service worker cold-start safe). */
const backgroundReady = (async () => {
  await hydrateFromStorage();
  await openBridgeSocketIfNeeded().catch(() => {});
})();

async function connectAcc(username: string, accessToken: string) {
  console.log(`[CrystalSelf] CONNECT via bridge as ${username}`);
  await browser.storage.local.set({ username, accessToken });
  try {
    await backgroundReady;
    await openBridgeSocketIfNeeded();
    if (!sendBridge({ type: "CONNECT", username, accessToken })) {
      sendError("Bridge socket is not open.");
    }
  } catch (err) {
    sendError(
      `Cannot reach the CrystalSelf bridge (${(err as Error).message}). Start the server first.`
    );
  }
}

async function disconnectAcc() {
  sendBridge({ type: "DISCONNECT" });
  await browser.storage.local.remove([
    "username",
    "accessToken",
    STORAGE_STATE,
    STORAGE_CHAT,
    STORAGE_MENTIONS,
  ]);
  for (const k of Object.keys(messageCache)) delete messageCache[k];
  clearMentionBadge();
  twitchState.connected = false;
  twitchState.username = null;
  twitchState.channels = [];
  broadcast({
    type: "STATE_UPDATE",
    connected: false,
    username: null,
    channels: [],
  });
}

async function joinChannel(channel: string) {
  try {
    await backgroundReady;
    await openBridgeSocketIfNeeded();
    if (!sendBridge({ type: "JOIN_CHANNEL", channel })) {
      sendError("Bridge not connected.");
    }
  } catch {
    sendError("Bridge not available.");
  }
}

async function partChannel(channel: string) {
  try {
    await backgroundReady;
    await openBridgeSocketIfNeeded();
    if (!sendBridge({ type: "PART_CHANNEL", channel })) {
      sendError("Bridge not connected.");
    }
  } catch {
    sendError("Bridge not available.");
  }
}

async function sendChat(channel: string, text: string) {
  try {
    await backgroundReady;
    await openBridgeSocketIfNeeded();
    if (!sendBridge({ type: "SEND_MESSAGE", channel, text })) {
      sendError("Bridge not connected.");
    }
  } catch {
    sendError("Bridge not available.");
  }
}

async function handleRuntimeMessage(
  message: ExtensionMessage
): Promise<unknown> {
  switch (message.type) {
    case "CLEAR_MENTION_BADGE":
      clearMentionBadge();
      break;
    case "CONNECT":
      await connectAcc(message.username, message.accessToken);
      break;
    case "DISCONNECT":
      await disconnectAcc();
      break;
    case "JOIN_CHANNEL":
      await joinChannel(message.channel);
      break;
    case "PART_CHANNEL":
      await partChannel(message.channel);
      break;
    case "SEND_MESSAGE":
      await sendChat(message.channel, message.text);
      break;
    case "GET_STATE": {
      const stateMsg: StateUpdateMessage = {
        type: "STATE_UPDATE",
        connected: twitchState.connected,
        username: twitchState.username,
        channels: [...twitchState.channels],
      };
      return {
        ...stateMsg,
        messages: cloneMessageCache(),
        pendingMentions: clonePendingMentions(),
      };
    }
  }
  return { ok: true };
}

browser.runtime.onMessage.addListener(
  (message: ExtensionMessage): Promise<unknown> => {
    return backgroundReady.then(() => handleRuntimeMessage(message));
  }
);
