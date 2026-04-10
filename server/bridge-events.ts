import type { ChatClient } from "@twurple/chat";

export interface ChatEventPayload {
  type: "CHAT_EVENT";
  event: string;
  channel?: string;
  data: unknown[];
}

function serializeValue(v: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (depth > 12) return "[max depth]";
  if (v === null || v === undefined) return v;
  const t = typeof v;
  if (t === "string" || t === "number" || t === "boolean") return v;
  if (t === "bigint") return (v as bigint).toString();
  if (v instanceof Date) return v.getTime();
  if (t === "function") return undefined;
  if (typeof v === "symbol") return v.description ?? String(v);
  if (Array.isArray(v)) return v.map((x) => serializeValue(x, depth + 1, seen));
  if (t === "object") {
    const o = v as object;
    if (seen.has(o)) return "[circular]";
    seen.add(o);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o as Record<string, unknown>)) {
      try {
        const val = (o as Record<string, unknown>)[k];
        const s = serializeValue(val, depth + 1, seen);
        if (s !== undefined) out[k] = s;
      } catch {
        /* skip cyclic / accessor errors */
      }
    }
    return out;
  }
  return String(v);
}

export function serializeBridgeArgs(args: unknown[]): unknown[] {
  return args.map((a) => serializeValue(a, 0, new WeakSet<object>()));
}

function channelHint(args: unknown[]): string | undefined {
  const first = args[0];
  if (typeof first === "string" && first.startsWith("#")) {
    return first.replace(/^#/, "").toLowerCase();
  }
  return undefined;
}

/**
 * Forwards Twurple ChatClient events to WebSocket clients as `CHAT_EVENT`.
 * Does not replace `CHAT_MESSAGE` / connection status — register `onMessage` / `onAction` separately for persistence.
 */
export function attachChatClientBridge(
  client: ChatClient,
  emit: (msg: ChatEventPayload) => void
): void {
  const fire = (event: string, args: unknown[]) => {
    const ch = channelHint(args);
    emit({
      type: "CHAT_EVENT",
      event,
      ...(ch != null ? { channel: ch } : {}),
      data: serializeBridgeArgs(args),
    });
  };

  client.onAuthenticationSuccess(() => fire("onAuthenticationSuccess", []));
  client.onAuthenticationFailure((text, retryCount) =>
    fire("onAuthenticationFailure", [text, retryCount])
  );
  client.onTokenFetchFailure((error) => fire("onTokenFetchFailure", [error]));

  client.onTimeout((...a) => fire("onTimeout", a));
  client.onBan((...a) => fire("onBan", a));
  client.onBitsBadgeUpgrade((...a) => fire("onBitsBadgeUpgrade", a));
  client.onChatClear((...a) => fire("onChatClear", a));
  client.onEmoteOnly((...a) => fire("onEmoteOnly", a));
  client.onFollowersOnly((...a) => fire("onFollowersOnly", a));
  client.onJoin((...a) => fire("onJoin", a));
  client.onJoinFailure((...a) => fire("onJoinFailure", a));
  client.onPart((...a) => fire("onPart", a));
  client.onMessageRemove((...a) => fire("onMessageRemove", a));
  client.onUniqueChat((...a) => fire("onUniqueChat", a));
  client.onRaid((...a) => fire("onRaid", a));
  client.onRaidCancel((...a) => fire("onRaidCancel", a));
  client.onRitual((...a) => fire("onRitual", a));
  client.onSlow((...a) => fire("onSlow", a));
  client.onSubsOnly((...a) => fire("onSubsOnly", a));
  client.onSub((...a) => fire("onSub", a));
  client.onResub((...a) => fire("onResub", a));
  client.onSubGift((...a) => fire("onSubGift", a));
  client.onCommunitySub((...a) => fire("onCommunitySub", a));
  client.onSubExtend((...a) => fire("onSubExtend", a));
  client.onRewardGift((...a) => fire("onRewardGift", a));
  client.onPrimePaidUpgrade((...a) => fire("onPrimePaidUpgrade", a));
  client.onGiftPaidUpgrade((...a) => fire("onGiftPaidUpgrade", a));
  client.onPrimeCommunityGift((...a) => fire("onPrimeCommunityGift", a));
  client.onStandardPayForward((...a) => fire("onStandardPayForward", a));
  client.onCommunityPayForward((...a) => fire("onCommunityPayForward", a));
  client.onAnnouncement((...a) => fire("onAnnouncement", a));
  client.onWhisper((...a) => fire("onWhisper", a));
  client.onNoPermission((...a) => fire("onNoPermission", a));
  client.onMessageRatelimit((...a) => fire("onMessageRatelimit", a));
  client.onMessageFailed((...a) => fire("onMessageFailed", a));

  client.onMessage((...a) => fire("onMessage", a));
  client.onAction((...a) => fire("onAction", a));
}
