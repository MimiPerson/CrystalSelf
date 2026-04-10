import Database from "better-sqlite3";
import path from "path";
import fs from "fs";
export interface StoredChatMessage {
  id: string;
  channel: string;
  username: string;
  text: string;
  color: string | null;
  timestamp: number;
}

export class MessageStore {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT NOT NULL,
        channel TEXT NOT NULL,
        username TEXT NOT NULL,
        text TEXT NOT NULL,
        color TEXT,
        timestamp INTEGER NOT NULL,
        PRIMARY KEY (id, channel)
      );
      CREATE INDEX IF NOT EXISTS idx_messages_channel_time
        ON messages (channel, timestamp DESC);

      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  saveMessage(msg: StoredChatMessage): void {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO messages (id, channel, username, text, color, timestamp)
      VALUES (@id, @channel, @username, @text, @color, @timestamp)
    `);
    stmt.run({
      id: msg.id,
      channel: msg.channel.toLowerCase(),
      username: msg.username,
      text: msg.text,
      color: msg.color,
      timestamp: msg.timestamp,
    });
  }

  getChannelsFromMessages(): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT channel FROM messages ORDER BY channel COLLATE NOCASE`
      )
      .all() as { channel: string }[];
    return rows.map((r) => r.channel);
  }
  getMessagesByQuery(query: string): StoredChatMessage[] {
    return this.db
      .prepare(
        `SELECT id, channel, username, text, color, timestamp FROM messages
         WHERE text LIKE '%' || ? || '%' OR username LIKE '%' || ? || '%'
         ORDER BY timestamp DESC`
      )
      .all(query, query) as StoredChatMessage[];
  }

  getMessages(options: {
    channel?: string;
    limit: number;
    before?: number;
    /** Exclusive lower bound — rows with `timestamp > after`, ascending (for live refresh). */
    after?: number;
  }): StoredChatMessage[] {
    const limit = Math.min(Math.max(1, options.limit), 2000);
    if (options.channel) {
      const ch = options.channel.toLowerCase();
      if (options.after !== undefined) {
        return this.db
          .prepare(
            `SELECT id, channel, username, text, color, timestamp FROM messages
             WHERE channel = ? AND timestamp > ?
             ORDER BY timestamp ASC
             LIMIT ?`
          )
          .all(ch, options.after, limit) as StoredChatMessage[];
      }
      if (options.before !== undefined) {
        return this.db
          .prepare(
            `SELECT id, channel, username, text, color, timestamp FROM messages
             WHERE channel = ? AND timestamp < ?
             ORDER BY timestamp DESC
             LIMIT ?`
          )
          .all(ch, options.before, limit) as StoredChatMessage[];
      }
      return this.db
        .prepare(
          `SELECT id, channel, username, text, color, timestamp FROM messages
           WHERE channel = ?
           ORDER BY timestamp DESC
           LIMIT ?`
        )
        .all(ch, limit) as StoredChatMessage[];
    }
    if (options.after !== undefined) {
      return this.db
        .prepare(
          `SELECT id, channel, username, text, color, timestamp FROM messages
           WHERE timestamp > ?
           ORDER BY timestamp ASC
           LIMIT ?`
        )
        .all(options.after, limit) as StoredChatMessage[];
    }
    if (options.before !== undefined) {
      return this.db
        .prepare(
          `SELECT id, channel, username, text, color, timestamp FROM messages
           WHERE timestamp < ?
           ORDER BY timestamp DESC
           LIMIT ?`
        )
        .all(options.before, limit) as StoredChatMessage[];
    }
    return this.db
      .prepare(
        `SELECT id, channel, username, text, color, timestamp FROM messages
         ORDER BY timestamp DESC
         LIMIT ?`
      )
      .all(limit) as StoredChatMessage[];
  }

  getJoinedChannels(): string[] {
    const row = this.db
      .prepare(`SELECT value FROM kv WHERE key = 'channels'`)
      .get() as { value: string } | undefined;
    if (!row) return [];
    try {
      const parsed = JSON.parse(row.value) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((c): c is string => typeof c === "string")
        .map((c) => c.toLowerCase());
    } catch {
      return [];
    }
  }

  setJoinedChannels(channels: string[]): void {
    const unique = [...new Set(channels.map((c) => c.toLowerCase()))];
    this.db
      .prepare(
        `INSERT INTO kv (key, value) VALUES ('channels', @value)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run({ value: JSON.stringify(unique) });
  }

  close(): void {
    this.db.close();
  }
}
