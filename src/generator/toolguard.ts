/**
 * Optional mcp-toolguard integration (`--toolguard`).
 *
 * mcp-toolguard (https://github.com/harsha-iiiv/mcp-toolguard, npm `mcp-toolguard-cli`) is a local
 * proxy that sits between an MCP client and an MCP server and blocks poisoned tool descriptions,
 * rug pulls, secret exfiltration and injected tool results. Because the generator knows every tool
 * and whether it only reads (from the HTTP method and `x-mcp-annotations`), it can write a policy
 * tailored to the API:
 *
 *   - only the generated tools are allowed; anything else the server lists or is called with is blocked
 *   - calls that can change data (every tool that is not read-only) need human approval
 *   - destructive tools are listed so they can be denied outright with one edit
 *
 * Nothing here adds a dependency to the generator or to the generated project: the scripts run
 * mcp-toolguard through `npx`, pinned to a minor version.
 */
import type { McpToolDefinition, TransportType } from '../types/index.js';

/** npm package and version range of mcp-toolguard used in generated scripts and configs. */
export const TOOLGUARD_PACKAGE = 'mcp-toolguard-cli@0.2';

/** File name of the generated policy (mcp-toolguard also finds it automatically in the cwd). */
export const TOOLGUARD_POLICY_FILE = 'toolguard.yaml';

/** Transports a generated project can be guarded on (the Worker target runs on Cloudflare, not locally). */
export function supportsToolguard(transport: TransportType | string | undefined): boolean {
  return transport === undefined || ['stdio', 'web', 'streamable-http'].includes(transport);
}

/** Tool names partitioned by what they can do, from the tool annotations. */
export interface ToolguardToolSets {
  readOnly: string[];
  /** Not read-only: creates or updates data (POST, PUT, PATCH by default). */
  writes: string[];
  /** Subset of `writes` with destructiveHint (PUT, PATCH, DELETE by default). */
  destructive: string[];
}

export function classifyTools(tools: McpToolDefinition[]): ToolguardToolSets {
  const sets: ToolguardToolSets = { readOnly: [], writes: [], destructive: [] };
  for (const tool of tools) {
    // Missing annotations are treated as "may write": the safe default for a security policy.
    if (tool.annotations?.readOnlyHint === true) {
      sets.readOnly.push(tool.name);
      continue;
    }
    sets.writes.push(tool.name);
    if (tool.annotations?.destructiveHint !== false) sets.destructive.push(tool.name);
  }
  return sets;
}

/** A YAML flow sequence of quoted strings (JSON strings are valid YAML). */
function yamlList(names: string[]): string {
  return names.length === 0
    ? ' []'
    : `\n${names.map((n) => `    - ${JSON.stringify(n)}`).join('\n')}`;
}

/** Whether the transport is a network server that toolguard connects to by URL. */
function isHttpTransport(transport: TransportType | string | undefined): boolean {
  return transport === 'web' || transport === 'streamable-http';
}

/** Environment variable the generated HTTP server checks with `--inbound-auth bearer`. */
export const INBOUND_TOKEN_ENV = 'MCP_AUTH_TOKEN';
/** Comma-separated tokens for rotation; the server prefers it over MCP_AUTH_TOKEN when set. */
export const INBOUND_TOKENS_ENV = 'MCP_AUTH_TOKENS';

/** Options for the guarded command. */
export interface ToolguardRunOptions {
  /** The generated HTTP server requires `Authorization: Bearer <token>` (`--inbound-auth bearer`). */
  bearer?: boolean;
}

function guardCommand(serverName: string, transport: string | undefined): string[] {
  const args = [
    TOOLGUARD_PACKAGE,
    'run',
    '--policy',
    TOOLGUARD_POLICY_FILE,
    '--server-id',
    serverName,
  ];
  if (isHttpTransport(transport))
    args.push('--transport', transport === 'web' ? 'sse' : 'http', '--url');
  return args;
}

/** The command an MCP client runs to start the guarded server, for docs and next steps. */
export function toolguardRunArgs(
  serverName: string,
  transport: TransportType | string | undefined,
  port: number | undefined,
  opts: ToolguardRunOptions = {}
): string[] {
  const base = ['-y', ...guardCommand(serverName, transport)];
  if (!isHttpTransport(transport)) return [...base, '--', 'node', 'build/index.js'];
  const endpoint = transport === 'web' ? 'sse' : 'mcp';
  const url = `http://localhost:${port === 0 ? '<TOOLGUARD_PORT>' : (port ?? 3000)}/${endpoint}`;
  const auth = opts.bearer ? ['--header', `Authorization: Bearer <${INBOUND_TOKEN_ENV}>`] : [];
  return [...base, url, ...auth];
}

/**
 * Generates toolguard.yaml for the given tools. The policy is valid for mcp-toolguard 0.2
 * (`mcp-toolguard check-policy toolguard.yaml`).
 */
