import { useEffect, useReducer, useRef, useState } from "react";
import type {
  ExtensionMessage,
  ChatMessage as ChatMsg,
  StateUpdateMessage,
} from "../../types/messages";
import { AuthPanel } from "./AuthPanel";
import { ChatTab } from "./ChatTab";
import { SettingsTab } from "./SettingsTab";

export type Tab = "chat" | "settings";

export interface AppState {
  connected: boolean;
  username: string | null;
  channels: string[];
  activeChannel: string | null;
  messages: Record<string, ChatMsg[]>;
  /** Per-channel mention score from background (toolbar badge breakdown). */
  mentionByChannel: Record<string, number>;
  tab: Tab;
  error: string | null;
}

type Action =
  | { type: "SET_STATE"; payload: StateUpdateMessage }
  | { type: "CONNECTED"; username: string }
  | { type: "DISCONNECTED" }
  | { type: "ADD_MESSAGE"; msg: ChatMsg }
  | { type: "HYDRATE_MESSAGES"; messages: Record<string, ChatMsg[]> }
  | { type: "SET_PENDING_MENTIONS"; payload: Record<string, number> }
  | { type: "CLEAR_PENDING_MENTIONS" }
  | { type: "JOIN_CHANNEL"; channel: string }
  | { type: "PART_CHANNEL"; channel: string }
  | { type: "SET_ACTIVE_CHANNEL"; channel: string }
  | { type: "SET_TAB"; tab: Tab }
  | { type: "SET_ERROR"; message: string | null };

const MAX_MESSAGES = 200;

function topMentionChannel(
  channels: string[],
  pending: Record<string, number>
): string | null {
  let best: string | null = null;
  let nmax = 0;
  for (const c of channels) {
    const key = c.toLowerCase();
    const n = pending[key] ?? 0;
    if (n > nmax) {
      nmax = n;
      best = c;
    }
  }
  return nmax > 0 ? best : null;
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "SET_STATE": {
      const p = action.payload;
      const chans = p.channels;
      const clearMessages = !p.connected && chans.length === 0;
      const nextActive =
        chans.length > 0
          ? state.activeChannel && chans.includes(state.activeChannel)
            ? state.activeChannel
            : chans[0] ?? null
          : null;
      return {
        ...state,
        connected: p.connected,
        username: p.username,
        channels: chans,
        activeChannel: nextActive,
        messages: clearMessages ? {} : state.messages,
        mentionByChannel: clearMessages ? {} : state.mentionByChannel,
      };
    }
    case "CONNECTED":
      return { ...state, connected: true, username: action.username };
    case "DISCONNECTED":
      return { ...state, connected: false };
    case "ADD_MESSAGE": {
      const ch = action.msg.channel;
      const prev = state.messages[ch] ?? [];
      const next = [...prev, action.msg].slice(-MAX_MESSAGES);
      return {
        ...state,
        messages: { ...state.messages, [ch]: next },
        activeChannel: state.activeChannel ?? ch,
      };
    }
    case "HYDRATE_MESSAGES":
      return { ...state, messages: action.messages };
    case "SET_PENDING_MENTIONS": {
      const pendingRaw = action.payload;
      const pending: Record<string, number> = {};
      for (const [k, v] of Object.entries(pendingRaw)) {
        if (typeof v === "number" && v > 0) {
          pending[k.toLowerCase()] = v;
        }
      }
      const top = topMentionChannel(state.channels, pending);
      const keepActive =
        state.activeChannel &&
        state.channels.includes(state.activeChannel) &&
        (pending[state.activeChannel.toLowerCase()] ?? 0) > 0;
      return {
        ...state,
        mentionByChannel: { ...pending },
        activeChannel: keepActive
          ? state.activeChannel
          : top != null
            ? top
            : state.channels.length > 0
              ? state.activeChannel &&
                  state.channels.includes(state.activeChannel)
                ? state.activeChannel
                : state.channels[0] ?? null
              : null,
      };
    }
    case "CLEAR_PENDING_MENTIONS":
      return { ...state, mentionByChannel: {} };
    case "JOIN_CHANNEL": {
      const ch = action.channel.toLowerCase();
      if (state.channels.includes(ch)) return state;
      return {
        ...state,
        channels: [...state.channels, ch],
        activeChannel: state.activeChannel ?? ch,
      };
    }
    case "PART_CHANNEL": {
      const ch = action.channel.toLowerCase();
      const channels = state.channels.filter((c) => c !== ch);
      const msgs = { ...state.messages };
      delete msgs[ch];
      const mb = { ...state.mentionByChannel };
      delete mb[ch];
      return {
        ...state,
        channels,
        messages: msgs,
        mentionByChannel: mb,
        activeChannel:
          state.activeChannel === ch ? (channels[0] ?? null) : state.activeChannel,
      };
    }
    case "SET_ACTIVE_CHANNEL":
      return { ...state, activeChannel: action.channel };
    case "SET_TAB":
      return { ...state, tab: action.tab };
    case "SET_ERROR":
      return { ...state, error: action.message };
    default:
      return state;
  }
}

