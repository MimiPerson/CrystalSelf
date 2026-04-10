export type MessageType =
  | "CONNECT"
  | "DISCONNECT"
  | "SEND_MESSAGE"
  | "JOIN_CHANNEL"
  | "PART_CHANNEL"
  | "GET_STATE"
  | "STATE_UPDATE"
  | "CHAT_MESSAGE"
  | "CONNECTION_STATUS"
  | "ERROR"
  | "CHAT_EVENT"
  | "CLEAR_MENTION_BADGE";

export interface BaseMessage {
  type: MessageType;
}

export interface ConnectMessage extends BaseMessage {
  type: "CONNECT";
  username: string;
  accessToken: string;
}

export interface DisconnectMessage extends BaseMessage {
  type: "DISCONNECT";
}

export interface SendChatMessage extends BaseMessage {
  type: "SEND_MESSAGE";
  channel: string;
  text: string;
}

export interface JoinChannelMessage extends BaseMessage {
  type: "JOIN_CHANNEL";
  channel: string;
}

export interface PartChannelMessage extends BaseMessage {
  type: "PART_CHANNEL";
  channel: string;
}

export interface GetStateMessage extends BaseMessage {
  type: "GET_STATE";
}

export interface ClearMentionBadgeMessage extends BaseMessage {
  type: "CLEAR_MENTION_BADGE";
}

export interface StateUpdateMessage extends BaseMessage {
  type: "STATE_UPDATE";
  connected: boolean;
  username: string | null;
  channels: string[];
}

export interface ChatMessage extends BaseMessage {
  type: "CHAT_MESSAGE";
  channel: string;
  username: string;
  text: string;
  color: string | null;
  timestamp: number;
  id: string;
}

export interface ConnectionStatusMessage extends BaseMessage {
  type: "CONNECTION_STATUS";
  connected: boolean;
  username: string | null;
}

export interface ErrorMessage extends BaseMessage {
  type: "ERROR";
  message: string;
}

/** Forwarded from the local bridge (`CHAT_EVENT`); optional UI use. */
export interface ChatEventMessage extends BaseMessage {
  type: "CHAT_EVENT";
  event: string;
  channel?: string;
  data: unknown[];
}

export type ExtensionMessage =
  | ConnectMessage
  | DisconnectMessage
  | SendChatMessage
  | JoinChannelMessage
  | PartChannelMessage
  | GetStateMessage
  | ClearMentionBadgeMessage
  | StateUpdateMessage
  | ChatMessage
  | ConnectionStatusMessage
  | ErrorMessage
  | ChatEventMessage;
