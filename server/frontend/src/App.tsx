import { useState, useEffect, useRef, useCallback } from "react";
import type { ChatMessage, StateResponse, ChannelsResponse, MessagesResponse } from "./types";
import styles from "./App.module.css";

const MAX_LIMIT = 500;
const MIN_LIMIT = 20;
const POLL_INTERVAL = 3000;

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function rowKey(m: ChatMessage): string {
  return `${m.channel}\0${m.id}`;
}

export default function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [channels, setChannels] = useState<string[]>([]);
  const [selectedChannel, setSelectedChannel] = useState("");
  const [limit, setLimit] = useState(100);
  const [isLive, setIsLive] = useState(true);
  const [status, setStatus] = useState("");
  const [canLoadMore, setCanLoadMore] = useState(false);

  const seenIds = useRef(new Set<string>());
  const oldestTs = useRef<number | null>(null);
  const newestTs = useRef<number | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const effectiveLimit = Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, limit));

  const loadState = useCallback(async () => {
    try {
      const r = await fetch("/api/state");
      const s = (await r.json()) as StateResponse;
      setStatus(
        s.connected
          ? `Bridge: connected as ${s.username ?? "?"} · ${s.channels.length} channel(s)`
          : "Bridge: disconnected (logs still on disk)"
      );
    } catch {
      /* ignore */
    }
  }, []);

  const loadChannels = useCallback(async () => {
    try {
      const r = await fetch("/api/channels");
      const d = (await r.json()) as ChannelsResponse;
      const merged = Array.from(
        new Set([...(d.joined ?? []), ...(d.seenInHistory ?? [])])
      ).sort();
      setChannels(merged);
    } catch {
      /* ignore */
    }
  }, []);

const timeout = useRef<NodeJS.Timeout | null>(null);
  const filterMessages = useCallback(async (query: string) => {
    if(!query) {
      fetchMessages({ prepend: false });
      return;
    }
    if(timeout.current) {
      clearTimeout(timeout.current);
    }

    timeout.current = setTimeout(async () => {
      let url = `/api/messages/query?query=${encodeURIComponent(query)}`;
      try {
        const r = await fetch(url);
        const data = (await r.json()) as MessagesResponse;
        setMessages(data.messages);
      } catch {
        /* ignore */
      }
    }, 1000);
  }, []);

  const fetchMessages = useCallback(
    async (opts: { before?: number; prepend?: boolean } = {}) => {
      const { before, prepend = false } = opts;
      let url = `/api/messages?limit=${effectiveLimit}`;
      if (selectedChannel) url += `&channel=${encodeURIComponent(selectedChannel)}`;
      if (before != null) url += `&before=${before}`;

      try {
        const r = await fetch(url);
        const data = (await r.json()) as MessagesResponse;
        const msgs = [...(data.messages ?? [])].sort((a, b) => a.timestamp - b.timestamp);

        if (!prepend) {
          seenIds.current.clear();
          oldestTs.current = null;
          newestTs.current = null;
        }

        msgs.forEach((m) => seenIds.current.add(rowKey(m)));

        if (prepend) {
          if (msgs.length) oldestTs.current = msgs[0].timestamp;
          setMessages((prev) => [...msgs, ...prev]);
        } else {
          setMessages(msgs);
          oldestTs.current = msgs.length ? msgs[0].timestamp : null;
          newestTs.current = msgs.length ? Math.max(...msgs.map((m) => m.timestamp)) : null;
          requestAnimationFrame(() => {
            if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
          });
        }

        setCanLoadMore(msgs.length >= effectiveLimit);
      } catch {
        /* ignore */
      }
    },
    [effectiveLimit, selectedChannel]
  );

  const pollLatest = useCallback(async () => {
    if (!isLive || newestTs.current == null) return;
    let url = `/api/messages?limit=150&after=${newestTs.current}`;
    if (selectedChannel) url += `&channel=${encodeURIComponent(selectedChannel)}`;

    try {
      const r = await fetch(url);
      const data = (await r.json()) as MessagesResponse;
      const msgs = [...(data.messages ?? [])].sort((a, b) => a.timestamp - b.timestamp);
      const fresh = msgs.filter((m) => !seenIds.current.has(rowKey(m)));
      if (!fresh.length) return;

      fresh.forEach((m) => seenIds.current.add(rowKey(m)));
      newestTs.current = Math.max(newestTs.current, ...fresh.map((m) => m.timestamp));

      const log = logRef.current;
      const atBottom = log ? log.scrollHeight - log.scrollTop - log.clientHeight < 100 : false;
      setMessages((prev) => [...prev, ...fresh]);
      if (atBottom) {
        requestAnimationFrame(() => {
          if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
        });
      }
    } catch {
      /* ignore */
    }
  }, [isLive, selectedChannel]);

  const handleRefresh = useCallback(() => {
    oldestTs.current = null;
    newestTs.current = null;
    fetchMessages({ prepend: false });
    loadState();
    loadChannels();
  }, [fetchMessages, loadState, loadChannels]);

  // Initial load
  useEffect(() => {
    loadState();
    loadChannels();
  }, [loadState, loadChannels]);

  // Fetch messages when channel or limit changes
  useEffect(() => {
    fetchMessages({ prepend: false });
  }, [fetchMessages]);

  // Polling
  useEffect(() => {
    const id = setInterval(() => {
      loadState();
      loadChannels();
      pollLatest();
    }, POLL_INTERVAL);
    return () => clearInterval(id);
  }, [loadState, loadChannels, pollLatest]);

  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>CrystalSelf archive</h1>

        <div>
          <label htmlFor="channel" className={styles.label}>Channel</label>
          <select
            id="channel"
            className={styles.control}
            value={selectedChannel}
            onChange={(e) => setSelectedChannel(e.target.value)}
          >
            <option value="">All channels</option>
            {channels.map((c) => (
              <option key={c} value={c}>#{c}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="query" className={styles.label}>Query</label>
          <input
            id="query"
            type="text"
            className={styles.control}
            
            onChange={(e) => filterMessages(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="limit" className={styles.label}>Batch</label>
          <input
            id="limit"
            type="number"
            min={MIN_LIMIT}
            max={MAX_LIMIT}
            className={styles.control}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
        </div>

        <div className={styles.actions}>
          <label className={styles.liveLabel}>
            <input
              type="checkbox"
              checked={isLive}
              onChange={(e) => setIsLive(e.target.checked)}
            />
            Live
          </label>
          <button type="button" className={styles.button} onClick={handleRefresh}>
            Refresh
          </button>
        </div>

        <span className={styles.meta}>{status}</span>
      </header>

      <div ref={logRef} className={styles.log}>
        {messages?.map((m) => (
          <MessageRow key={rowKey(m)} message={m} />
        ))}
      </div>

      <button
        type="button"
        className={styles.loadMore}
        disabled={!canLoadMore}
        onClick={() => {
          if (oldestTs.current != null) {
            fetchMessages({ before: oldestTs.current, prepend: true });
          }
        }}
      >
        Load older
      </button>
    </>
  );
}

function MessageRow({ message: m }: { message: ChatMessage }) {
  const color = m.color ?? "#b9a3e6";
  return (
    <div className={styles.row} style={{ borderLeftColor: color }}>
      <span className={styles.time}>{fmtTime(m.timestamp)}</span>
      <span className={styles.chan}>#{m.channel}</span>
      <span className={styles.user} style={{ color }}>{m.username}</span>
      {m.text}
    </div>
  );
}
