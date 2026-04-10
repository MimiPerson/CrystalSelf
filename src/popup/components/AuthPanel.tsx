import { useEffect, useState } from "react";

interface Props {
  onConnect: (username: string, accessToken: string) => void;
}

export function AuthPanel({ onConnect }: Props) {
  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");

  useEffect(() => {
    browser.storage.local.get(["username", "accessToken"]).then((stored) => {
      if (stored.username) setUsername(stored.username as string);
      if (stored.accessToken) setToken(stored.accessToken as string);
    });
  }, []);

  const canSubmit = username.trim().length > 0 && token.trim().length > 0;

  return (
    <div className="auth-panel">
      <h2>Connect to Twitch Chat</h2>
      <div className="field">
        <label>Twitch Username</label>
        <input
          type="text"
          placeholder="your_username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="field">
        <label>OAuth Token</label>
        <input
          type="password"
          placeholder="oauth:xxxxxxxxxxxx"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <p style={{ fontSize: 11, color: "var(--text-muted)" }}>
        Generate a token at{" "}
        <a
          href="https://twitchapps.com/tmi/"
          target="_blank"
          rel="noreferrer"
          style={{ color: "var(--accent)" }}
        >
          twitchapps.com/tmi
        </a>
      </p>
      <button
        className="btn btn-primary"
        disabled={!canSubmit}
        onClick={() => onConnect(username.trim(), token.trim())}
      >
        Connect
      </button>
    </div>
  );
}
