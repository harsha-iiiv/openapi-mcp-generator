#!/usr/bin/env node
/**
 * OpenAPI to MCP Generator
 *
 * This tool generates a Model Context Protocol (MCP) server from an OpenAPI specification.
 * It creates a Node.js project that implements MCP over stdio to proxy API requests.
 */
import fs from 'fs/promises';
import path from 'path';
import { Command, InvalidArgumentError } from 'commander';
import { OpenAPIV3 } from 'openapi-types';

// Import generators
import {
  generateMcpServerCode,
  generatePackageJson,
  generateTsconfigJson,
  generateGitignore,
  generatePrettierConfig,
  generateEnvExample,
  generateOAuth2Docs,
  generateWebServerCode,
  generateStreamableHttpCode,
  generateCustomAuthStub,
  generateCloudflareWorkerFiles,
  readPlaygroundAssets,
  generatePlaygroundConfig,
} from './generator/index.js';

// Import types
import { CliOptions, InboundAuthMode, TransportType } from './types/index.js';
import { getServerInstructions, normalizeBoolean } from './utils/helpers.js';
import { parseSpecSecurely } from './utils/parser-security.js';
import { extractToolsFromApi, filterTools } from './parser/extract-tools.js';
import { determineBaseUrl } from './utils/url.js';
import {
  INBOUND_TOKENS_ENV,
  INBOUND_TOKEN_ENV,
  TOOLGUARD_POLICY_FILE,
  generateHttpGuardLauncher,
  generateToolguardPolicy,
  supportsToolguard,
  toolguardRunArgs,
  toolguardStartScript,
} from './generator/toolguard.js';
import pkg from '../package.json' with { type: 'json' };

// Export programmatic API
export {
  getToolsFromOpenApi,
  McpToolDefinition,
  McpToolAnnotations,
  GetToolsOptions,
} from './api.js';

/** Parses a comma-separated CLI list, dropping blanks. */
function parseList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

// Configure CLI
const program = new Command();

program
  .name('openapi-mcp-generator')
  .description(
    'Generates a buildable MCP server project (TypeScript) from an OpenAPI specification'
  )
  .requiredOption(
    '-i, --input <file_or_url>',
    'Path or URL to the OpenAPI specification file (JSON or YAML)'
  )
  .requiredOption(
    '-o, --output <directory>',
    'Path to the directory where the MCP server project will be created (e.g., ./petstore-mcp)'
  )
  .option(
    '-n, --server-name <n>',
    'Name for the generated MCP server package (default: derived from OpenAPI info title)'
  )
  .option(
    '-v, --server-version <version>',
    'Version for the generated MCP server (default: derived from OpenAPI info version or 0.1.0)'
  )
  .option(
    '-b, --base-url <url>',
    'Base URL for the target API. Required if not specified in OpenAPI `servers` or if multiple servers exist.'
  )
  .option(
    '-t, --transport <type>',
    'Server transport type: "stdio", "web", "streamable-http", or "cloudflare-worker" (default: "stdio")'
  )
  .option(
    '-p, --port <number>',
    'Port for web or streamable-http transport (default: 3000)',
    (val) => parseInt(val, 10)
  )
  .option(
    '--default-include <boolean>',
    'Default behavior for x-mcp filtering (true|false, case-insensitive). Default: true (include by default), false = exclude by default',
    (val) => {
      const parsed = normalizeBoolean(val);
      if (typeof parsed === 'boolean') return parsed;
      console.warn(
        `Invalid value for --default-include: "${val}". Expected true/false (case-insensitive). Using default: true.`
      );
      return true;
    },
    true
  )
  .option(
    '--allow-external-refs',
    'Allow resolving external http(s) $ref references in the spec. Default: false (rejected to prevent SSRF).'
  )
  .option(
    '--max-tool-name-length <number>',
    'Maximum length for generated tool names (Claude Desktop limit is 64). Default: 64',
    (val) => {
      const parsed = parseInt(val, 10);
      if (Number.isNaN(parsed) || parsed <= 0) {
        console.warn(`Invalid value for --max-tool-name-length: "${val}". Using default: 64.`);
        return 64;
      }
      return parsed;
    },
    64
  )
  .option(
    '--header-passthrough <names>',
    'Comma-separated inbound header names to forward to the upstream API (web, streamable-http and cloudflare-worker transports).',
    (val) =>
      val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
  )
  .option(
    '--inbound-auth <mode>',
    'Inbound authentication for HTTP transports (web, streamable-http, cloudflare-worker): "none" or "bearer". With "bearer", clients must send Authorization: Bearer <token>, read at runtime from MCP_AUTH_TOKEN. Default: none.',
    (val: string): InboundAuthMode => {
      const mode = val.trim().toLowerCase();
      if (mode === 'none' || mode === 'bearer') return mode;
      throw new InvalidArgumentError('Expected "none" or "bearer".');
    }
  )
  .option(
    '-k, --insecure',
    'Allow insecure HTTPS connections (skip TLS certificate verification) in the generated server. Default: false.'
  )
  .option(
    '--generate-lib',
    'Generate library-style output: export main() instead of auto-invoking it. Default: false.'
  )
  .option(
    '--custom-auth',
    'Generate an editable src/auth.ts custom auth hook called before built-in auth. Default: false.'
  )
  .option(
    '--oauth-creds-in-body',
    'Send OAuth2 client credentials in the token request body instead of the Basic Authorization header. Default: false.'
  )
  .option(
    '--include-tags <tags>',
    'Comma-separated tags: generate only operations with one of them (case-insensitive). Applied after x-mcp filtering.',
    parseList
  )
  .option(
    '--exclude-tags <tags>',
    'Comma-separated tags: skip operations with any of them (case-insensitive). Exclusions win over inclusions.',
    parseList
  )
  .option(
    '--include-operations <ids>',
    'Comma-separated operationIds or tool names: generate only these operations (combined with --include-tags as a union).',
    parseList
  )
  .option(
    '--exclude-operations <ids>',
    'Comma-separated operationIds or tool names to skip. Exclusions win over inclusions.',
    parseList
  )
  .option(
    '--output-schema',
    "Declare each tool's outputSchema from its first 2xx application/json response schema (object schemas only) and return a tool error when a response does not match it. Default: false."
  )
  .option(
    '--toolguard',
    'Also emit toolguard.yaml and a start:guarded script that runs the server behind mcp-toolguard (https://github.com/harsha-iiiv/mcp-toolguard): only the generated tools are allowed and calls that can change data need human approval. Not for cloudflare-worker. Default: false.'
  )
  .option('--force', 'Overwrite existing files without prompting')
  .version(pkg.version) // Match package.json version
  .action((options) => {
    runGenerator(options).catch((error) => {
      console.error('Unhandled error:', error);
      process.exit(1);
    });
  });

