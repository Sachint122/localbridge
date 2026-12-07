# LocalBridge MCP Gateway

A Cloudflare-hosted MCP gateway that gives you one stable MCP URL while letting you change the remote MCP server from the LocalBridge dashboard.

**Production dashboard**

https://localbridge.sachintiwari-751858.workers.dev/

**Production MCP endpoint**

`https://localbridge.sachintiwari-751858.workers.dev/mcp?access_token=<YOUR_GENERATED_TOKEN>`

Replace `<YOUR_GENERATED_TOKEN>` with the token generated in the dashboard. Do not paste a real token into this README, a source file, a public repository, or a screenshot.

---

## What LocalBridge does

LocalBridge sits between an MCP client (for example, a client configured with a remote MCP server) and one remote MCP server.

- Configure one remote Streamable HTTP MCP endpoint in the dashboard.
- Discover the upstream server's tools with the dashboard's **Save & discover tools** action.
- Connect your MCP client to the stable LocalBridge URL above.
- Change the upstream endpoint in the dashboard without creating a new MCP connector in your client.
- Manage a separate MCP access token: generate, copy, regenerate, or revoke it.
- Store the upstream endpoint, token hash, connection snapshot, and MCP session mappings in Cloudflare KV.

> **Current scope:** this version supports one upstream MCP server at a time. Changing the endpoint replaces the active upstream; it does not add a second server alongside the first.

## Quick start — use the deployed gateway

### 1. Open the dashboard

Go to:

https://localbridge.sachintiwari-751858.workers.dev/

On first use, create your LocalBridge admin password. On later visits, sign in with that password.

The admin password is only for managing the dashboard. It is **not** the MCP client token.

### 2. Add the remote MCP server

In **Remote MCP endpoint**, paste the upstream server's complete public HTTPS Streamable HTTP URL.

If the upstream provider requires a separate access token, enter it in the optional **Access token** field. LocalBridge appends it to the upstream URL as an `access_token` query parameter.

Click **Save & discover tools**. The dashboard should report a successful connection and show the tools returned by the upstream server.

### 3. Generate your LocalBridge MCP token

Find the **MCP access token** section in the dashboard and click **Generate token**.

The token is:
- Generated using a cryptographically secure random value.
- Displayed only when it is generated or regenerated.
- Stored in Cloudflare KV as a SHA-256 hash, not as plaintext.
- Independent of the dashboard admin password.

Immediately use **Copy MCP URL** to copy the complete connection URL. Save the token somewhere secure. After refreshing or leaving the page, LocalBridge cannot reveal the original token again; regenerate it if it is lost.

### 4. Add LocalBridge to your MCP client once

Use this production URL format:

```text
https://localbridge.sachintiwari-751858.workers.dev/mcp?access_token=<YOUR_GENERATED_TOKEN>
```

Paste the complete URL copied from the dashboard into your MCP client's remote server configuration and save/connect.

After this initial setup, keep using the same LocalBridge connector. When you change the remote MCP endpoint in the dashboard, LocalBridge forwards requests to the newly configured upstream server. You should not need to create another connector just to switch upstream endpoints.

Some MCP clients cache the discovered tool list. After changing the upstream, use the client's refresh/reconnect action if the new tools do not appear immediately.

## Switching to another MCP server

1. Open the LocalBridge dashboard.
2. Sign in.
3. Replace the **Streamable HTTP endpoint URL** with the next upstream MCP URL.
4. Update the optional upstream access token if the new server needs one.
5. Click **Save & discover tools**.
6. Confirm the dashboard shows the new server's tools.
7. In your MCP client, refresh/reconnect only if its displayed tool list has not updated.

The LocalBridge MCP URL and generated LocalBridge token stay the same when only the upstream endpoint changes.

## MCP token controls

