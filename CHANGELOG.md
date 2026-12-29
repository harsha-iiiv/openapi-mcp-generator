# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.1.0] - 2026-12-28

### Added

- **`--toolguard`** (opt-in). The generated project also gets a `toolguard.yaml` and a
  `start:guarded` script that run the server behind [mcp-toolguard](https://github.com/harsha-iiiv/mcp-toolguard),
  a local MCP security proxy. The policy is built from the generated tools: only those tools are
  allowed, calls that can change data (every tool that is not read-only) need human approval, and
  destructive tools are listed for an optional deny. Works for `stdio`, `web` and `streamable-http`;
  ignored with a warning for `cloudflare-worker`. Guarded HTTP projects install Toolguard and pass credentials in memory.

- **Universal playground.** The hosted playground at https://mcp.pidata.tech/playground/ connects
  to any remote MCP server from the browser with nothing to install: custom headers, a bearer
  token, or OAuth sign-in (client ID metadata document, then dynamic client registration, then a
  manual client ID, always with PKCE). It covers tools, resources and resource templates, prompts,
  completion, logging, progress and cancellation, and answers server requests for elicitation,
  sampling and roots (#93).
- **Optional relay** (`relay/`, not published to npm): a small open-source Cloudflare Worker that
  forwards the playground's requests to servers that block browser requests. It accepts only
  `https://` targets on the default port, refuses private and internal addresses, stores nothing
  and logs only the method, target host, status and duration, never headers, tokens or bodies.
  See `relay/README.md` (#93).

### Changed

- Generated SSE and Streamable HTTP projects require Node.js 22.12 or later for `@hono/node-server`.
- Generated Node and Worker servers share a configurable 30-second deadline across OAuth and API
  calls, propagate cancellation and limit responses to 10 MiB by default (1 MiB maximum for tokens).
  Node logs correlated outcomes and both runtimes omit upstream HTTP error bodies from tool errors.
- URL-encoded forms accept validated object arguments and pre-encoded strings. Query parameters
  and form fields honor `allowReserved` while protecting field boundaries.
- Generated `web` and `streamable-http` servers ship the updated playground with the same file
  list and Content Security Policy. The hosted-only OAuth and relay controls are hidden there,
  and the embedded playground grows from about 85 KB to about 183 KB uncompressed (#93).

### Fixed

- The playground clears session-specific controls on disconnect, prompts before sharing links
  that may contain credentials and preserves nullable inputs and empty-string choices.
- Generated servers escape spec-derived strings in TypeScript and reject path values that would
  resolve to a different endpoint through dot-segment normalization.
- Path and header parameters serialize arrays and objects by style and explode settings. Inputs
  sharing a name across locations or with a request body get distinct MCP arguments.
- Generated tools ignore reserved header parameters and OpenAPI 3.0 bodies on methods with
  undefined body semantics. Composed schemas retain their constraints when `nullable` appears
  without a local type.
- JSON content parameters, schema-less JSON bodies, vendor JSON responses and legacy `text/json`
  now use consistent encoding and response handling across both runtimes.

## [5.0.1] - 2026-10-24

### Fixed

- **Cloudflare Worker OAuth2.** Generated Workers read a token you already have from
  `<SCHEME>_TOKEN`, which wins when set, and request a client-credentials token only for
  schemes that declare a `clientCredentials` flow. Implicit, authorization code and
  password-only schemes no longer attempt that grant; set `<SCHEME>_TOKEN` for them. The
  missing-credentials error, `.dev.vars.example` and the generated README name the secrets
  each flow uses.
- **Placeholder credentials are no longer sent upstream.** Every credential line in the generated
  `.env.example` and the Worker's `.dev.vars.example` (including `MCP_AUTH_TOKEN`) is commented
  out, so copying the file unchanged leaves secured tools failing closed instead of sending
  values such as `your_api_key_here`. Uncomment and set the variables you use.
- **OAuth2 password flow.** Schemes with only a password flow request tokens with the resource
  owner password grant (`grant_type=password`) from `OAUTH_USERNAME_<SCHEME>` and
  `OAUTH_PASSWORD_<SCHEME>`, instead of sending `grant_type=client_credentials`.
  `OAUTH_CLIENT_ID_<SCHEME>` and `OAUTH_CLIENT_SECRET_<SCHEME>` authenticate the client when the
  token endpoint needs them (the client ID alone for a public client), and `OAUTH_TOKEN_<SCHEME>`
  still wins. Schemes with a client credentials flow are unchanged.
- **`baseUrl` is declared on `McpToolDefinition`**, so TypeScript callers of
  `getToolsFromOpenApi` no longer need a cast to read it.
- **Exclusive bound messages.** A value equal to an `exclusiveMinimum` or `exclusiveMaximum` is
  reported as `must be greater than N` or `must be less than N` instead of, for example,
  `1 is less than 1`.
- **Query parameters follow their OpenAPI `style` and `explode`.** Array values were always
  sent comma-joined (`tag=red%2Cblue`). They now repeat the key by default
  (`tag=red&tag=blue`), as OpenAPI specifies for query parameters (style `form`, `explode`
  true), and are joined by commas, spaces or pipes for `form`, `spaceDelimited` and
  `pipeDelimited` with `explode: false`. `deepObject` objects are sent as `name[key]=value`.
  This changes requests for specs that omit `explode` on an array parameter whose API expects
  comma-separated values: declare `explode: false` on that parameter, which is OpenAPI's way to
  request `ids=1,2`, and regenerate.
- **Cookie parameters are sent.** Parameters with `in: cookie` were listed in the tool input
  but never sent. They now go in the `Cookie` header as percent-encoded `name=value` pairs,
  alongside an API key cookie credential when the operation uses one.
- The generated `.env.example` leaves `API_BASE_URL` commented out, so it no longer overrides
  the spec's server URL with a placeholder (#91).
- Generated OAuth2 docs list the variables each flow uses: `OAUTH_TOKEN_<SCHEME>` for every
  scheme and the client ID and secret only for client credentials flows (#91).
- The playground matches each tool response to the request it answers, so reconnects and server
  requests that reuse ids no longer show stale results (#91).
- OAuth2 token requests no longer log the token URL (#91).

## [5.0.0] - 2026-10-24

### Breaking: MCP 2026-07-28 via MCP TypeScript SDK v2 (#79)

- Generated servers depend on `@modelcontextprotocol/server` (SDK v2) instead of
  `@modelcontextprotocol/sdk`, and serve both protocol eras: MCP 2026-07-28 clients
  (`server/discover`, per-request metadata, no sessions) and 2025-era clients (`initialize`).
  Regenerate and run `npm install`; customized code that imported from
  `@modelcontextprotocol/sdk` must update its imports.
  - stdio: `serveStdio` selects the era from each connection's opening message.
  - streamable-http and cloudflare-worker: `createMcpHandler` serves every request
    statelessly. 2025-era clients are served without sessions (GET and DELETE answer `405`),
    so servers scale behind any load balancer. `MCP_SESSION_IDLE_TIMEOUT` no longer applies.
  - web (SSE) stays on the 2025-era protocol, because the specification deprecates HTTP+SSE.
- The Worker registers tools on the low-level server and returns the original JSON Schema from
  `tools/list`.
- Verified with the official v2 client pinned to 2026-07-28 on stdio, Streamable HTTP and the
  Worker, and with the v1 client for the 2025 era.

### Breaking: safer, standards-correct generated servers

- **Node.js 22 or later.** Node 20 reached end of life on 30 April 2026. Generated projects
  declare `engines: >=22` and use `@types/node` 22; the generator itself needs Node 22.19+
  (`@apidevtools/swagger-parser` 13 and `commander` 15 require it).
- **Arguments are validated against the JSON Schema, without `eval`.** Generated Node servers
  used to convert each input schema to zod source at runtime and `eval()` it; Workers shipped
  build-time zod shapes. Both now validate with
  [`@cfworker/json-schema`](https://www.npmjs.com/package/@cfworker/json-schema) (JSON Schema
  2020-12, no code generation, Workers-safe), one cached validator per tool. Invalid arguments
  are still a tool error (`isError: true`) and list every problem as `<location>: <message>`,
  for example `Invalid arguments for tool 'getPet': /petId: Instance type "string" is invalid.
Expected "integer".` Arguments are no longer rewritten: schema `default` values are **not
  injected** and unknown properties are no longer stripped from request bodies. `oneOf` and
  other compositions are validated exactly instead of through a lossy zod conversion (#16).
- **Input schemas keep their meaning.** `type: integer` is no longer widened to `number`;
  `example` becomes `examples: [example]` instead of being deleted; properties marked
  `readOnly: true` are left out of request input schemas (and their `required` lists), so a
  required server-assigned `id` no longer blocks calls. `format`, `pattern`, enums and
  composition keywords are kept as written.
- **Unknown tools are a protocol error.** Calling a tool name the server does not have now
  answers JSON-RPC `-32602` (`Unknown tool: <name>`), as the MCP 2026-07-28 tools specification
  requires, instead of an `isError` result. Invalid arguments and upstream API failures remain
  tool errors.
- **Missing upstream credentials fail closed (#82).** When an operation declares security, no
  alternative can be satisfied (forwarded `--header-passthrough` headers count) and none of the
  alternatives is the empty `{}`, the tool no longer sends the request unauthenticated. It
  returns a tool error naming what to set, for example `Missing credentials for 'getPet': set
API_KEY_PETSTORE_AUTH.` An empty `{}` alternative keeps anonymous access. Set
  `MCP_ALLOW_MISSING_CREDENTIALS=true` (Node `.env`, or a Worker var) to restore the old
  warn-and-send behavior.
- **Swagger 2.0 input is refused** with a conversion hint
  (`npx swagger2openapi swagger.json -o openapi.json`), in the CLI and the programmatic API.
  It used to generate tools that silently dropped request bodies and security.
- **Leaner generated projects.** `.env` is loaded with Node's built-in `process.loadEnvFile()`
  (same location, the working directory; existing variables still win) instead of `dotenv`,
  whose v17 logs to stdout and corrupts stdio servers. SSE session ids use
  `crypto.randomUUID()` instead of `uuid`. `zod`, `json-schema-to-zod`, `dotenv`, `uuid` and
  `@types/uuid` are gone; `@cfworker/json-schema` is added. `.eslintrc.json` and
  `jest.config.js` are no longer generated (neither tool was installed). `tsconfig.json` sets
  `"types": ["node"]` and `"rootDir": "./src"` for TypeScript 6. Ranges move to `typescript`
  ^6.0.3, `hono` ^4.13.13, `@hono/node-server` ^2.1.5 and `axios` ^1.20.0.
- **Honest generator dependencies.** The `@modelcontextprotocol/sdk`, `zod` and
  `json-schema-to-zod` peer dependencies are removed (none is needed to run the generator),
  as are the unused ESLint configuration and dev dependencies.

### Added

- **Tool annotations and titles.** Every tool carries MCP annotations derived from its HTTP
  method: `GET`/`HEAD`/`OPTIONS` are read-only; `POST` is neither destructive nor idempotent;
  `PUT` and `DELETE` are destructive and idempotent; `PATCH` is destructive and not idempotent;
  all are open-world. An operation's `x-mcp-annotations` object overrides individual hints. The
  title comes from `x-mcp-title`, else the operation summary. Both are in `tools/list` and in
  `McpToolDefinition` (`title`, `annotations`, exported `McpToolAnnotations`).
- **Structured output.** A JSON response that parses to an object is also returned as
  `structuredContent`; the text content is unchanged.
- **`--output-schema`** declares each tool's `outputSchema` from its lowest 2xx
  `application/json` response schema when that schema is an object (`writeOnly` properties
  removed), and validates every response against it: a non-conforming or non-object response
  becomes a tool error that names the mismatch and still shows the raw response, so the
  declared schema is never violated. Opt-in, because many specs drift from real responses.
- **Per-operation and per-path servers (#73).** An operation's `servers[0]` wins over its path
  item's, which wins over the root server. An absolute operation or path server is used even
  when `API_BASE_URL` is set; a relative one resolves against the active base URL
  (`API_BASE_URL`, else the root server). Server variables resolve to their defaults, for the
  root server too.
- **Server instructions.** The spec's `info.description`, trimmed and capped at 2000
  characters, is sent as the server `instructions`.
- **Tag and operation filters:** `--include-tags`, `--exclude-tags`, `--include-operations`
  and `--exclude-operations` (comma-separated; tags match case-insensitively, operations match
  the operationId or the tool name). They apply after `x-mcp` / `--default-include`, include
  lists combine, and exclusions win. The programmatic API takes the same options
  (`includeTags`, `excludeTags`, `includeOperations`, `excludeOperations`).
- A browser playground for generated `web`, `streamable-http` and `cloudflare-worker` servers,
  served at `/`. It lists tools, builds a form from each input schema (enums, numbers, booleans,
  lists, JSON bodies with a schema example), runs them and shows every JSON-RPC message, with
  copy-as-curl and client configs for Claude Code, Cursor, VS Code and the MCP Inspector. It
  supports `--inbound-auth bearer` tokens, explains 401, 403 (`MCP_ALLOWED_ORIGINS`) and expired
  sessions (on servers that use them), and follows light and dark mode. The page and
  its dependency-free MCP client live in `playground/` and are tested against real generated
  servers; the same files are hosted at https://mcp.pidata.tech/playground. `MCP_PLAYGROUND=off`
  turns it off.
- Generated Workers answer CORS on `/mcp` (preflight plus `Access-Control-Allow-Origin: *` on
  every response, including 401s), so browser-based MCP clients can reach them. Access is still
  controlled by the `Authorization` header. Passthrough headers are included in the allowed list.

### Fixed

- The browser test page of `web` and `streamable-http` servers was never served: `GET /` answered
  `404` because the static handler looked for `public/` outside the project. It is replaced by the
  playground, served from a fixed list of files with security headers.
- The old test pages could not talk MCP: they sent `initialize` without a protocol version or the
  required `Accept` header and called `listTools` / `callTool` instead of `tools/list` /
  `tools/call`. They also inserted server output into the page as HTML.
- Node HTTP servers expose `mcp-protocol-version` and `WWW-Authenticate` to browser clients.
- OpenAPI 3.0 boolean `exclusiveMinimum` and `exclusiveMaximum` are converted to JSON Schema
  numeric bounds, including inside nested schemas (`allOf`/`anyOf`/`oneOf`, `not`,
  `additionalProperties`, nullable objects). Thanks @sean0407 (#77, #87).

### Upgrading from 4.x

1. Commit or back up your generated project. Regenerating with `--force` overwrites generated
   files, including any edits you made to them.
2. Regenerate with the same flags as before:
   `npx openapi-mcp-generator@5 --input ./openapi.json --output ./my-mcp --force`.
3. Use Node.js 22 or later (22.19+ to run the generator), then run `npm install` in the project.
   Node projects now depend on `@modelcontextprotocol/server` `^2.4.0` instead of
   `@modelcontextprotocol/sdk`, and on `@cfworker/json-schema` instead of `zod`,
   `json-schema-to-zod`, `dotenv` and `uuid`; Worker projects depend on
   `@modelcontextprotocol/server` and `@cfworker/json-schema`. Remove leftover
   `.eslintrc.json` and `jest.config.js` files if you did not add those tools yourself.
4. Move customized code to SDK v2: import from `@modelcontextprotocol/server` (stdio helpers
   from `@modelcontextprotocol/server/stdio`) instead of `@modelcontextprotocol/sdk/...`.
   `createServer()` returns the low-level v2 `Server`, and transports are wired with
   `serveStdio` and `createMcpHandler`.
5. Streamable HTTP and Worker servers are stateless: no `mcp-session-id`, `GET` and `DELETE` on
   `/mcp` answer `405`, and `MCP_SESSION_IDLE_TIMEOUT` is ignored. Tool calls over `POST` work
   as before; clients that kept a `GET` stream open for server notifications no longer get one.
6. Missing credentials now fail closed: configure the variables (or Worker secrets) your
   operations require, or set `MCP_ALLOW_MISSING_CREDENTIALS=true` to keep sending such requests
   without credentials. Operations whose security includes `{}` stay anonymous.
7. Clients that treated an unknown tool as an `isError` result must handle JSON-RPC `-32602`.
8. Schemas changed meaning in your favor, but check callers that relied on the old behavior:
   integers are no longer accepted as fractional numbers, `readOnly` properties are no longer
   part of request inputs, schema defaults are no longer filled in for omitted arguments
   (the API applies its own defaults), and unknown request-body properties are passed through
   instead of being stripped.
9. Swagger 2.0 specs must be converted first: `npx swagger2openapi swagger.json -o openapi.json`.
10. Unchanged from 4.2: upstream credential variables and Worker secret names,
    `--inbound-auth`, `--header-passthrough` and `MCP_ALLOWED_ORIGINS`. stdio and 2025-era
    clients that start with `initialize` keep working.
11. Not ready to move? Pin the previous major: `npx openapi-mcp-generator@4 ...`.

## [4.2.0] - 2026-10-23

### Added

- `--inbound-auth bearer` (#80): HTTP transports (`web`, `streamable-http`,
  `cloudflare-worker`) require `Authorization: Bearer <token>` before any MCP message is
  processed. Tokens are read at runtime from `MCP_AUTH_TOKEN`, or comma-separated
  `MCP_AUTH_TOKENS` for rotation, compared in constant time, and never written to generated
  files. With no token configured the endpoint fails closed (`503`); `/health` stays public.
  The default, `none`, keeps existing output unchanged. stdio is documented as out of scope
  because it has no network endpoint.
- Sessions on `streamable-http` and `web` are bound to the credential that opened them: a
  session ID replayed with a different token is answered `404`, as if it did not exist.
- `--header-passthrough` now works on `cloudflare-worker` (#55): the listed headers are
  forwarded per request to the upstream API, overriding env secrets for the same header.
- A generation-time warning when an HTTP target would hold upstream credentials without
  inbound auth.
- OpenID Connect schemes on the Worker target read `<SCHEME>_TOKEN`; `.env.example` lists
  `OPENID_TOKEN_<SCHEME>` for Node targets.

### Fixed

- Security requirements follow OpenAPI semantics on Node and Worker targets (#81).
  Requirement objects are alternatives (OR) and every scheme inside one must be satisfied
  (AND). Credentials for an alternative are resolved before any is applied, so an incomplete
  AND group is never sent. `{}` makes authentication optional and is used only when no other
  alternative is complete. OAuth2 tokens are requested with the operation's scopes and cached
  per scope set.
- `streamable-http`: generated servers crashed on a client's second request with current MCP
  SDK releases (`ReadableStream is locked`, from `fetch-to-node` re-reading a consumed body).
  The transport now uses the SDK's `WebStandardStreamableHTTPServerTransport` with Hono
  directly, and `fetch-to-node` is no longer a dependency.
- `streamable-http` and `web`: every session or SSE connection gets its own server instance.
  MCP SDK 1.26 and later refuse to connect one server to a second transport, so concurrent
  clients failed.
- The generated Worker `src/index.ts` type-checks with current SDK typings (TS2589 on
  `server.tool`).
- Generated Node projects depend on `@modelcontextprotocol/sdk` `^1.26.0`.
- `web` and `streamable-http` validate the `Origin` header, as the MCP Streamable HTTP
  binding requires: browser requests from origins that are not loopback or listed in
  `MCP_ALLOWED_ORIGINS` get `403`, which blocks DNS-rebinding attacks on local servers.
  Clients that send no `Origin` header (most MCP clients) are unaffected.
- Unknown tools, invalid arguments and upstream failures return `isError: true`.
- Generated Worker projects install cleanly again: `@cloudflare/workers-types` is pinned to v5,
  matching current wrangler's peer range (a fresh `npm install` failed with ERESOLVE).
- `--header-passthrough` headers count as credentials during security resolution on Node and
  Worker targets. A client that forwards its own API key no longer leaves an AND requirement
  incomplete when the server holds no key for that scheme, so the requirement's other
  credentials (for example an OAuth2 token) are sent too.
- `streamable-http`: sessions are released on every close path, and sessions idle longer than
  `MCP_SESSION_IDLE_TIMEOUT` seconds (default 1800, `0` disables) are closed; an open stream or
  a request in flight keeps a session in use. Clients that
  disconnected without `DELETE` previously kept their server instance in memory until restart.

### Changed

- Worker upstream auth moved into a dependency-free `src/upstream-auth.ts`; client-credentials
  tokens are cached per isolate.
- `--header-passthrough` ignores connection-level headers such as `host` and `content-length`
  with a warning, and refuses `authorization` together with `--inbound-auth bearer`.

### Development

- Behavioral test suites for security semantics, inbound auth and header passthrough: generated
  servers are compiled and run against a local mock upstream API. Dependencies of generated
  projects are devDependencies, so `npm test` runs self-contained.
- `SECURITY.md` with a private reporting channel, response targets and past advisories.

## [4.1.0] - 2026-06-14

### Added

- `--transport cloudflare-worker`: generate a complete, deployable Cloudflare
  Workers MCP server that serves Streamable HTTP at `/mcp` via the MCP SDK's
  `WebStandardStreamableHTTPServerTransport` (a fresh server + transport per
  request, per the MCP SDK ≥ 1.26 isolation requirement) — no extra agent
  framework dependency, just `@modelcontextprotocol/sdk` and `zod`. The user
  deploys with `npx wrangler deploy`,
  signing into their own Cloudflare account. Non-secret config goes in
  `wrangler.jsonc` `vars`; secrets are set with `wrangler secret put` and read
  from the `env` binding. Auth is scheme-aware (API key in header/query/cookie,
  HTTP basic/bearer, OAuth2 client-credentials). Tool extraction and naming
  (including the 64-char abbreviation) are shared with the existing targets;
  argument validation uses build-time-emitted zod (no runtime `eval`) and
  requests use the global `fetch` (no Node `https`). The flags that don't apply
  to Workers (`--header-passthrough`, `--custom-auth`, `--port`, `--insecure`,
  `--generate-lib`, `--oauth-creds-in-body`) are ignored with a warning. Existing
  stdio/web/streamable-http output is unchanged.
  - When the spec's `servers` URL is relative (e.g. `/api/v3`) the generator now
    warns at generation time, and the generated Worker returns an actionable MCP
    error (asking for an absolute `API_BASE_URL`) instead of a cryptic "Invalid
    URL string" — the Workers `fetch` runtime requires an absolute upstream URL.
    Pass `--base-url https://host/path` to bake one in. Generation fails fast
    when no base URL can be resolved at all.
  - The generated project now includes a `.gitignore` that excludes `.dev.vars`
    (local secrets), `node_modules/`, `.wrangler/`, and `dist/`.
  - HTTP auth scheme names are normalized case-insensitively, so a spec written
    as `"Basic"`/`"Bearer"` is handled correctly (RFC 7235).
  - The generated `README.md` documents that the Worker is public by default and
    how to add authentication (Cloudflare Access, OAuth, or a shared token).

## [4.0.1] - 2026-06-14

### Fixed

- The SSRF guard added in 4.0.0 disabled the HTTP resolver for the whole parse,
  which also blocked fetching the user-supplied input when it was an `http(s)`
  URL — e.g. `openapi-mcp-generator -i https://.../openapi.json` failed with
  "Unable to resolve $ref pointer". The guard now only rejects external `$ref`s
  embedded inside the spec; the trusted input URL/path still loads.
- Relative `$ref`s in multi-file specs (e.g. `./refs/schemas.json#/Pet`) now
  resolve against the spec's directory instead of the process working directory.
- `getToolsFromOpenApi` (programmatic API) no longer hits the same URL-input
  regression; it follows the same parse → scan → dereference flow with SSRF
  protection intact.

## [4.0.0] - 2026-06-13

A hardening-and-configurability release. All changes are backward compatible:
new behaviors are opt-in via CLI flags / env vars, or are additive metadata.
Defaults preserve previous output except where the prior behavior was a
security hole or a build-breaking bug.

### Security

- **Prevent template-literal injection** from OpenAPI `description`/`summary`
  fields. `sanitizeForTemplate()` now escapes `${` sequences in addition to
  backticks and backslashes, so a malicious spec can no longer inject code that
  executes at generated-server startup. (#67)
- **SSRF protection for external `$ref` resolution.** External `http(s)` `$ref`
  references are now rejected by default during parsing (which previously issued
  live outbound requests). Use `--allow-external-refs` (CLI) or
  `allowExternalRefs: true` (`getToolsFromOpenApi`) to opt back in. (#68)

### Fixed

- Generated server no longer fails `npm run build` with a `toLowerCase` type
  error on `content-type`; the header value is coerced to a string first. (#65)
- OAuth2 client-credentials env vars now resolve from the runtime scheme name
  (e.g. `OAUTH_CLIENT_ID_MYSCHEME`) instead of the literal `SCHEMENAME`. (#56)
- HTTP Basic auth now works when the password is empty (valid per RFC 7617);
  only a username is required. (#66)
- Array-valued query parameters are now serialized as comma-separated values
  (`?fields=a,b`) instead of `fields[]=a&fields[]=b`. (#41)

### Added

- `--max-tool-name-length <n>` (default 64): keep generated tool names within
  the limit (Claude Desktop caps at 64). Names that fit are left unchanged.
  Over-limit names are first **word-abbreviated** (inspired by ToolUniverse):
  the leading category/verb word is preserved, short words are kept, and longer
  words are shortened to their first 4 characters
  (`FDA_get_info_on_conditions_for_doctor_consultation_by_drug_name` →
  `FDA_get_info_on_cond_for_doct_cons_by_drug_name`), keeping every word
  recognizable. If abbreviation still overflows, it falls back to deterministic
  "Start…End" hash truncation (`head__tail_hash`). Collisions resolve via a
  content hash of the operationId — stable across spec reordering. (#4)
- `--header-passthrough <names>`: forward selected inbound HTTP headers
  (web/streamable-http transports) onto the upstream API request, enabling
  per-user API keys via MCP client headers. (#55)
- OpenAPI `tags` are now surfaced in the tool definition and appended to the
  tool description for grouping/filtering. (#59)
- Operation `deprecated` status is surfaced in the tool definition and the
  description is prefixed with `[DEPRECATED]`. (#49)
- `--insecure` / `-k`: allow insecure HTTPS connections (skip TLS verification)
  in the generated server, including OAuth token acquisition. (#46)
- `--generate-lib`: emit library-style output that exports `main()` instead of
  auto-invoking it and omits signal-handler/cleanup wiring. (#50)
- The generated server now resolves its port from `--port`, then the `PORT`
  environment variable, then `3000`. (#48, #50)
- `--custom-auth`: generate an editable `src/auth.ts` hook (`applyCustomAuth`)
  invoked before built-in auth; returning `true` skips built-in auth. (#9)
- `--oauth-creds-in-body`: send OAuth2 client credentials in the token request
  body instead of the Basic `Authorization` header. (#8)
- `getToolsFromOpenApi` accepts `allowExternalRefs` and `maxToolNameLength`
  options.

## [3.3.0] - 2026-03-03

### Added

- `API_BASE_URL` environment variable support in generated server code; the env var takes precedence over the value from the OpenAPI `servers` section, with the resolved URL logged at startup.
- `shx` dependency for cross-platform build script compatibility (fixes `chmod` on Windows).

### Fixed

- Path-level `parameters` are now correctly merged with operation-level parameters; operation-level values take precedence, preventing conflicts and incorrect requests.
- Improved handling when path-level parameters are optional or missing, reducing edge-case errors and improving API compatibility.

## [3.2.0] - 2025-08-24

### Added

- Endpoint filtering using `x-mcp` OpenAPI extension to control which operations are exposed as MCP tools
- CLI option `--default-include` to change default behavior for endpoint inclusion
- Precedence rules for `x-mcp` extension (operation > path > root level)
- Enhanced programmatic API with `defaultInclude` option in `getToolsFromOpenApi`

### Changed

- Improved documentation with examples for endpoint filtering and OpenAPI extensions.
- Version bump to next minor release
- Updated package version to reflect accumulated features and improvements

## [3.1.4] - 2025-06-18

### Chores

- Updated the application version to 3.1.4 and ensured the CLI displays the version dynamically.

### Style

- Improved code formatting for better readability.

### Bug Fixes

- Tool names now retain their original casing during extraction.

## [3.1.3] - 2025-06-12

### Fixed

- Cannot find the package after building and the problem during the building.

## [3.1.2] - 2025-06-08

### Fixed

- Prevent stack overflow (RangeError: Maximum call stack size exceeded) when processing recursive or cyclic OpenAPI schemas (e.g., self-referencing objects).
- Added cycle detection to schema mapping, ensuring robust handling of recursive structures.

## [3.1.1] - 2025-05-26

### Added

- Introduced a new executable command-line script for easier usage in Unix-like environments.

### Changed

- Use new CLI entry point to use the new `bin/openapi-mcp-generator.js` file.
- Updated build script to ensure the new CLI file has the correct permissions.
- Refactored `index.ts` to streamline argument parsing and error handling.

## [3.1.0] - 2025-05-18

### Added

- Programmatic API to extract MCP tool definitions from OpenAPI specs
- New exportable `getToolsFromOpenApi` function for direct integration in code
- Advanced filtering capabilities for programmatic tool extraction
- Comprehensive documentation in PROGRAMMATIC_API.md
- Updated README with programmatic API usage examples

### Changed

- Improved module structure with better exports
- Enhanced detection of module execution context

## [3.0.0] - 2025-04-26

### Added

- Streamable HTTP support for OpenAPI MCP generator, enabling efficient handling of large payloads and real-time data transfer.
- Major architectural refactor to support streaming responses and requests.

### Fixed

- Multiple bugs related to HTTP/HTTPS connection handling, stream closure, and error propagation in streaming scenarios.
- Fixed resource leak issues on server aborts and client disconnects during streaming.

### Changed

- Major version bump due to breaking changes in API and internal structures to support streaming.
- Updated documentation to reflect new streaming capabilities and usage instructions.
- Enhanced performance and robustness of HTTP/HTTPS transport layers.

## [2.0.0] - 2025-04-12

### Added

- Runtime argument validation using Zod
- JSON Schema to Zod schema conversion
- Improved error handling and formatting
- TypeScript strict mode enabled
- Buildable project structure with proper TypeScript configuration
- Enhanced project documentation
- Better support for OpenAPI request body handling
- Support for multiple content types

### Changed

- Simplified transport layer to only support stdio transport
- Removed support for WebSocket and HTTP transports
- Updated to use @modelcontextprotocol/sdk v1.9.0
- Improved CLI interface with better error messages
- Enhanced type safety throughout the codebase
- Better handling of path parameters and query strings
- More robust OpenAPI schema processing

### Fixed

- Path parameter resolution in URLs
- Content-Type header handling
- Response processing for different content types
- Schema validation error messages
- Building and packaging issues

## [1.0.0] - Initial Release

### Added

- Basic OpenAPI to MCP server generation
- Support for GET, POST, PUT, DELETE methods
- Basic error handling
- Simple CLI interface
- Basic TypeScript support
