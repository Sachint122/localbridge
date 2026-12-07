import { env } from "cloudflare:workers";

export type GatewayConfig = { endpoint: string; accessToken?: string; updatedAt: string };
type Kv = { get(key: string, type?: "text"): Promise<string | null>; put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>; delete(key: string): Promise<void> };

export function kv(): Kv { return (env as unknown as { MCP_CONFIG: Kv }).MCP_CONFIG; }
const COOKIE_NAME = "localbridge_admin";
function adminSigningSecret() {
  const secret = (env as unknown as { ADMIN_KEY?: string }).ADMIN_KEY;
  if (!secret || secret.length < 32) throw new Error("ADMIN_KEY Worker secret is missing or too short.");
  return secret;
}
function bytesToHex(bytes: Uint8Array) { return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join(""); }
function randomToken() { const bytes = crypto.getRandomValues(new Uint8Array(32)); return bytesToHex(bytes); }
async function sha256(value: string) {
  return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
export async function createMcpAccessToken() {
  const token = randomToken();
  await kv().put("mcp-access-token-hash", await sha256(token));
  return token;
}
export async function verifyMcpAccessToken(token: string) {
  if (!token || token.length > 256) return false;
  const expected = await kv().get("mcp-access-token-hash");
  if (!expected) return false;
  const actual = await sha256(token);
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < Math.max(actual.length, expected.length); i++) difference |= (actual.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return difference === 0;
}
async function passwordHash(password: string, salt: string) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  // Cloudflare Workers WebCrypto currently caps PBKDF2 at 100,000 iterations.
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 100000, hash: "SHA-256" }, material, 256);
  return bytesToHex(new Uint8Array(bits));
}
export async function adminConfigured() { return Boolean(await kv().get("admin-password")); }
export async function setAdminPassword(password: string) {
  const salt = randomToken();
  await kv().put("admin-password", JSON.stringify({ salt, hash: await passwordHash(password, salt) }));
}
export async function verifyAdminPassword(password: string) {
  const raw = await kv().get("admin-password");
  if (!raw) return false;
  try { const saved = JSON.parse(raw) as { salt: string; hash: string }; return await passwordHash(password, saved.salt) === saved.hash; } catch { return false; }
}
export async function createAdminSession() {
  const issuedAt = Math.floor(Date.now() / 1000).toString();
  const nonce = randomToken();
  const payload = `${issuedAt}.${nonce}`;
  // Sign sessions with a Worker secret, not KV data. KV is eventually consistent
  // across Cloudflare locations and must not be on the session-validation path.
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(adminSigningSecret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = bytesToHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))));
  return `${COOKIE_NAME}=${payload}.${signature}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`;
}
export async function adminAllowed(request: Request): Promise<boolean> {
  const cookie = request.headers.get("cookie") || "";
  const token = cookie.split(";").map(part => part.trim()).find(part => part.startsWith(`${COOKIE_NAME}=`))?.slice(COOKIE_NAME.length + 1);
  if (!token) return false;
  const [issuedAt, nonce, signature] = token.split(".");
  if (!issuedAt || !nonce || !signature || !/^\d+$/.test(issuedAt)) return false;
  const age = Math.floor(Date.now() / 1000) - Number(issuedAt);
  if (age < 0 || age > 604800) return false;
  try {
    const payload = `${issuedAt}.${nonce}`;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(adminSigningSecret()), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const signatureBytes = new Uint8Array((signature.match(/.{2}/g) || []).map(byte => Number.parseInt(byte, 16)));
    return signatureBytes.length === 32 && await crypto.subtle.verify("HMAC", key, signatureBytes, new TextEncoder().encode(payload));
  } catch { return false; }
}
export async function clearAdminSession(request: Request) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}
export async function saveConnectionSnapshot(tools: unknown[]) {
  await kv().put("connection-snapshot", JSON.stringify({ connected: true, tools, checkedAt: new Date().toISOString() }));
}
export async function readConnectionSnapshot(): Promise<{ connected: boolean; tools: unknown[]; checkedAt?: string }> {
  const raw = await kv().get("connection-snapshot");
  if (!raw) return { connected: false, tools: [] };
  try { return JSON.parse(raw) as { connected: boolean; tools: unknown[]; checkedAt?: string }; }
  catch { return { connected: false, tools: [] }; }
}
export async function readConfig(): Promise<GatewayConfig | null> {
  const raw = await kv().get("remote-mcp-config");
  if (!raw) return null;
  try { return JSON.parse(raw) as GatewayConfig; } catch { return null; }
}
export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}
export function validateEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try { const url = new URL(value); return url.protocol === "https:" && !["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(url.hostname); } catch { return false; }
}