import { adminAllowed, json, kv, readConfig, validateEndpoint } from "../_lib";

export const runtime = "edge";
export async function POST(request: Request) {
  if (!await adminAllowed(request)) return json({ error: "Your session expired. Please sign in again." }, 401);
  const body = await request.json().catch(() => null) as { endpoint?: unknown; accessToken?: unknown; disconnect?: boolean } | null;
  if (body?.disconnect) { await kv().delete("remote-mcp-config"); await kv().delete("connection-snapshot"); return json({ configured: false, connected: false, tools: [] }); }
  if (!body || !validateEndpoint(body.endpoint)) return json({ error: "Enter a valid public HTTPS Streamable HTTP MCP endpoint." }, 400);
  const endpoint = new URL(body.endpoint);
  if (typeof body.accessToken === "string" && body.accessToken.trim()) endpoint.searchParams.set("access_token", body.accessToken.trim());
  const config = { endpoint: endpoint.toString(), updatedAt: new Date().toISOString() };
  await kv().put("remote-mcp-config", JSON.stringify(config));
  await kv().delete("connection-snapshot");
  return json({ configured: true, connected: false, endpointHost: endpoint.host, tools: [] });
}
