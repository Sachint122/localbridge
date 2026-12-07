import { adminAllowed, adminConfigured, json, kv, readConfig, readConnectionSnapshot } from "../_lib";

export const runtime = "edge";
export async function GET(request: Request) {
  const authenticated = await adminAllowed(request);
  if (!authenticated) {
    return json({ adminConfigured: await adminConfigured(), authenticated: false, configured: false, connected: false, mcpTokenConfigured: false, tools: [] });
  }
  const config = await readConfig();
  const snapshot = await readConnectionSnapshot();
  let endpointHost: string | undefined;
  try { endpointHost = config ? new URL(config.endpoint).host : undefined; } catch { /* ignore malformed stored value */ }
  const mcpTokenConfigured = Boolean(await kv().get("mcp-access-token-hash"));
  return json({ adminConfigured: true, authenticated, configured: Boolean(config), connected: Boolean(config && snapshot.connected), mcpTokenConfigured, endpointHost, tools: config ? snapshot.tools : [], checkedAt: snapshot.checkedAt, note: "Connection status reflects the last successful tools/list check." });
}