// Export the program object for use in bin stub
export { program };

/** HTTP transports: these expose a network endpoint that inbound auth can protect. */
const HTTP_TRANSPORTS: ReadonlyArray<string> = ['web', 'streamable-http', 'cloudflare-worker'];

/** Connection-level headers that must never be forwarded to the upstream API. */
const NON_FORWARDABLE_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
]);

/**
 * Normalizes --header-passthrough names (lower-case, de-duplicated) and drops
 * connection-level headers that cannot be meaningfully forwarded.
 */
export function normalizePassthroughHeaders(names: string[] | undefined): string[] {
  const result: string[] = [];
  for (const raw of Array.isArray(names) ? names : []) {
    const name = raw.trim().toLowerCase();
    if (!name || result.includes(name)) continue;
    if (NON_FORWARDABLE_HEADERS.has(name)) {
      console.error(`Warning: --header-passthrough ignores the connection-level header '${name}'.`);
      continue;
    }
    result.push(name);
  }
  return result;
}

/**
 * Validates the inbound-auth / header-passthrough combination and prints
 * transport-specific guidance. Throws on a combination that would leak the
 * inbound MCP token to the upstream API.
 */
export function checkInboundAuthOptions(
  transport: string,
  inboundAuth: InboundAuthMode,
  passthrough: string[],
  hasUpstreamSecurity: boolean
): void {
  if (inboundAuth === 'bearer' && passthrough.includes('authorization')) {
    throw new Error(
      '--header-passthrough authorization cannot be combined with --inbound-auth bearer: the ' +
        'Authorization header carries the MCP access token and would be forwarded to the upstream ' +
        'API. Forward the upstream key in another header (for example X-API-Key).'
    );
  }
  const isHttp = HTTP_TRANSPORTS.includes(transport);
  if (inboundAuth === 'bearer' && !isHttp) {
    console.error(
      'Note: --inbound-auth applies to HTTP transports (web, streamable-http, cloudflare-worker). ' +
        'A stdio server has no network endpoint: only the process that launches it can talk to it, ' +
        'so no token check is generated.'
    );
  }
  if (isHttp && inboundAuth !== 'bearer' && hasUpstreamSecurity) {
    console.error(
      'Warning: this HTTP server will accept requests without authentication and will call the ' +
        'upstream API with the credentials you configure. Pass --inbound-auth bearer to require a ' +
        'token, or --header-passthrough <header> so each client sends its own upstream key.'
    );
  }
}