type GetStateReply = StateUpdateMessage & {
  messages?: Record<string, ChatMsg[]>;
  pendingMentions?: Record<string, number>;
};

function parseGetStateReply(raw: unknown): GetStateReply | null {
  if (
    raw &&
    typeof raw === "object" &&
    (raw as StateUpdateMessage).type === "STATE_UPDATE"
  ) {
    return raw as GetStateReply;
  }
  return null;
}

const initialState: AppState = {
  connected: false,
  username: null,
  channels: [],
  activeChannel: null,
  messages: {},
  mentionByChannel: {},
  tab: "chat",
  error: null,
};

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedConnectAttemptRef = useRef(false);
  const [authBootstrapDone, setAuthBootstrapDone] = useState(false);

  // Restore session: GET_STATE (cached chat + per-channel mentions), then CONNECT if needed
  useEffect(() => {
    let alive = true;

    const applyReply = (reply: GetStateReply) => {
      dispatch({ type: "SET_STATE", payload: reply });
      if (reply.messages && Object.keys(reply.messages).length > 0) {
        dispatch({ type: "HYDRATE_MESSAGES", messages: reply.messages });
      }
      const pm = reply.pendingMentions;
      if (pm && Object.keys(pm).length > 0) {
        dispatch({ type: "SET_PENDING_MENTIONS", payload: pm });
      }
      if (reply.connected) setAuthBootstrapDone(true);
    };

    (async () => {
      try {
        const raw = await browser.runtime.sendMessage({ type: "GET_STATE" });
        if (!alive) return;

        const first = parseGetStateReply(raw);
        if (first?.connected) {
          applyReply(first);
          return;
        }

        const stored = await browser.storage.local.get([
          "username",
          "accessToken",
        ]);
        if (!alive) return;

        if (stored.username && stored.accessToken) {
          savedConnectAttemptRef.current = true;
          await browser.runtime.sendMessage({
            type: "CONNECT",
            username: stored.username as string,
            accessToken: stored.accessToken as string,
          });
          for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 200));
            if (!alive) return;
            const again = parseGetStateReply(
              await browser.runtime.sendMessage({ type: "GET_STATE" })
            );
            if (again?.connected) {
              applyReply(again);
              savedConnectAttemptRef.current = false;
              return;
            }
          }
          const last = parseGetStateReply(
            await browser.runtime.sendMessage({ type: "GET_STATE" })
          );
          if (last) applyReply(last);
          savedConnectAttemptRef.current = false;
          return;
        }

        if (first) applyReply(first);
      } catch {
        /* fall through */
      } finally {
        if (alive) {
          await browser.runtime.sendMessage({ type: "CLEAR_MENTION_BADGE" });
          setAuthBootstrapDone(true);
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  // Listen for messages from background
  useEffect(() => {
    const listener = (message: ExtensionMessage) => {
      switch (message.type) {
        case "STATE_UPDATE":
          dispatch({ type: "SET_STATE", payload: message });
          break;
        case "CHAT_MESSAGE":
          dispatch({ type: "ADD_MESSAGE", msg: message });
          break;
        case "CHAT_EVENT":
          break;
        case "CONNECTION_STATUS":
          if (message.connected && message.username) {
            savedConnectAttemptRef.current = false;
            dispatch({ type: "CONNECTED", username: message.username });
            setAuthBootstrapDone(true);
            void browser.runtime
              .sendMessage({ type: "GET_STATE" })
              .then((response: unknown) => {
                const r = parseGetStateReply(response);
                if (r) {
                  dispatch({ type: "SET_STATE", payload: r });
                  if (r.messages && Object.keys(r.messages).length > 0) {
                    dispatch({ type: "HYDRATE_MESSAGES", messages: r.messages });
                  }
                  if (r.pendingMentions && Object.keys(r.pendingMentions).length > 0) {
                    dispatch({
                      type: "SET_PENDING_MENTIONS",
                      payload: r.pendingMentions,
                    });
                  }
                }
              });
          } else {
            dispatch({ type: "DISCONNECTED" });
            if (savedConnectAttemptRef.current) {
              savedConnectAttemptRef.current = false;
              setAuthBootstrapDone(true);
            }
          }
          break;
        case "ERROR":
          dispatch({ type: "SET_ERROR", message: message.message });
          if (savedConnectAttemptRef.current) {
            savedConnectAttemptRef.current = false;
            setAuthBootstrapDone(true);
          }
          if (errorTimer.current) clearTimeout(errorTimer.current);
          errorTimer.current = setTimeout(
            () => dispatch({ type: "SET_ERROR", message: null }),
            5000
          );
          break;
      }
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  }, []);

  const handleConnect = (username: string, accessToken: string) => {
    browser.runtime.sendMessage({ type: "CONNECT", username, accessToken });
  };

  const handleDisconnect = () => {
    browser.runtime.sendMessage({ type: "DISCONNECT" });
  };

  const handleJoin = (channel: string) => {
    const ch = channel.replace(/^#/, "").toLowerCase().trim();
    if (!ch) return;
    dispatch({ type: "JOIN_CHANNEL", channel: ch });
    browser.runtime.sendMessage({ type: "JOIN_CHANNEL", channel: ch });
  };

  const handlePart = (channel: string) => {
    dispatch({ type: "PART_CHANNEL", channel });
    browser.runtime.sendMessage({ type: "PART_CHANNEL", channel });
  };

  const mentionSummary = Object.entries(state.mentionByChannel)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  const showMentionBanner = mentionSummary.length > 0;

  const handleSend = (channel: string, text: string) => {
    browser.runtime.sendMessage({ type: "SEND_MESSAGE", channel, text });
    // Optimistically add own message
    if (state.username) {
      dispatch({
        type: "ADD_MESSAGE",
        msg: {
          type: "CHAT_MESSAGE",
          channel,
          username: state.username,
          text,
          color: "#9147ff",
          timestamp: Date.now(),
          id: `local-${Date.now()}`,
        },
      });
    }
  };

  return (
    <div className="app">
      <header className="header">
        <h1>CrystalSelf</h1>
        <div className={`status-dot ${state.connected ? "connected" : ""}`} title={state.connected ? "Connected" : "Disconnected"} />
      </header>

      {showMentionBanner && (
        <div className="mention-banner">
          <span className="mention-banner-label">Mentioned in</span>
          <span className="mention-banner-chans">
            {mentionSummary.map(([ch, n]) => (
              <button
                key={ch}
                type="button"
                className="mention-chip"
                onClick={() => {
                  dispatch({ type: "SET_ACTIVE_CHANNEL", channel: ch });
                  dispatch({ type: "SET_TAB", tab: "chat" });
                }}
              >
                #{ch} <span className="mention-plus">+{n}</span>
              </button>
            ))}
          </span>
          <button
            type="button"
            className="mention-dismiss"
            onClick={() => dispatch({ type: "CLEAR_PENDING_MENTIONS" })}
          >
            Dismiss
          </button>
        </div>
      )}

      {!state.connected ? (
        !authBootstrapDone ? (
          <div className="auth-panel">
            <p className="auth-loading">Connecting with saved credentials…</p>
          </div>
        ) : (
          <AuthPanel onConnect={handleConnect} />
        )
      ) : (
        <div className="main-view">
          <nav className="tabs">
            <button
              className={`tab ${state.tab === "chat" ? "active" : ""}`}
              onClick={() => dispatch({ type: "SET_TAB", tab: "chat" })}
            >
              Chat
            </button>
            <button
              className={`tab ${state.tab === "settings" ? "active" : ""}`}
              onClick={() => dispatch({ type: "SET_TAB", tab: "settings" })}
            >
              Settings
            </button>
          </nav>

          {state.tab === "chat" && (
            <ChatTab
              state={state}
              onJoin={handleJoin}
              onPart={handlePart}
              onSend={handleSend}
              onSetActiveChannel={(ch) =>
                dispatch({ type: "SET_ACTIVE_CHANNEL", channel: ch })
              }
            />
          )}

          {state.tab === "settings" && (
            <SettingsTab
              username={state.username!}
              channels={state.channels}
              onDisconnect={handleDisconnect}
            />
          )}
        </div>
      )}

      {state.error && <div className="error-banner">{state.error}</div>}
    </div>
  );
}
