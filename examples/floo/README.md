# Deploying a generated MCP server on Floo

[Floo](https://getfloo.com/docs/guides/mcp) runs production web apps for agents, with hosting,
managed Postgres, auth, scheduled jobs, file storage, secrets/env, and logs managed through its
MCP server and API. A server generated with `--transport=streamable-http` is a plain Node.js
service (it listens on `PORT`, serves MCP at `/mcp`, and answers `/health`), so it can run on
Floo as-is, beside the Cloudflare Worker target for users who prefer a managed Node host over
Workers.

## 1. Generate the Streamable HTTP server

```bash
openapi-mcp-generator --input ./openapi.json --output ./my-mcp \
  --transport=streamable-http --inbound-auth bearer
cd my-mcp
npm install
npm run build
```

`--inbound-auth bearer` is recommended for any public deployment that holds upstream
credentials: clients must send `Authorization: Bearer <MCP_AUTH_TOKEN>`, and the server fails
closed when no token is configured (see "Securing HTTP servers" in the root README).

## 2. Connect your agent to Floo

Add the Floo MCP server to your agent's MCP config (see [`.mcp.json`](./.mcp.json) in this
folder), with your Floo API key in the `FLOO_KEY` environment variable, or use OAuth when your
client supports it:

```json
{
  "mcpServers": {
    "floo": {
      "type": "http",
      "url": "https://api.getfloo.com/mcp",
      "headers": { "Authorization": "Bearer ${FLOO_KEY}" }
    }
  }
}
```

## 3. Deploy

This walkthrough assumes a Floo-hosted repository. New Floo-hosted apps default to
`accounts`, so the Floo gateway requires a sign-in before a client can reach `/mcp`.
New GitHub-backed apps default to `public`. Check the
[access mode for the deployment environment](https://getfloo.com/docs/cli/deploy#who-can-open-the-app).

For clients that send only the MCP bearer token, keep `--inbound-auth bearer` enabled,
set `MCP_AUTH_TOKEN` as a Floo secret and set the following in `floo.app.toml` before deployment.
This makes the app publicly reachable, including `/health` and the playground. The generated
server's bearer check then controls access to `/mcp`. Set `MCP_PLAYGROUND=off` to disable
the playground.

```toml
[app]
access_mode = "public"
```

Ask your agent to deploy the generated project on Floo using Node.js 22.12 or later with:

- **Build command:** `npm install && npm run build`
- **Start command:** `node build/index.js --transport=streamable-http`
  (the generated `npm run start:http` script runs the same command)
- **Port:** the generated server reads `PORT` (default `3000`); let Floo assign it.
- **Health check:** `GET /health`

Set the runtime configuration as Floo env vars / secrets, never committed to the repo.
[`.env.example`](./.env.example) lists the variables a generated server reads:

- `API_BASE_URL` if the upstream API differs from the spec's server.
- The upstream credential variables for your spec's security schemes
  (`API_KEY_<SCHEME_NAME>`, `BEARER_TOKEN_<SCHEME_NAME>`, `OAUTH_CLIENT_ID_<SCHEME_NAME>` /
  `OAUTH_CLIENT_SECRET_<SCHEME_NAME>`, etc.), as secrets.
- `MCP_AUTH_TOKEN` as a secret when generated with `--inbound-auth bearer`.
- Optionally `MCP_PLAYGROUND=off` to stop serving the browser playground, and
  `MCP_ALLOWED_ORIGINS` for browser clients on non-loopback origins.

## 4. Connect a client

Point a Streamable HTTP MCP client at the deployed URL's `/mcp` path and send
`Authorization: Bearer <MCP_AUTH_TOKEN>`. Verify that a client without the token receives
HTTP 401 and that the authenticated client can list tools.
