import { useEffect, useRef } from "react";
import type { ChatMessage } from "../../types/messages";

interface Props {
  messages: ChatMessage[];
}

export function MessageList({ messages }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (isNearBottom) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  return (
    <div className="messages" ref={containerRef}>
      {messages.length === 0 && (
        <span style={{ color: "var(--text-muted)", fontSize: 12, margin: "auto" }}>
          No messages yet
        </span>
      )}
      {messages.map((msg) => (
        <div className="message" key={msg.id}>
          <span
            className="username"
            style={{ color: msg.color ?? "var(--accent)" }}
          >
            {msg.username}:
          </span>
          <span className="text">{msg.text}</span>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
