import { json, kv, readConfig, verifyMcpAccessToken } from "../api/_lib";

export const runtime = "edge";
type Session = { remoteSessionId?: string; protocolVersion?: string; createdAt: number; lastPersistedAt?: number };
async function authorized(request: Request) {
  const accessToken = new URL(request.url).searchParams.get("access_token");
  return Boolean(accessToken && await verifyMcpAccessToken(accessToken));
}

async function relay(request: Request): Promise<Response> {
  if (!await authorized(request)) return json({ error: "Unauthorized MCP client: valid access_token required" }, 401);
  const config = await readConfig();
  if (!config) return json({ error: "No remote MCP endpoint configured" }, 503);
  const incomingSession = request.headers.get("mcp-session-id");
  let session: Session | null = incomingSession ? await kv().get(`session:${incomingSession}`).then(v => v ? JSON.parse(v) as Session : null) : null;
  const headers = new Headers({ accept: request.headers.get("accept") || "application/json, text/event-stream" });
  for (const name of ["content-type", "mcp-protocol-version", "last-event-id"]) {
    const value = request.headers.get(name); if (value) headers.set(name, value);
  }
  if (session?.remoteSessionId) headers.set("mcp-session-id", session.remoteSessionId);
  let body: string | undefined;
  if (request.method === "POST") {
    body = await request.text();
    try {
      const message = JSON.parse(body);
      if (message?.method === "initialize") session = { createdAt: Date.now() };
    } catch { return json({ error: "Invalid JSON-RPC body" }, 400); }
  }
  try {
    const upstream = await fetch(config.endpoint, { method: request.method, headers, body, signal: AbortSignal.timeout(55000) });
    const remoteId = upstream.headers.get("mcp-session-id");
    const protocol = upstream.headers.get("mcp-protocol-version");
    const responseHeaders = new Headers();
    for (const name of ["content-type", "cache-control", "last-event-id", "retry-after"]) {
      const value = upstream.headers.get(name); if (value) responseHeaders.set(name, value);
    }
    if (request.method === "POST" && session) {
      const nextRemoteSessionId = remoteId || session.remoteSessionId;
      const nextProtocolVersion = protocol || session.protocolVersion;
      const now = Date.now();
      const refreshDue = now - (session.lastPersistedAt ?? session.createdAt) >= 6 * 60 * 60 * 1000;
      const sessionChanged =
        !incomingSession ||
        nextRemoteSessionId !== session.remoteSessionId ||
        nextProtocolVersion !== session.protocolVersion ||
        refreshDue;

      if (nextRemoteSessionId && sessionChanged) {
        session.remoteSessionId = nextRemoteSessionId;
        session.protocolVersion = nextProtocolVersion;
        session.lastPersistedAt = now;
        const publicSessionId = incomingSession || crypto.randomUUID();
        await kv().put(`session:${publicSessionId}`, JSON.stringify(session), { expirationTtl: 86400 });
        responseHeaders.set("mcp-session-id", publicSessionId);
      }
    }
    if (upstream.status === 405 || upstream.status === 501) responseHeaders.set("allow", upstream.headers.get("allow") || "POST, GET, DELETE");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Remote MCP transport error" }, 502);
  }
}

export const GET = relay;
export const POST = relay;
export const DELETE = relay;