import { StaticAuthProvider } from "@twurple/auth";
import { ChatClient } from "@twurple/chat";

import type { MessageStore } from "./store.ts";
import { attachChatClientBridge, type ChatEventPayload } from "./bridge-events";
import functionHandler from "./functions/functionHandler";
import type { CommandContext } from "./functions/types";
import { ChatMessage, ConnectionStatusMessage } from "../src/types/messages.js";

export type OutgoingPayload =
  | ChatMessage
  | ConnectionStatusMessage
  | ChatEventPayload
  | { type: "STATE_UPDATE"; connected: boolean; username: string | null; channels: string[] }
  | { type: "ERROR"; message: string }
  | { type: "HISTORY"; messages: import("./store.ts").StoredChatMessage[] };



  
export class ChatService {
  private client: ChatClient | null = null;
  private connected = false;
  private username: string | null = null;
  private readonly channels = new Set<string>();

  constructor(
    private readonly store: MessageStore,
    private readonly emit: (msg: OutgoingPayload) => void
  ) {
    for (const ch of store.getJoinedChannels()) {
      this.channels.add(ch);
    }
  }

  getState() {
    return {
      connected: this.connected,
      username: this.username,
      channels: [...this.channels],
    };
  }

  broadcastState(): void {
    this.emit({
      type: "STATE_UPDATE",
      ...this.getState(),
    });
  }

  async connect(user: string, accessToken: string): Promise<void> {
    if (this.client) {
      await this.disconnectInternal();
    }

    try {
      const authProvider = new StaticAuthProvider("unused", accessToken);
      const channels = [...this.channels];
      const client = new ChatClient({
        authProvider,
        channels: channels.map((c) => (c.startsWith("#") ? c : `#${c}`)),
        requestMembershipEvents: true,
        rejoinChannelsOnReconnect: true,
      });

      const saveLine = (
        channel: string,
        userName: string,
        text: string,
        msg: { userInfo: { color?: string | null }; date: Date; id: string }
      ) => {
        const chatMsg: ChatMessage = {
          type: "CHAT_MESSAGE",
          channel: channel.replace(/^#/, "").toLowerCase(),
          username: userName,
          text,
          color: msg.userInfo.color ?? null,
          timestamp: msg.date.getTime(),
          id: msg.id,
        };
        this.store.saveMessage(chatMsg);
        this.emit(chatMsg);
      };

      client.onMessage((channel, userName, text, msg) => {
        saveLine(channel, userName, text, msg);
        if (
          (text.startsWith("uwu: ") || text.startsWith("uwu:")) &&
          this.client &&
          this.connected
        ) {
          const ircCh = channel.startsWith("#") ? channel : `#${channel}`;
          const ctx: CommandContext = {
            channel: channel.replace(/^#/, "").toLowerCase(),
            twitchIdIrcChannel: ircCh,
            username: userName,
            text,
            messageId: msg.id,
            reply: async (out: string) => {
              await new Promise((r) => setTimeout(r, 1000));
              if (!this.client || !this.connected) return;
              try {
                await this.client.say(ircCh, out, { replyTo: msg });
              } catch (err) {
                this.emit({
                  type: "ERROR",
                  message: `Reply failed in #${channel.replace(/^#/, "")}: ${(err as Error).message}`,
                });
              }
            },
            say: async (out: string) => {
              if (!this.client || !this.connected) return;
              try {
                await this.client.say(ircCh, out);
              } catch (err) {
                this.emit({
                  type: "ERROR",
                  message: `Say failed in #${channel.replace(/^#/, "")}: ${(err as Error).message}`,
                });
              }
            },
          };
          void functionHandler(ctx).catch((err) =>
            this.emit({
              type: "ERROR",
              message: `Command error: ${(err as Error).message}`,
            })
          );
        }
      });

      client.onAction((channel, userName, text, msg) => {
        saveLine(channel, userName, text, msg);
      });

      this.username = user;

      client.onConnect(() => {
        this.connected = true;
        this.emit({
          type: "CONNECTION_STATUS",
          connected: true,
          username: this.username,
        });
        this.broadcastState();
      });

      client.onDisconnect((manually) => {
        this.connected = false;
        this.emit({
          type: "CONNECTION_STATUS",
          connected: false,
          username: this.username,
        });
        this.broadcastState();
        if (!manually) {
          this.emit({
            type: "ERROR",
            message: "Disconnected from Twitch chat unexpectedly.",
          });
        }
      });

      attachChatClientBridge(client, (p) => this.emit(p));

      await client.connect();
      this.client = client;
    } catch (err) {
      this.emit({
        type: "ERROR",
        message: `Failed to connect: ${(err as Error).message}`,
      });
    }
  }

  async disconnect(clearChannelList: boolean): Promise<void> {
    if (clearChannelList) {
      this.channels.clear();
      this.store.setJoinedChannels([]);
    }
    if (this.client) {
      await this.client.quit();
      this.client = null;
      this.broadcastState();
      return;
    }
    this.connected = false;
    this.emit({
      type: "CONNECTION_STATUS",
      connected: false,
      username: this.username,
    });
    this.broadcastState();
  }

  private async disconnectInternal(): Promise<void> {
    if (!this.client) return;
    await this.client.quit();
    this.client = null;
  }

  async joinChannel(raw: string): Promise<void> {
    const channel = raw.replace(/^#/, "").toLowerCase().trim();
    if (!channel) return;
    this.channels.add(channel);
    this.store.setJoinedChannels([...this.channels]);
    if (this.client && this.connected) {
      try {
        await this.client.join(channel);
      } catch (err) {
        this.emit({
          type: "ERROR",
          message: `Failed to join #${channel}: ${(err as Error).message}`,
        });
      }
    }
    this.broadcastState();
  }

  partChannel(raw: string): void {
    const channel = raw.replace(/^#/, "").toLowerCase().trim();
    if (!channel) return;
    this.channels.delete(channel);
    this.store.setJoinedChannels([...this.channels]);
    if (this.client && this.connected) {
      try {
        this.client.part(channel);
      } catch (err) {
        this.emit({
          type: "ERROR",
          message: `Failed to part #${channel}: ${(err as Error).message}`,
        });
      }
    }
    this.broadcastState();
  }

  async sendMessage(channel: string, text: string): Promise<void> {
    if (!this.client || !this.connected) {
      this.emit({ type: "ERROR", message: "Not connected to chat." });
      return;
    }
    try {
      await this.client.say(channel, text);
    } catch (err) {
      this.emit({
        type: "ERROR",
        message: `Failed to send message: ${(err as Error).message}`,
      });
    }
  }
}