| Dashboard action | What it does |
| --- | --- |
| **Generate token** | Creates a token if none exists. |
| **Copy token** | Copies the currently displayed newly generated token. |
| **Copy MCP URL** | Copies the production MCP URL containing that token. |
| **Regenerate token** | Replaces the current token. The previous token stops authenticating. |
| **Revoke token** | Deletes the stored token hash. MCP clients using that token lose access. |

Only the SHA-256 hash is persisted in Cloudflare KV. The plaintext token is returned to the browser only at generation/regeneration time.

**Security warning:** the current MCP transport uses the `access_token` query parameter. Anyone who obtains the complete MCP URL can use the gateway. Treat it as a password. Do not share it or expose it in screenshots, public repositories, chat messages, browser history, analytics, or request logs. Regenerating the token invalidates the previous URL.

## Architecture

```text
MCP client
    |
    | One stable LocalBridge MCP URL + access token
    v
LocalBridge Cloudflare Worker
    |
    | Reads active upstream configuration
    v
One configured remote Streamable HTTP MCP server
```

- **Dashboard:** admin login, upstream configuration, tool discovery, MCP token controls.
- **Cloudflare Worker:** remote MCP HTTP gateway and API routes.
- **Cloudflare KV:** upstream configuration, admin password hash, MCP token hash, discovered-tool snapshot, and remote session mappings.
- **Session mapping:** client-facing MCP session IDs are mapped to upstream session IDs.

## Technical stack

- TypeScript
- React and vinext App Router
- Cloudflare Workers
- Cloudflare KV
- Streamable HTTP MCP transport

## Run locally

Requirements: Node.js and npm.

```bash
npm install
npm run dev
```

Local development bindings may be simulated. Production Cloudflare KV is not automatically used by the local development server unless remote bindings are configured.

## Deploy your own Worker

The checked-in `cloudflare.config.ts` contains this deployment's Worker name and KV namespace binding. When deploying a separate copy into another Cloudflare account, create a KV namespace and update the binding ID for that account.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Authenticate Wrangler/Cloudflare CLI:

   ```bash
   npx cf login
   ```

3. Configure the `ADMIN_KEY` Worker secret with a long random value (at least 32 characters). This is the Worker-side signing secret for admin sessions; it is different from the dashboard admin password and the MCP access token.

4. Deploy using the project's Cloudflare configuration:

   ```bash
   npx cf deploy --secrets-file .dev.vars
   ```

   Keep `.dev.vars` private and out of version control. Never paste its values into this README.

5. Open the deployed Worker URL, create the dashboard admin password, configure an upstream MCP endpoint, and generate an MCP access token as described above.

## Validation

Run a TypeScript check and production build:

```bash
npx tsc --noEmit
npm run build
```

A successful build verifies that the Worker bundle compiles. It does not prove that every third-party MCP server is compatible; verify the deployed gateway with the actual upstream and MCP client.

## Current limitations and operational notes

- One upstream MCP endpoint is supported at a time; multi-server routing is not implemented yet.
- The upstream must expose a public HTTPS Streamable HTTP MCP endpoint. A local stdio-only MCP process cannot be used directly as an upstream.
- Legacy SSE-only servers and provider-specific streaming behavior need compatibility testing.
- The dashboard's connection check performs MCP `initialize`, sends `notifications/initialized`, and requests `tools/list`. A successful check confirms tool discovery at that time; it is not continuous uptime monitoring.
- Connection snapshots and session mappings use Cloudflare KV. KV is eventually consistent, so it is not ideal for highly concurrent session coordination. Durable Objects or another strongly coordinated store may be appropriate for a later production-hardening phase.
- The optional upstream token is currently appended to the upstream endpoint URL and saved with that endpoint configuration in KV. Use a provider token intended for this purpose and avoid sharing dashboard access.
- A successful local build does not replace an end-to-end test using the target MCP server and client.

## Project goal

**Configure the MCP client once. Switch the active upstream MCP server from the LocalBridge dashboard. Keep one stable gateway URL.**