/**
 * Main function to run the generator
 */
async function runGenerator(options: CliOptions & { force?: boolean }) {
  // Use the parsed options directly
  const outputDir = options.output;
  const inputSpec = options.input;

  const srcDir = path.join(outputDir, 'src');
  const serverFilePath = path.join(srcDir, 'index.ts');
  const authFilePath = path.join(srcDir, 'auth.ts');
  const packageJsonPath = path.join(outputDir, 'package.json');
  const tsconfigPath = path.join(outputDir, 'tsconfig.json');
  const gitignorePath = path.join(outputDir, '.gitignore');
  const prettierPath = path.join(outputDir, '.prettierrc');
  const envExamplePath = path.join(outputDir, '.env.example');
  const docsDir = path.join(outputDir, 'docs');
  const oauth2DocsPath = path.join(docsDir, 'oauth2-configuration.md');

  // Web server files (if requested)
  const webServerPath = path.join(srcDir, 'web-server.ts');
  const publicDir = path.join(outputDir, 'public');

  // StreamableHTTP files (if requested)
  const streamableHttpPath = path.join(srcDir, 'streamable-http.ts');

  // Track whether the output directory already existed so the error handler can
  // avoid deleting a pre-existing project (and any preserved files such as
  // src/auth.ts) when --force is used and a later write fails.
  const outputDirPreexisted = await fs
    .stat(outputDir)
    .then(() => true)
    .catch(() => false);

  try {
    // Check if output directory exists and is not empty
    if (!options.force) {
      try {
        const dirExists = await fs.stat(outputDir).catch(() => false);
        if (dirExists) {
          const files = await fs.readdir(outputDir);
          if (files.length > 0) {
            console.error(`Error: Output directory ${outputDir} already exists and is not empty.`);
            console.error('Use --force to overwrite existing files.');
            process.exit(1);
          }
        }
      } catch (err) {
        // Directory doesn't exist, which is fine
      }
    }

    // Parse OpenAPI spec (with SSRF protection unless external refs are allowed)
    console.error(`Parsing OpenAPI spec: ${inputSpec}`);
    const api: OpenAPIV3.Document = await parseSpecSecurely(
      inputSpec,
      Boolean(options.allowExternalRefs)
    );
    console.error('OpenAPI spec parsed successfully.');

    // Inbound auth / header passthrough (issues #55, #80)
    const transport = options.transport ?? 'stdio';
    const inboundAuth: InboundAuthMode = options.inboundAuth ?? 'none';
    options.headerPassthrough = normalizePassthroughHeaders(options.headerPassthrough);
    checkInboundAuthOptions(
      transport,
      inboundAuth,
      options.headerPassthrough,
      Object.keys(api.components?.securitySchemes ?? {}).length > 0
    );

    // Determine server name and version
    const serverNameRaw = options.serverName || api.info?.title || 'my-mcp-server';
    const serverName = serverNameRaw.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const serverVersion = options.serverVersion || api.info?.version || '0.1.0';

    // Cloudflare Worker target: emit a self-contained Workers project and return
    // early. None of the Node-target generation below runs, so existing
    // stdio/web/streamable-http output is unaffected.
    if (options.transport === 'cloudflare-worker') {
      // Warn about flags that do not apply to the Worker target.
      for (const [flag, present] of [
        ['--custom-auth', Boolean(options.customAuth)],
        ['--port', options.port !== undefined],
        ['--insecure', Boolean(options.insecure)],
        ['--generate-lib', Boolean(options.generateLib)],
        ['--oauth-creds-in-body', Boolean(options.oauthCredsInBody)],
        ['--toolguard', Boolean(options.toolguard)],
      ] as const) {
        if (present) {
          console.error(
            `Warning: ${flag} is not supported with --transport cloudflare-worker; ignoring.`
          );
        }
      }

      console.error('Generating Cloudflare Worker project...');
      const tools = filterTools(
        extractToolsFromApi(api, options.defaultInclude ?? true, options.maxToolNameLength ?? 64),
        options
      );
      const resolvedBaseUrl = determineBaseUrl(api, options.baseUrl) || '';
      // Workers' fetch needs an absolute upstream URL.
      // - No base URL at all (no spec `servers`, no --base-url): unrecoverable
      //   without more input, so fail fast rather than emit a broken Worker.
      // - A relative base URL (e.g. the spec's server is "/api/v3"): still
      //   deployable once the user sets an absolute API_BASE_URL, so warn but
      //   proceed (and the generated Worker guards it at runtime too).
      const everyToolHasAbsoluteServer =
        tools.length > 0 && tools.every((t) => /^https?:\/\//i.test(t.serverUrl ?? ''));
      if (!resolvedBaseUrl && !everyToolHasAbsoluteServer) {
        throw new Error(
          'Unable to determine an API base URL for --transport cloudflare-worker. ' +
            'The spec has no usable `servers` entry — pass --base-url https://host/path.'
        );
      }
      if (resolvedBaseUrl && !/^https?:\/\//i.test(resolvedBaseUrl)) {
        console.error(
          `Warning: the resolved API base URL "${resolvedBaseUrl}" is not absolute. ` +
            `The generated Worker needs an absolute upstream URL — pass --base-url ` +
            `https://host/path, or set API_BASE_URL in wrangler.jsonc / via "wrangler secret put" ` +
            `before deploying.`
        );
      }
      const files = generateCloudflareWorkerFiles({
        tools,
        serverName,
        serverVersion,
        securitySchemes: api.components?.securitySchemes,
        baseUrl: resolvedBaseUrl,
        inboundAuth,
        headerPassthrough: options.headerPassthrough,
        instructions: getServerInstructions(api.info?.description),
        outputSchema: Boolean(options.outputSchema),
      });

      // Each file's parent directory is created per-iteration below, so no
      // separate srcDir mkdir is needed here.
      for (const file of files) {
        const dest = path.join(outputDir, file.path);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, file.content);
        console.error(` -> Created ${dest}`);
      }

      console.error('\n---');
      console.error(`Cloudflare Worker MCP project '${serverName}' generated at: ${outputDir}`);
      console.error('\nNext steps:');
      console.error(`1. cd ${outputDir}`);
      console.error(`2. npm install`);
      console.error(
        `3. Set secrets: npx wrangler secret put <NAME>  (see README.md / .dev.vars.example)`
      );
      if (inboundAuth === 'bearer') {
        console.error(
          `   Inbound auth is on: also run npx wrangler secret put MCP_AUTH_TOKEN (clients send Authorization: Bearer <token>)`
        );
      }
      console.error(`4. Deploy: npx wrangler deploy`);
      console.error('---');
      return;
    }

    console.error('Generating server code...');
    const serverTsContent = generateMcpServerCode(api, options, serverName, serverVersion);

    // Optional mcp-toolguard policy: built from the same tool list the server is generated with.
    const port = options.port;
    if (options.toolguard && options.generateLib) {
      // A library build only exports main(), so `node build/index.js` would exit without serving.
      console.error(
        'Warning: --toolguard is not supported with --generate-lib (the build does not start a server); ignoring.'
      );
    }
    const withToolguard =
      Boolean(options.toolguard) && supportsToolguard(options.transport) && !options.generateLib;
    const toolguardOpts = {
      bearer: inboundAuth === 'bearer' && HTTP_TRANSPORTS.includes(transport),
    };
    let toolguardPolicy: string | undefined;
    if (!withToolguard) {
      // A policy from an earlier --toolguard run would keep enforcing its old allow-list (and hide
      // tools added since). Leave the user's file alone, but say so.
      const stalePolicy = path.join(outputDir, TOOLGUARD_POLICY_FILE);
      const staleExists = await fs
        .stat(stalePolicy)
        .then(() => true)
        .catch(() => false);
      if (staleExists) {
        console.error(
          `Warning: ${stalePolicy} is from an earlier --toolguard run and was not regenerated. ` +
            'Its allow-list may not match the new tools: delete it, or regenerate with --toolguard.'
        );
      }
    }
    if (withToolguard) {
      console.error('Generating mcp-toolguard policy...');
      const tools = filterTools(
        extractToolsFromApi(api, options.defaultInclude ?? true, options.maxToolNameLength ?? 64),
        options
      );
      toolguardPolicy = generateToolguardPolicy(
        tools,
        serverName,
        options.transport,
        port,
        toolguardOpts
      );
    }

    console.error('Generating package.json...');
    const packageJsonContent = generatePackageJson(
      serverName,
      serverVersion,
      options.transport as TransportType,
      withToolguard
        ? {
            'start:guarded': toolguardStartScript(serverName, transport),
          }
        : undefined
    );

    console.error('Generating tsconfig.json...');
    const tsconfigJsonContent = generateTsconfigJson();

    console.error('Generating .gitignore...');
    const gitignoreContent = generateGitignore();

    console.error('Generating Prettier config...');
    const prettierConfigContent = generatePrettierConfig();

    console.error('Generating .env.example file...');
    const envExampleContent = generateEnvExample(api.components?.securitySchemes, {
      inboundAuth: HTTP_TRANSPORTS.includes(transport) ? inboundAuth : 'none',
      httpTransport: transport === 'web' || transport === 'streamable-http',
    });

    console.error('Generating OAuth2 documentation...');
    const oauth2DocsContent = generateOAuth2Docs(api.components?.securitySchemes);

    console.error(`Creating project directory structure at: ${outputDir}`);
    await fs.mkdir(srcDir, { recursive: true });

    await fs.writeFile(serverFilePath, serverTsContent);
    console.error(` -> Created ${serverFilePath}`);

    // Custom auth hook stub (issue #9). Only write if not already present so
    // user edits are preserved across re-generation.
    if (options.customAuth) {
      const authExists = await fs
        .stat(authFilePath)
        .then(() => true)
        .catch(() => false);
      if (authExists) {
        console.error(` -> Skipped ${authFilePath} (already exists, preserving edits)`);
      } else {
        await fs.writeFile(authFilePath, generateCustomAuthStub());
        console.error(` -> Created ${authFilePath}`);
      }
    }

    await fs.writeFile(packageJsonPath, packageJsonContent);
    console.error(` -> Created ${packageJsonPath}`);

    await fs.writeFile(tsconfigPath, tsconfigJsonContent);
    console.error(` -> Created ${tsconfigPath}`);

    await fs.writeFile(gitignorePath, gitignoreContent);
    console.error(` -> Created ${gitignorePath}`);

    await fs.writeFile(prettierPath, prettierConfigContent);
    console.error(` -> Created ${prettierPath}`);

    await fs.writeFile(envExamplePath, envExampleContent);
    console.error(` -> Created ${envExamplePath}`);

    if (toolguardPolicy !== undefined) {
      const policyPath = path.join(outputDir, TOOLGUARD_POLICY_FILE);
      await fs.writeFile(policyPath, toolguardPolicy);
      console.error(` -> Created ${policyPath}`);
      if (transport === 'web' || transport === 'streamable-http') {
        const launcher = generateHttpGuardLauncher(
          serverName,
          transport,
          port,
          toolguardOpts.bearer
        );
        await fs.writeFile(path.join(srcDir, 'start-guarded.ts'), launcher);
      }
    }

    // Only write OAuth2 docs if there are OAuth2 security schemes
    if (oauth2DocsContent.includes('No OAuth2 security schemes defined')) {
      console.error(` -> No OAuth2 security schemes found, skipping documentation`);
    } else {
      await fs.mkdir(docsDir, { recursive: true });
      await fs.writeFile(oauth2DocsPath, oauth2DocsContent);
      console.error(` -> Created ${oauth2DocsPath}`);
    }

    // Generate web server files if web transport is requested
    const enableHeaderPassthrough = Boolean(
      Array.isArray(options.headerPassthrough) && options.headerPassthrough.length > 0
    );

    if (options.transport === 'web') {
      console.error('Generating web server files...');

      // Generate web server code
      const webServerCode = generateWebServerCode(
        options.port ?? 3000,
        enableHeaderPassthrough,
        inboundAuth
      );
      await fs.writeFile(webServerPath, webServerCode);
      console.error(` -> Created ${webServerPath}`);

      await writePlayground(publicDir, { transport: 'sse', endpoint: '/sse', inboundAuth });
    }

    // Generate streamable HTTP files if streamable-http transport is requested
    if (options.transport === 'streamable-http') {
      console.error('Generating StreamableHTTP server files...');

      // Generate StreamableHTTP server code
      const streamableHttpCode = generateStreamableHttpCode(
        options.port ?? 3000,
        enableHeaderPassthrough,
        inboundAuth
      );
      await fs.writeFile(streamableHttpPath, streamableHttpCode);
      console.error(` -> Created ${streamableHttpPath}`);

      await writePlayground(publicDir, {
        transport: 'streamable-http',
        endpoint: '/mcp',
        inboundAuth,
      });
    }

    console.error('\n---');
    console.error(`MCP server project '${serverName}' successfully generated at: ${outputDir}`);
    console.error('\nNext steps:');
    console.error(`1. Navigate to the directory: cd ${outputDir}`);
    console.error(`2. Install dependencies: npm install`);

    console.error(`3. Build the TypeScript code: npm run build`);
    if (transport === 'web' || transport === 'streamable-http') {
      const command = transport === 'web' ? 'start:web' : 'start:http';
      console.error(`4. Run the server: npm run ${command}`);
      console.error('   Open the playground URL printed at startup.');
    } else {
      console.error(`4. Run the server: npm start`);
      console.error(`   (This runs the built JavaScript code in build/index.js)`);
    }
    if (inboundAuth === 'bearer' && HTTP_TRANSPORTS.includes(transport)) {
      console.error(
        `Inbound auth is on: set MCP_AUTH_TOKEN in .env; clients send Authorization: Bearer <token>.`
      );
    }
    if (withToolguard) {
      console.error('\nmcp-toolguard (security proxy):');
      console.error(
        `- Policy: ${TOOLGUARD_POLICY_FILE} (allow-list of the generated tools; writes need approval)`
      );
      console.error(
        toolguardOpts.bearer
          ? `- Try it: set ${INBOUND_TOKEN_ENV} (or ${INBOUND_TOKENS_ENV}) in .env, then npm run start:guarded`
          : `- Try it: npm run start:guarded`
      );
      // Absolute paths: MCP clients start commands from their own working directory.
      const absoluteOut = path.resolve(outputDir);
      const clientArgs = toolguardRunArgs(serverName, options.transport, port, toolguardOpts).map(
        (arg) =>
          arg === TOOLGUARD_POLICY_FILE
            ? path.join(absoluteOut, TOOLGUARD_POLICY_FILE)
            : arg === 'build/index.js'
              ? path.join(absoluteOut, 'build', 'index.js')
              : arg
      );
      console.error(`- MCP client config: "command": "npx", "args": ${JSON.stringify(clientArgs)}`);
      if (HTTP_TRANSPORTS.includes(transport)) {
        console.error('  Start the server first. Only calls through Toolguard are checked.');
        if (port === 0) {
          console.error(
            '  Set TOOLGUARD_PORT to the port printed at startup and replace <TOOLGUARD_PORT> in the client URL.'
          );
        } else if (port === undefined) {
          console.error(
            '  start:guarded reads PORT (default 3000). Update the client URL if PORT differs.'
          );
        }
      } else {
        console.error(
          `  (run npm run build first; either start it from ${absoluteOut} or pass the .env values in the entry's "env": the server loads .env from its working directory)`
        );
      }
    }
    console.error('---');
  } catch (error) {
    console.error('\nError generating MCP server project:', error);

    // Only clean up directories we created this run. If the output directory
    // already existed, removing it could destroy a pre-existing project
    // (including a preserved src/auth.ts), so leave it in place.
    if (options.force && !outputDirPreexisted) {
      try {
        await fs.rm(outputDir, { recursive: true, force: true });
        console.error(`Cleaned up partially created directory: ${outputDir}`);
      } catch (cleanupError) {
        console.error(`Failed to cleanup directory ${outputDir}:`, cleanupError);
      }
    } else if (options.force && outputDirPreexisted) {
      console.error(
        `Left existing directory ${outputDir} in place (it predated this run); some files may be partially written.`
      );
    }

    process.exit(1);
  }
}

// Export the run function for programmatic usage
/** Copies the browser playground into ./public with a config pointing at this server's endpoint. */
async function writePlayground(
  publicDir: string,
  config: { transport: 'streamable-http' | 'sse'; endpoint: string; inboundAuth: InboundAuthMode }
): Promise<void> {
  await fs.mkdir(publicDir, { recursive: true });
  for (const asset of readPlaygroundAssets()) {
    await fs.writeFile(path.join(publicDir, asset.file), asset.content);
  }
  await fs.writeFile(
    path.join(publicDir, 'playground.config.json'),
    generatePlaygroundConfig(config)
  );
  console.error(` -> Created ${publicDir} (browser playground)`);
}

export { runGenerator as generateMcpServer };
