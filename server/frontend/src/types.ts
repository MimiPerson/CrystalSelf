export interface ChatMessage {
  id: number;
  channel: string;
  username: string;
  text: string;
  timestamp: number;
  color?: string;
}

export interface StateResponse {
  connected: boolean;
  username?: string;
  channels: string[];
}

export interface ChannelsResponse {
  joined: string[];
  seenInHistory: string[];
}

export interface MessagesResponse {
  messages: ChatMessage[];
}
