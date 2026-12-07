"use client";

import { useEffect, useRef, useState } from "react";

type Tool = { name: string; description?: string; inputSchema?: unknown };
type Status = { adminConfigured?: boolean; authenticated?: boolean; configured: boolean; connected?: boolean; mcpTokenConfigured?: boolean; endpoint?: string; endpointHost?: string; tools?: Tool[]; error?: string };

export default function Home() {
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [mcpToken, setMcpToken] = useState("");
  const [tokenBusy, setTokenBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [status, setStatus] = useState<Status>({ configured: false });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Ready to configure your remote MCP server.");
  const statusRequestId = useRef(0);

  async function request<T = Status>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json() as T & { error?: string };
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  }

  async function refresh() {
    const requestId = ++statusRequestId.current;
    try {
      const data = await request("/api/status");
      // Ignore an older status request that started before a login/setup completed.
      if (requestId !== statusRequestId.current) return;
      setStatus(data);
      setMessage(data.connected ? `Connected · ${data.tools?.length ?? 0} tools discovered` : data.configured ? "Endpoint saved. Connect to discover tools." : "No MCP endpoint configured yet.");
    } catch (error) { if (requestId === statusRequestId.current) setMessage(error instanceof Error ? error.message : "Unable to load status"); }
  }

  useEffect(() => { void refresh(); }, []);

  async function authenticate(action: "setup" | "login") {
    setAuthBusy(true);
    try {
      const response = await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, password }) });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || "Authentication failed");
      // Enter the dashboard immediately after the server confirms the session cookie.
      // The request sequence guard prevents the pre-login status request overwriting this.
      statusRequestId.current += 1;
      setStatus(current => ({ ...current, authenticated: true, adminConfigured: true }));
      setPassword("");
      await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Authentication failed"); }
    finally { setAuthBusy(false); }
  }

  async function logout() {
    await fetch("/api/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "logout", password: "" }) });
    setStatus({ configured: false, authenticated: false, adminConfigured: true });
  }

  async function saveAndConnect() {
    setBusy(true); setMessage("Validating endpoint and discovering MCP tools…");
    try {
      const saved = await request("/api/config", { endpoint: url.trim(), accessToken: token.trim() || undefined });
      setStatus(current => ({ ...current, ...saved, authenticated: true, adminConfigured: true }));
      const connected = await request("/api/connect", {});
      setStatus(current => ({ ...current, ...connected, authenticated: true, adminConfigured: true }));
      setToken("");
      setMessage(`Connected successfully · ${connected.tools?.length ?? 0} tools discovered`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Connection failed"); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try { const data = await request("/api/config", { disconnect: true }); setStatus(current => ({ ...current, ...data, authenticated: true, adminConfigured: true })); setMessage("Remote MCP endpoint removed."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Disconnect failed"); }
    finally { setBusy(false); }
  }

  async function manageMcpToken(action: "generate" | "regenerate" | "revoke") {
    if (action === "regenerate" && !window.confirm("Regenerate the MCP token? The current token will stop working immediately.")) return;
    if (action === "revoke" && !window.confirm("Revoke the MCP token? MCP clients using it will lose access.")) return;
    setTokenBusy(true);
    try {
      const data = await request<{ configured: boolean; token?: string; message?: string }>("/api/token", { action });
      setStatus(current => ({ ...current, mcpTokenConfigured: data.configured, authenticated: true, adminConfigured: true }));
      setMcpToken(data.token || "");
      setMessage(data.message || "MCP token settings updated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to update MCP token"); }
    finally { setTokenBusy(false); }
  }

  async function copyMcpToken() {
    if (!mcpToken) return;
    try { await navigator.clipboard.writeText(mcpToken); setMessage("MCP token copied to clipboard."); }
    catch { setMessage("Clipboard access failed. Select and copy the token manually."); }
  }

  async function copyMcpUrl() {
    if (!mcpToken) return;
    const url = `${window.location.origin}/mcp?access_token=${encodeURIComponent(mcpToken)}`;
    try { await navigator.clipboard.writeText(url); setMessage("MCP connection URL copied to clipboard."); }
    catch { setMessage("Clipboard access failed. Copy the MCP URL manually."); }
  }

  if (!status.authenticated) return <main className="auth-shell"><section className="auth-card"><div className="brand-mark">L</div><span className="eyebrow">LOCALBRIDGE / SECURE ACCESS</span><h1>{status.adminConfigured ? "Welcome back" : "Create admin password"}</h1><p>{status.adminConfigured ? "Sign in to manage your MCP gateway." : "Set a password once. You will stay signed in on this browser for 7 days."}</p><form onSubmit={e => { e.preventDefault(); void authenticate(status.adminConfigured ? "login" : "setup"); }}><label>Admin password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder={status.adminConfigured ? "Enter your password" : "At least 10 characters"} autoComplete={status.adminConfigured ? "current-password" : "new-password"} minLength={status.adminConfigured ? undefined : 10} required /><button className="primary" type="submit" disabled={authBusy || password.length < (status.adminConfigured ? 1 : 10)}>{authBusy ? "Please wait…" : status.adminConfigured ? "Sign in →" : "Create password →"}</button></form><small>{message}</small></section></main>;

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">L</div><div><strong>LocalBridge</strong><span>MCP Gateway</span></div></div>
      <div className="side-label">WORKSPACE</div><div className="nav-item active"><span>◈</span> Overview</div><div className="nav-item"><span>⌘</span> Remote MCP</div>
      <div className="sidebar-bottom"><span className="pulse"/> Cloudflare edge runtime<br/><small>No VPS · No always-on server</small></div>
    </aside>
    <section className="content">
      <header className="topbar"><div><span className="eyebrow">CONTROL PANEL / OVERVIEW</span><h1>MCP Gateway</h1></div><div className="runtime"><span className="pulse"/> CLOUDFLARE WORKERS</div></header>
      <div className="intro"><div><h2>One gateway. Multiple MCP connections.</h2><p>Configure a remote MCP endpoint and manage its discovered tools from one dashboard.</p></div><div className="status-pill"><i className={status.connected ? "online" : "offline"}/>{status.connected ? "Connected" : status.configured ? "Configured" : "Not configured"}</div></div>
      <div className="grid">
        <section className="panel connection-panel"><div className="panel-head"><div><span className="eyebrow">CONNECTION SETTINGS</span><h3>Remote MCP endpoint</h3></div><span className="step">01</span></div>
          <label>Streamable HTTP endpoint URL</label><input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://your-server.example.com/mcp" type="url" />
          <p className="hint">Paste the complete MCP endpoint URL. Include query parameters if your provider requires them.</p>
          <label>Access token <span className="optional">OPTIONAL</span></label><input value={token} onChange={e => setToken(e.target.value)} placeholder="Paste token only if separate from URL" type="password" autoComplete="off" />
          <div className="actions"><button className="primary" onClick={saveAndConnect} disabled={busy || !url.trim()}>{busy ? "Working…" : "Save & discover tools  →"}</button><button className="secondary" onClick={refresh} disabled={busy}>Refresh</button></div>
          <div className="notice"><span>ⓘ</span><p>Your admin password is stored as a secure hash. The sign-in session is protected with an HttpOnly cookie.</p></div>
        </section>
        <section className="panel summary-panel"><div className="panel-head"><div><span className="eyebrow">LIVE OVERVIEW</span><h3>Connection health</h3></div><span className="step">02</span></div>
          <div className="metric"><span>DISCOVERED TOOLS</span><strong>{status.tools?.length ?? "—"}</strong><small>From remote tools/list</small></div>
          <div className="metric"><span>GATEWAY STATUS</span><strong className="metric-status">{status.connected ? "Online" : "Idle"}</strong><small>{status.connected ? "Remote MCP responded" : "Waiting for connection"}</small></div>
          <div className="endpoint"><span>ACTIVE ENDPOINT</span><code>{status.endpointHost || "No endpoint configured"}</code></div>
          <button className="danger" onClick={disconnect} disabled={busy || !status.configured}>Remove connection</button>
        </section>
      </div>
      <section className="panel token-panel">
        <div className="panel-head"><div><span className="eyebrow">SECURITY / MCP CLIENT ACCESS</span><h3>MCP access token</h3></div><span className="count">{status.mcpTokenConfigured ? "TOKEN ACTIVE" : "NO TOKEN"}</span></div>
        <p className="token-description">This token is separate from your admin password. Only its SHA-256 hash is stored in Cloudflare KV. The plaintext token is shown only when generated or regenerated.</p>
        {mcpToken ? <div className="token-result"><label>New MCP token · copy it now</label><input value={mcpToken} readOnly spellCheck={false} aria-label="Generated MCP access token"/><div className="actions"><button className="primary" onClick={copyMcpToken}>Copy token</button><button className="secondary" onClick={copyMcpUrl}>Copy MCP URL</button></div><p className="hint">After leaving or refreshing this page, the token cannot be displayed again. Generate a replacement if you lose it.</p></div> : <div className="token-state"><span className={status.mcpTokenConfigured ? "token-dot active" : "token-dot"}/><span>{status.mcpTokenConfigured ? "A token is stored in Cloudflare KV. Its value cannot be recovered from the hash." : "No MCP access token has been generated."}</span></div>}
        <div className="actions token-actions">
          {!status.mcpTokenConfigured ? <button className="primary" onClick={() => manageMcpToken("generate")} disabled={tokenBusy}>{tokenBusy ? "Working…" : "Generate token"}</button> : <><button className="secondary" onClick={() => manageMcpToken("regenerate")} disabled={tokenBusy}>{tokenBusy ? "Working…" : "Regenerate token"}</button><button className="danger" onClick={() => manageMcpToken("revoke")} disabled={tokenBusy}>Revoke token</button></>}
        </div>
        <p className="token-warning">Treat the MCP URL like a password: anyone who obtains it can use your gateway. Avoid sharing it in screenshots, public repositories, or logs.</p>
      </section>
      <section className="panel tools-panel"><div className="panel-head"><div><span className="eyebrow">REMOTE CAPABILITIES</span><h3>Discovered tools</h3></div><span className="count">{status.tools?.length ?? 0} TOOLS</span></div>
        {status.tools?.length ? <div className="tool-list">{status.tools.map(tool => <article className="tool" key={tool.name}><div className="tool-icon">⌘</div><div><strong>{tool.name}</strong><p>{tool.description || "No description provided by the MCP server."}</p></div><span className="available">AVAILABLE</span></article>)}</div> : <div className="empty"><div className="empty-icon">⌘</div><strong>No tools discovered yet</strong><p>Enter a compatible Streamable HTTP MCP URL and connect to load its tools.</p></div>}
      </section>
      <footer><span>LOCALBRIDGE MCP GATEWAY · <button className="text-button" onClick={logout}>Sign out</button></span><span>{message}</span></footer>
    </section>
  </main>;
}