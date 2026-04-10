import { useState } from "react";
import type { AppState } from "./App";
import { MessageList } from "./MessageList";

interface Props {
  state: AppState;
  onJoin: (channel: string) => void;
  onPart: (channel: string) => void;
  onSend: (channel: string, text: string) => void;
  onSetActiveChannel: (channel: string) => void;
}

export function ChatTab({ state, onJoin, onPart, onSend, onSetActiveChannel }: Props) {
  const [joinInput, setJoinInput] = useState("");
  const [msgInput, setMsgInput] = useState("");

  const handleJoin = () => {
    const ch = joinInput.replace(/^#/, "").trim();
    if (ch) {
      onJoin(ch);
      setJoinInput("");
    }
  };

  const handleSend = () => {
    if (!state.activeChannel || !msgInput.trim()) return;
    onSend(state.activeChannel, msgInput.trim());
    setMsgInput("");
  };

  return (
    <div className="chat-tab">
      <div className="channel-bar">
        <input
          type="text"
          placeholder="Join channel..."
          value={joinInput}
          onChange={(e) => setJoinInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleJoin()}
        />
        <button className="btn btn-secondary" onClick={handleJoin} disabled={!joinInput.trim()}>
          Join
        </button>
      </div>

      {state.channels.length > 0 && (
        <div className="channel-tabs">
          {state.channels.map((ch) => {
            const mentionN = state.mentionByChannel[ch.toLowerCase()] ?? 0;
            return (
            <span
              key={ch}
              className={`channel-chip ${state.activeChannel === ch ? "active" : ""} ${mentionN > 0 ? "has-mention" : ""}`}
              onClick={() => onSetActiveChannel(ch)}
            >
              #{ch}
              {mentionN > 0 && (
                <span className="chip-mention">+{mentionN}</span>
              )}
              <button
                className="remove-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onPart(ch);
                }}
                title={`Leave #${ch}`}
              >
                ×
              </button>
            </span>
            );
          })}
        </div>
      )}

      <MessageList
        messages={state.activeChannel ? (state.messages[state.activeChannel] ?? []) : []}
      />

      <div className="message-input-row">
        <input
          type="text"
          placeholder={
            state.activeChannel ? `Message #${state.activeChannel}` : "Join a channel first"
          }
          value={msgInput}
          disabled={!state.activeChannel}
          onChange={(e) => setMsgInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
        />
        <button
          className="btn btn-primary"
          disabled={!state.activeChannel || !msgInput.trim()}
          onClick={handleSend}
        >
          Send
        </button>
      </div>
    </div>
  );
}
