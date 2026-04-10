export interface CommandContext {
  /** Channel login, lowercased, without `#`. */
  channel: string;
  twitchIdIrcChannel: string;
  username: string;
  text: string;
  messageId: string;
  /** Reply in the Twitch thread to the message that triggered this handler. */
  reply: (text: string) => Promise<void>;
  /** Post a normal line in the channel (not a threaded reply). */
  say: (text: string) => Promise<void>;
}
