import { adminAllowed, json, readConfig, saveConnectionSnapshot } from "../_lib";

export const runtime = "edge";

async function readRpc(response: Response, expectedId: number): Promise<any> {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const value = await response.json();
    return value;
  }
  if (!contentType.includes("text/event-stream") || !response.body) {
    const preview = (await response.text()).slice(0, 240);
    throw new Error(`Unsupported MCP response (${contentType || "unknown content type"})${preview ? `: ${preview}` : ""}`);
  }

  // Streamable HTTP servers may return the JSON-RPC reply as an SSE data event.
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const message = JSON.parse(data);
          if (message?.id === expectedId) return message;
        } catch { /* Ignore non-JSON SSE comments or event data. */ }
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  throw new Error(`MCP SSE stream ended without JSON-RPC response id ${expectedId}.`);
}

export async function POST(request: Request) {
  if (!await adminAllowed(request)) return json({ error: "Your session expired. Please sign in again." }, 401);
  const config = await readConfig();
  if (!config) return json({ error: "No endpoint configured." }, 400);

  try {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    const initialize = await fetch(config.endpoint, {
      method: "POST", headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "localbridge-gateway", version: "0.1.0" } } }),
      signal: AbortSignal.timeout(20000),
    });
    if (!initialize.ok) return json({ error: `Remote MCP initialize failed: HTTP ${initialize.status}` }, 502);
    const sessionId = initialize.headers.get("mcp-session-id");
    const protocol = initialize.headers.get("mcp-protocol-version") || "2025-06-18";
    const initializedResult = await readRpc(initialize, 1);
    if (initializedResult?.error) return json({ error: initializedResult.error.message || "MCP initialize error" }, 502);
    if (!initializedResult?.result) return json({ error: "Remote MCP initialize response did not contain a result." }, 502);

    const commonHeaders = { ...headers, ...(sessionId ? { "mcp-session-id": sessionId } : {}), "mcp-protocol-version": protocol };
    const initialized = await fetch(config.endpoint, {
      method: "POST", headers: commonHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
      signal: AbortSignal.timeout(12000),
    });
    if (!initialized.ok && initialized.status !== 202) return json({ error: `MCP initialized notification failed: HTTP ${initialized.status}` }, 502);

    const toolsResponse = await fetch(config.endpoint, {
      method: "POST", headers: commonHeaders,
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      signal: AbortSignal.timeout(20000),
    });
    if (!toolsResponse.ok) return json({ error: `tools/list failed: HTTP ${toolsResponse.status}` }, 502);
    const toolsResult = await readRpc(toolsResponse, 2);
    if (toolsResult?.error) return json({ error: toolsResult.error.message || "tools/list failed" }, 502);
    const tools = toolsResult?.result?.tools;
    if (!Array.isArray(tools)) return json({ error: "Remote server did not return tools/list." }, 502);
    await saveConnectionSnapshot(tools);
    let endpointHost = "";
    try { endpointHost = new URL(config.endpoint).host; } catch { /* ignore malformed stored endpoint */ }
    return json({ configured: true, connected: true, endpointHost, tools: tools.map((tool: any) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Remote MCP connection failed" }, 502);
  }
}