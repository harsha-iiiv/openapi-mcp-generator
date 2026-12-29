import { TOOLGUARD_PACKAGE, TOOLGUARD_VERSION } from './toolguard.js';

/**
 * Generates the content of package.json for the MCP server
 *
 * @param serverName Server name
 * @param serverVersion Server version
 * @param transportType Type of transport to use (stdio, web, or streamable-http)
 * @param extraScripts Additional npm scripts, e.g. start:guarded
 * @param withHttpGuard Install the in-process guard for an HTTP transport
 * @returns JSON string for package.json
 */
export function generatePackageJson(
  serverName: string,
  serverVersion: string,
  transportType: string = 'stdio',
  extraScripts?: Record<string, string>,
  withHttpGuard = false
): string {
  const includeWebDeps = transportType === 'web' || transportType === 'streamable-http';

  const packageData: any = {
    name: serverName,
    version: serverVersion,
    description: `MCP Server generated from OpenAPI spec for ${serverName}`,
    private: true,
    type: 'module',
    main: 'build/index.js',
    files: ['build', 'src'],
    scripts: {
      start: 'node build/index.js',
      build: 'tsc && shx chmod 755 build/index.js',
      typecheck: 'tsc --noEmit',
      prestart: 'npm run build',
    },
    engines: {
      node: includeWebDeps ? '>=22.12.0' : '>=22',
    },
    dependencies: {
      // MCP TypeScript SDK v2: serves MCP 2026-07-28 and 2025-era clients.
      '@modelcontextprotocol/server': '^2.4.0',
      // JSON Schema 2020-12 validation of tool arguments (no code generation or eval).
      '@cfworker/json-schema': '^4.1.1',
      axios: '^1.23.0',
    },
    devDependencies: {
      '@types/node': '^22.17.2',
      typescript: '^6.0.3',
      shx: '^0.4.0',
    },
  };

  // Add Hono dependencies for web-based transports
  if (includeWebDeps) {
    packageData.dependencies = {
      ...packageData.dependencies,
      hono: '^4.13.28',
      '@hono/node-server': '^2.2.0',
    };

    // Add appropriate start script based on transport type
    if (transportType === 'web') {
      packageData.scripts['start:web'] = 'node build/index.js --transport=web';
    } else if (transportType === 'streamable-http') {
      packageData.scripts['start:http'] = 'node build/index.js --transport=streamable-http';
    }
  }

  if (extraScripts) Object.assign(packageData.scripts, extraScripts);
  if (includeWebDeps && withHttpGuard) {
    packageData.dependencies['mcp-toolguard-cli'] = TOOLGUARD_VERSION;
    // Toolguard 0.2.0 declares Zod 3. Its MCP SDK supports patched Zod 4 (GHSA-mrhx-c7xc-m3w5).
    packageData.overrides = { [TOOLGUARD_PACKAGE]: { zod: '^4.6.6' } };
  }

  return JSON.stringify(packageData, null, 2);
}
