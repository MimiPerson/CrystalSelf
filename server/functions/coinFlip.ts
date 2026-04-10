export default async function coinFlip(
  _channel: string,
  _text: string
): Promise<"🪙 Heads 🪙" | "🟡 Tails 🟡"> {
  return Math.random() < 0.5 ? "🪙 Heads 🪙" : "🟡 Tails 🟡";
}
