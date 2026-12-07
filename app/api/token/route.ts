import { adminAllowed, createMcpAccessToken, json, kv } from "../_lib";

export const runtime = "edge";

export async function POST(request: Request) {
  if (!await adminAllowed(request)) return json({ error: "Your session expired. Please sign in again." }, 401);

  const body = await request.json().catch(() => null) as { action?: string } | null;
  if (!body || !["generate", "regenerate", "revoke"].includes(body.action || "")) {
    return json({ error: "Choose generate, regenerate, or revoke." }, 400);
  }

  const store = kv();
  const existing = await store.get("mcp-access-token-hash");

  if (body.action === "generate") {
    if (existing) return json({ error: "An MCP token already exists. Regenerate it to replace the current token." }, 409);
    const token = await createMcpAccessToken();
    return json({ configured: true, token, message: "Token generated. Copy it now; it cannot be retrieved again." });
  }

  if (body.action === "regenerate") {
    const token = await createMcpAccessToken();
    return json({ configured: true, token, message: "Token replaced. The previous token is now invalid." });
  }

  await store.delete("mcp-access-token-hash");
  return json({ configured: false, message: "MCP token revoked." });
}