export function generateToolguardPolicy(
  tools: McpToolDefinition[],
  serverName: string,
  transport: TransportType | string | undefined,
  port: number | undefined,
  opts: Pick<ToolguardRunOptions, 'bearer'> = {}
): string {
  const { readOnly, writes, destructive } = classifyTools(tools);
  const http = isHttpTransport(transport);
  const projectDir = `/absolute/path/to/${serverName}`;
  const args = toolguardRunArgs(serverName, transport, port, opts).map((a) =>
    a === TOOLGUARD_POLICY_FILE ? `${projectDir}/${TOOLGUARD_POLICY_FILE}` : a
  );
  const clientArgs = JSON.stringify(
    args.map((a) => (a === 'build/index.js' ? `${projectDir}/build/index.js` : a))
  );
  const startCmd = transport === 'web' ? 'npm run start:web' : 'npm run start:http';
  const portNote =
    port === 0
      ? '# Set TOOLGUARD_PORT to the port printed at startup and replace <TOOLGUARD_PORT> in the client config.\n'
      : port === undefined
        ? '# start:guarded reads PORT (default 3000). Update the client URL above if PORT differs.\n'
        : '';
  const transportNotes = http
    ? `#
# Build and start the server first (npm run build && ${startCmd}); toolguard connects to its URL.
${portNote}# The policy applies only to calls that go through toolguard: a client that connects to the server's
# own port directly skips it.${opts.bearer ? '' : ' Use --inbound-auth bearer so a direct connection needs a token.'}
${
  opts.bearer
    ? `# The server requires a bearer token: replace <${INBOUND_TOKEN_ENV}> with the value from .env (it is a
# secret, so keep that client config private). npm run start:guarded reads it from the environment
# instead, like the server: the first entry of ${INBOUND_TOKENS_ENV}, else ${INBOUND_TOKEN_ENV}.
`
    : ''
}`
    : `#
# Run npm run build first: the client config above starts build/index.js, which npm install does not create.
# The server loads .env from its working directory. Either start the entry from ${projectDir}
# (if your client supports a working directory) or pass the variables from .env in the entry's
# "env" object: absolute paths alone do not load .env.
`;

  return `# mcp-toolguard policy for ${serverName}
# Generated by openapi-mcp-generator --toolguard. Docs: https://github.com/harsha-iiiv/mcp-toolguard
#
# mcp-toolguard runs between your MCP client and this server. It blocks poisoned tool descriptions,
# tools that change after you approved them (rug pulls), secrets in tool arguments and prompt
# injection in API responses. Every decision goes to a tamper-evident audit log
# (~/.mcp-toolguard/audit.jsonl; check it with: npx ${TOOLGUARD_PACKAGE} verify-log <file>).
#
# Try it:            npm run start:guarded
# Validate policy:   npx ${TOOLGUARD_PACKAGE} check-policy ${TOOLGUARD_POLICY_FILE}
# Approve a call:    npx ${TOOLGUARD_PACKAGE} approve <id>      (the id is in the tool result)
#
# MCP client config (Claude Desktop, Cursor, Claude Code: "mcpServers"; VS Code: "servers"):
#   "${serverName}": { "command": "npx", "args": ${clientArgs} }
${transportNotes}
version: 1
mode: enforce # "monitor" logs and warns but never blocks: useful for a first run

tools:
  # Only the ${tools.length} tool(s) this project was generated with. A tool the server was not built
  # with (for example from a modified build) is hidden and its calls are blocked.
  allow:${yamlList(tools.map((t) => t.name))}
  unlisted: block
  unknown: block
  # Destructive tools (DELETE/PUT/PATCH unless x-mcp-annotations says otherwise). To forbid them
  # entirely instead of asking for approval, uncomment:
  # deny: ${destructive.length ? JSON.stringify(destructive) : '[]'}

approval:
  # ${writes.length} tool(s) that can change data (not read-only) wait for a human:
  # the model gets "APPROVAL REQUIRED ... approve <id>", you run \`npx ${TOOLGUARD_PACKAGE} approve <id>\`,
  # and the identical call then goes through once. Read-only tools (${readOnly.length}) run without asking.
  tools:${yamlList(writes)}
`;
}

/**
 * The server and guard start separately. Resolve the port and bearer credentials
 * at launch, without passing the contents of the server's .env file to npm.
 */
export function generateHttpGuardLauncher(
  serverName: string,
  transport: TransportType | string,
  port: number | undefined,
  bearer: boolean
): string {
  const args = guardCommand(serverName, transport);
  const endpoint = transport === 'web' ? '/sse' : '/mcp';
  const portExpression =
    port === 0
      ? 'Number(process.env.TOOLGUARD_PORT)'
      : port === undefined
        ? 'Number(process.env.PORT ?? fileEnv.PORT) || 3000'
        : String(port);
  return `import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const fileEnv: NodeJS.ProcessEnv = existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {};
const port = ${portExpression};
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('${port === 0 ? 'Set TOOLGUARD_PORT to the port printed by the running server.' : 'Expected a port from 1 to 65535.'}');
}

const args = ${JSON.stringify(args)};
args.push('http://localhost:' + port + '${endpoint}');
${
  bearer
    ? `
const tokens = process.env.MCP_AUTH_TOKENS ?? fileEnv.MCP_AUTH_TOKENS
  ?? process.env.MCP_AUTH_TOKEN ?? fileEnv.MCP_AUTH_TOKEN ?? '';
const token = tokens.split(',').map((item) => item.trim()).find(Boolean);
if (!token) throw new Error('Set MCP_AUTH_TOKEN or MCP_AUTH_TOKENS before starting Toolguard.');
args.push('--header', 'Authorization: Bearer ' + token);
`
    : ''
}
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Start Toolguard with npm run start:guarded.');
const result = spawnSync(process.execPath, [npm, 'exec', '--yes', '--', ...args], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
`;
}

export function toolguardStartScript(
  serverName: string,
  transport: TransportType | string | undefined
): string {
  if (isHttpTransport(transport)) return 'node build/start-guarded.js';
  return 'npm run build && npx ' + toolguardRunArgs(serverName, transport, undefined).join(' ');
}
