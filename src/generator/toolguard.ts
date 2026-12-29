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
 * HTTP launchers use the local Toolguard library to keep credentials out of process arguments.
 */
import path from 'node:path';
import type { McpToolDefinition, TransportType } from '../types/index.js';

/** npm package and version range of mcp-toolguard used in generated scripts and configs. */
export const TOOLGUARD_VERSION = '0.2.0';
export const TOOLGUARD_PACKAGE = 'mcp-toolguard-cli@' + TOOLGUARD_VERSION;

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

function guardCommand(serverName: string, policy: string): string[] {
  return ['run', '--policy', policy, '--server-id', serverName];
}

/** A client may launch from outside the generated project. */
export function toolguardClientConfig(
  serverName: string,
  transport: string | undefined,
  directory: string
): { command: string; args: string[] } {
  if (isHttpTransport(transport)) {
    return { command: 'node', args: [path.join(directory, 'build/start-guarded.js')] };
  }
  return {
    command: 'npx',
    args: [
      '-y',
      TOOLGUARD_PACKAGE,
      ...guardCommand(serverName, path.join(directory, TOOLGUARD_POLICY_FILE)),
      '--',
      'node',
      path.join(directory, 'build/index.js'),
    ],
  };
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
  opts: ToolguardRunOptions = {}
): string {
  const { readOnly, writes, destructive } = classifyTools(tools);
  const http = isHttpTransport(transport);
  const projectDir = `/absolute/path/to/${serverName}`;
  const client = toolguardClientConfig(serverName, transport, projectDir);
  const startCmd = transport === 'web' ? 'npm run start:web' : 'npm run start:http';
  const portNote =
    port === 0
      ? '# Set TOOLGUARD_PORT in the launcher environment to the port printed at startup.\n'
      : port === undefined
        ? '# start:guarded reads PORT from the environment or project .env (default 3000).\n'
        : '';
  const transportNotes = http
    ? `#
# Build and start the server first (npm run build && ${startCmd}); toolguard connects to its URL.
${portNote}# The policy applies only to calls that go through toolguard: a client that connects to the server's
# own port directly skips it.${opts.bearer ? '' : ' Use --inbound-auth bearer so a direct connection needs a token.'}
${
  opts.bearer
    ? `# The launcher reads the first active token from ${INBOUND_TOKENS_ENV} or ${INBOUND_TOKEN_ENV}
# in the environment or project .env and passes it to Toolguard in memory.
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
#   "${serverName}": ${JSON.stringify(client)}
${transportNotes}
version: 1
mode: enforce # "monitor" logs and warns but never blocks: useful for a first run

tools:
  # Only the ${tools.length} tool(s) this project was generated with. A tool the server was not built
  # with (for example from a modified build) is hidden and its calls are blocked.
${
  tools.length === 0
    ? '  deny: ["*"]'
    : `  allow:${yamlList(tools.map((t) => t.name))}
  # Uncomment to forbid destructive tools instead of asking for approval.
  # deny: ${JSON.stringify(destructive)}`
}
  unlisted: block
  unknown: block

approval:
  # ${writes.length} tool(s) that can change data (not read-only) wait for a human:
  # the model gets "APPROVAL REQUIRED ... approve <id>", you run \`npx ${TOOLGUARD_PACKAGE} approve <id>\`,
  # and the identical call then goes through once. Read-only tools (${readOnly.length}) run without asking.
  tools:${yamlList(writes)}
`;
}

/**
 * The server and guard start separately. Resolve the port and bearer credentials
 * in the generated launcher, using the project directory even for external clients.
 */
export function generateHttpGuardLauncher(
  serverName: string,
  transport: TransportType | string,
  port: number | undefined,
  bearer: boolean
): string {
  const args = guardCommand(serverName, TOOLGUARD_POLICY_FILE);
  args.push('--transport', transport === 'web' ? 'sse' : 'http', '--url');
  const endpoint = transport === 'web' ? '/sse' : '/mcp';
  const portExpression =
    port === 0
      ? 'Number(process.env.TOOLGUARD_PORT)'
      : port === undefined
        ? 'Number(process.env.PORT ?? fileEnv.PORT) || 3000'
        : String(port);
  return `import { runCli } from 'mcp-toolguard-cli';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const project = new URL('../', import.meta.url);
const envFile = new URL('.env', project);
const fileEnv: NodeJS.ProcessEnv = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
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
// Keep credentials in this process. Never pass the header to a subprocess or process.argv.
process.exitCode = await runCli(args, {
  cwd: fileURLToPath(project),
  env: process.env,
  stdout: process.stdout,
  stderr: process.stderr,
});
`;
}

export function toolguardStartScript(
  serverName: string,
  transport: TransportType | string | undefined
): string {
  if (isHttpTransport(transport)) return 'node build/start-guarded.js';
  return 'npm run build && npx ' + toolguardClientConfig(serverName, transport, '.').args.join(' ');
}
