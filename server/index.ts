import http from "http";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { WebSocketServer, type WebSocket } from "ws";
import { ChatService, type OutgoingPayload } from "./chat-service";
import { MessageStore } from "./store";

/** Repository root when started via `npm run server` / `tsx …/server/index.ts` from the project directory. */
const PROJECT_ROOT = process.cwd();

const PORT = Number(process.env.CRYSTALSELF_PORT || 3847);
const DATA_DIR = process.env.CRYSTALSELF_DATA || path.join(PROJECT_ROOT, "data");
const DB_PATH = path.join(DATA_DIR, "chat.sqlite");
const TOKEN = process.env.CRYSTALSELF_BRIDGE_TOKEN?.trim();
const CREDENTIALS_PATH = path.join(DATA_DIR, "credentials.json");

async function loadSavedCredentials(): Promise<{
  username: string;
  accessToken: string;
} | null> {
  try {
    const raw = await fsp.readFile(CREDENTIALS_PATH, "utf8");
    const j = JSON.parse(raw) as { username?: string; accessToken?: string };
    if (typeof j.username === "string" && typeof j.accessToken === "string") {
      return { username: j.username, accessToken: j.accessToken };
    }
  } catch {
    /* no saved credentials */
  }
  return null;
}

async function persistCredentials(username: string, accessToken: string): Promise<void> {
  try {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(
      CREDENTIALS_PATH,
      `${JSON.stringify({ username, accessToken }, null, 2)}\n`,
      "utf8"
    );
  } catch (err) {
    console.error("[CrystalSelf bridge] Could not save credentials:", err);
  }
}

const store = new MessageStore(DB_PATH);
const sockets = new Set<WebSocket>();

function broadcast(msg: OutgoingPayload): void {
  const line = JSON.stringify(msg);
  for (const socket of sockets) {
    if (socket.readyState === 1) socket.send(line);
  }
}

const chat = new ChatService(store, broadcast);

function safeJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function parseQuery(u: URL): Record<string, string> {
  const q: Record<string, string> = {};
  u.searchParams.forEach((v, k) => {
    q[k] = v;
  });
  return q;
}

const publicDir = path.join(PROJECT_ROOT, "server", "public");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

function serveStatic(pathname: string, res: http.ServerResponse): void {
  const safePath = pathname === "/" || pathname === "/index.html" ? "/index.html" : pathname;
  const file = path.join(publicDir, safePath.replace(/\.\./g, ""));
  const ext = path.extname(file).toLowerCase();
  const contentType = MIME[ext] ?? "application/octet-stream";

  fs.readFile(file, (err, data) => {
    if (err) {
      // Fall back to index.html for SPA client-side routing
      fs.readFile(path.join(publicDir, "index.html"), (err2, html) => {
        if (err2) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
      });
      return;
    }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1`);

  if (req.method === "GET" && url.pathname === "/api/health") {
    sendJson(res, 200, { ok: true, connected: chat.getState().connected });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/state") {
    sendJson(res, 200, chat.getState());
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/channels") {
    const fromDb = store.getChannelsFromMessages();
    const joined = chat.getState().channels;
    sendJson(res, 200, {
      joined,
      seenInHistory: fromDb,
    });
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/messages/query") {
    const q = parseQuery(url);
    const query = q.query?.trim() || undefined;
    if (!query) {
      sendJson(res, 400, { error: "query is required" });
      return;
    }
    const messages = store.getMessagesByQuery(query);
    sendJson(res, 200, { messages });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/messages") {
    const q = parseQuery(url);
    const limit = q.limit ? Number(q.limit) : 100;
    const before = q.before ? Number(q.before) : undefined;
    const after = q.after ? Number(q.after) : undefined;
    const channel = q.channel?.trim() || undefined;
    const messages = store.getMessages({
      channel,
      limit: Number.isFinite(limit) ? limit : 100,
      before: before !== undefined && Number.isFinite(before) ? before : undefined,
      after: after !== undefined && Number.isFinite(after) ? after : undefined,
    });
    sendJson(res, 200, { messages });
    return;
  }

  if (req.method === "GET") {
    serveStatic(url.pathname, res);
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

const wss = new WebSocketServer({ server });

wss.on("connection", (socket, req) => {
  if (TOKEN) {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const offered =
      url.searchParams.get("token") ||
      (typeof req.headers["x-bridge-token"] === "string"
        ? req.headers["x-bridge-token"]
        : null);
    if (offered !== TOKEN) {
      socket.close(4401, "Unauthorized");
      return;
    }
  }

  sockets.add(socket);
  chat.broadcastState();
  socket.send(
    JSON.stringify({
      type: "HISTORY",
      messages: store.getMessages({ limit: 50 }),
    } satisfies OutgoingPayload)
  );

  socket.on("message", async (raw) => {
    const parsed = safeJson(raw.toString());
    if (!isRecord(parsed) || typeof parsed.type !== "string") return;

    switch (parsed.type) {
      case "CONNECT":
        if (
          typeof parsed.username === "string" &&
          typeof parsed.accessToken === "string"
        ) {
          void persistCredentials(parsed.username, parsed.accessToken);
          await chat.connect(parsed.username, parsed.accessToken);
        }
        break;
      case "DISCONNECT":
        await chat.disconnect(false);
        break;
      case "JOIN_CHANNEL":
        if (typeof parsed.channel === "string") {
          await chat.joinChannel(parsed.channel);
        }
        break;
      case "PART_CHANNEL":
        if (typeof parsed.channel === "string") {
          chat.partChannel(parsed.channel);
        }
        break;
      case "SEND_MESSAGE":
        if (
          typeof parsed.channel === "string" &&
          typeof parsed.text === "string"
        ) {
          await chat.sendMessage(parsed.channel, parsed.text);
        }
        break;
      case "GET_STATE":
        socket.send(
          JSON.stringify({ type: "STATE_UPDATE", ...chat.getState() })
        );
        break;
      case "GET_HISTORY": {
        const limit =
          typeof parsed.limit === "number" && Number.isFinite(parsed.limit)
            ? parsed.limit
            : 100;
        const channel =
          typeof parsed.channel === "string" ? parsed.channel : undefined;
        const before =
          typeof parsed.before === "number" && Number.isFinite(parsed.before)
            ? parsed.before
            : undefined;
        socket.send(
          JSON.stringify({
            type: "HISTORY",
            messages: store.getMessages({ channel, limit, before }),
          } satisfies OutgoingPayload)
        );
        break;
      }
      default:
        break;
    }
  });

  socket.on("close", () => {
    sockets.delete(socket);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(
    `[CrystalSelf bridge] http://127.0.0.1:${PORT}/  |  ws://127.0.0.1:${PORT}`
  );
  console.log(`[CrystalSelf bridge] database: ${DB_PATH}`);
  console.log(`[CrystalSelf bridge] credentials file: ${CREDENTIALS_PATH}`);

  void (async () => {
    const envUser = process.env.CRYSTALSELF_TWITCH_USER?.trim();
    const envOAuth = process.env.CRYSTALSELF_TWITCH_OAUTH?.trim();
    if (envUser && envOAuth) {
      await persistCredentials(envUser, envOAuth);
      void chat.connect(envUser, envOAuth);
      return;
    }
    const saved = await loadSavedCredentials();
    if (saved) {
      void chat.connect(saved.username, saved.accessToken);
    }
  })();
});

process.on("SIGINT", () => {
  store.close();
  server.close();
  process.exit(0);
});
