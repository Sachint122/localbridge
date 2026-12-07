import { adminConfigured, clearAdminSession, createAdminSession, json, setAdminPassword, verifyAdminPassword } from "../_lib";

export const runtime = "edge";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { action?: string; password?: string } | null;
  if (!body || typeof body.password !== "string") return json({ error: "Enter your password." }, 400);

  if (body.action === "setup") {
    if (await adminConfigured()) return json({ error: "Admin password is already set. Please sign in." }, 409);
    if (body.password.length < 10 || body.password.length > 128) return json({ error: "Use a password between 10 and 128 characters." }, 400);
    await setAdminPassword(body.password);
    return new Response(JSON.stringify({ ok: true, authenticated: true }), { headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": await createAdminSession() } });
  }

  if (body.action === "login") {
    if (!await adminConfigured()) return json({ error: "Create your admin password first." }, 409);
    if (!await verifyAdminPassword(body.password)) return json({ error: "Incorrect password." }, 401);
    return new Response(JSON.stringify({ ok: true, authenticated: true }), { headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": await createAdminSession() } });
  }

  if (body.action === "logout") {
    const cookie = await clearAdminSession(request);
    return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "cache-control": "no-store", "set-cookie": cookie } });
  }

  return json({ error: "Unknown authentication action." }, 400);
}