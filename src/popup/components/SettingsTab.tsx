interface Props {
  username: string;
  channels: string[];
  onDisconnect: () => void;
}

export function SettingsTab({ username, channels, onDisconnect }: Props) {
  return (
    <div className="settings-tab">
      <h3>Account</h3>
      <div className="info-row">
        <span>Username</span>
        <span>{username}</span>
      </div>
      <div className="info-row">
        <span>Status</span>
        <span style={{ color: "var(--success)" }}>Connected</span>
      </div>

      <h3>Channels</h3>
      {channels.length === 0 ? (
        <p style={{ color: "var(--text-muted)", fontSize: 12 }}>No channels joined</p>
      ) : (
        channels.map((ch) => (
          <div className="info-row" key={ch}>
            <span>#{ch}</span>
          </div>
        ))
      )}

      <div style={{ marginTop: "auto" }}>
        <button className="btn btn-secondary" onClick={onDisconnect} style={{ width: "100%" }}>
          Disconnect
        </button>
      </div>
    </div>
  );
}
