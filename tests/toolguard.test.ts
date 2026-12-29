/**
 * --toolguard: emits a mcp-toolguard policy tailored to the generated tools, plus a start:guarded
 * script. Default output must not change when the flag is off.
 *
 * Run with: npm test
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createPolicyEngine, loadPolicy } from 'mcp-toolguard-cli';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TOOLGUARD_PACKAGE,
  classifyTools,
  generateToolguardPolicy,
  supportsToolguard,
  toolguardClientConfig,
  TOOLGUARD_VERSION,
  toolguardStartScript,
} from '../src/generator/toolguard.js';
import type { McpToolDefinition } from '../src/types/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const fixture = path.join(here, 'fixtures', 'sample-api.json');
const cliEntry = path.join(repoRoot, 'bin', 'openapi-mcp-generator.js');

function tool(name: string, method: string, annotations?: McpToolDefinition['annotations']) {
  return { name, method, annotations } as McpToolDefinition;
}

const TOOLS = [
  tool('listPets', 'get', { readOnlyHint: true }),
  tool('createPet', 'post', { readOnlyHint: false, destructiveHint: false }),
  tool('updatePet', 'put', { readOnlyHint: false, destructiveHint: true }),
  tool('deletePet', 'delete', { readOnlyHint: false, destructiveHint: true }),
  tool('softDeletePet', 'delete', { readOnlyHint: false, destructiveHint: false }), // x-mcp-annotations override
  tool('noHints', 'post'),
];

/** Pull a YAML block sequence of quoted names out of the policy (keeps the test free of a YAML dep). */
function listAfter(policy: string, key: string): string[] {
  const m = new RegExp(`\\n  ${key}:((?:\\n    - "[^"]*")*| \\[\\])`).exec(policy);
  if (!m) throw new Error(`no ${key} list in policy`);
  return [...m[1].matchAll(/- "([^"]*)"/g)].map((x) => x[1]);
}

describe('toolguard policy generation', () => {
  it('classifies tools from their annotations; missing hints count as writes', () => {
    expect(classifyTools(TOOLS)).toEqual({
      readOnly: ['listPets'],
      writes: ['createPet', 'updatePet', 'deletePet', 'softDeletePet', 'noHints'],
      destructive: ['updatePet', 'deletePet', 'noHints'],
    });
  });

  it('allows exactly the generated tools and requires approval for writes', () => {
    const policy = generateToolguardPolicy(TOOLS, 'petstore', 'stdio', 3000);
    expect(listAfter(policy, 'allow')).toEqual(TOOLS.map((t) => t.name));
    const approvalSection = policy.split('\napproval:')[1] ?? '';
    expect(listAfter(approvalSection, 'tools')).toEqual([
      'createPet',
      'updatePet',
      'deletePet',
      'softDeletePet',
      'noHints',
    ]);
    expect(policy).toContain('\n  unlisted: block\n');
    expect(policy).toContain('\n  unknown: block\n');
    expect(policy).toContain('\nmode: enforce');
    expect(policy).toContain('\nversion: 1\n');
    // Destructive tools are offered as a one-line deny, commented out.
    expect(policy).toContain('# deny: ["updatePet","deletePet","noHints"]');
    // No trailing whitespace.
    expect(policy.split('\n').some((l) => / $/.test(l))).toBe(false);
  });

  it('writes empty lists for an API with no writes', () => {
    const policy = generateToolguardPolicy([TOOLS[0]], 'ro', 'stdio', 3000);
    expect(listAfter(policy, 'tools')).toEqual([]);
    expect(policy).toContain('  tools: []');
  });

  it('quotes tool names so YAML never misreads them', () => {
    const policy = generateToolguardPolicy(
      [tool('yes', 'get', { readOnlyHint: true })],
      'x',
      'stdio',
      3000
    );
    expect(policy).toContain('    - "yes"');
  });

  it('launches HTTP guards in process and keeps credentials out of client arguments', () => {
    for (const transport of ['streamable-http', 'web']) {
      const client = toolguardClientConfig('petstore', transport, repoRoot);
      expect(client).toEqual({
        command: 'node',
        args: [path.join(repoRoot, 'build', 'start-guarded.js')],
      });
      const policy = generateToolguardPolicy(TOOLS, 'petstore', transport, 3000, { bearer: true });
      expect(policy).toContain('start-guarded.js');
      expect(policy).not.toContain('--header');
      expect(policy).not.toContain('Bearer ');
      expect(toolguardStartScript('petstore', transport)).toBe('node build/start-guarded.js');
    }
    expect(toolguardStartScript('petstore', 'stdio')).toMatch(/^npm run build && npx -y /);
  });

  it('documents transport-specific limits in the policy header', () => {
    const stdio = generateToolguardPolicy([], 'petstore', 'stdio', 3000);
    expect(stdio).toContain('Run npm run build first');
    expect(stdio).toContain('loads .env from its working directory');
    expect(stdio).toContain('"env" object');
    const http = generateToolguardPolicy([], 'petstore', 'streamable-http', 3000);
    expect(http).toContain('npm run build && npm run start:http');
    expect(http).toContain("connects to the server's\n# own port directly skips it");
    expect(http).toContain('Use --inbound-auth bearer');
    expect(http).not.toContain('loads .env');
  });

  it('does not support the Cloudflare Worker target', () => {
    expect(supportsToolguard(undefined)).toBe(true);
    expect(supportsToolguard('stdio')).toBe(true);
    expect(supportsToolguard('web')).toBe(true);
    expect(supportsToolguard('streamable-http')).toBe(true);
    expect(supportsToolguard('cloudflare-worker')).toBe(false);
  });
});

describe('--toolguard CLI', () => {
  let workdir: string;

  beforeAll(() => {
    // dist/ is built once by tests/global-setup.ts.
    workdir = fs.mkdtempSync(path.join(repoRoot, '.test-tmp-'));
  });

  afterAll(() => {
    if (workdir && fs.existsSync(workdir)) fs.rmSync(workdir, { recursive: true, force: true });
  });

  function generate(outDir: string, extraArgs: string[]): string {
    return execFileSync(
      'node',
      [cliEntry, '--input', fixture, '--output', outDir, '--force', ...extraArgs],
      { cwd: repoRoot, encoding: 'utf8', stdio: 'pipe' }
    );
  }

  it('default output is unchanged: no policy, no start:guarded', () => {
    const out = path.join(workdir, 'plain');
    generate(out, []);
    expect(fs.existsSync(path.join(out, 'toolguard.yaml'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    expect(pkg.scripts['start:guarded']).toBeUndefined();
  });

  it('prints the MCP client config with absolute paths', () => {
    const out = path.join(workdir, 'printed');
    const res = spawnSync(
      'node',
      [cliEntry, '--input', fixture, '--output', out, '--force', '--toolguard'],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    expect(res.status).toBe(0);
    const line = res.stderr.split('\n').find((l) => l.includes('MCP client config')) ?? '';
    const { args } = JSON.parse(line.slice(line.indexOf('{')));
    expect(args).toContain(path.join(path.resolve(out), 'toolguard.yaml'));
    expect(args).toContain(path.join(path.resolve(out), 'build', 'index.js'));
    expect(args).not.toContain('toolguard.yaml');
  });

  it('stdio: writes toolguard.yaml for the spec tools and a start:guarded script', () => {
    const out = path.join(workdir, 'stdio');
    generate(out, ['--toolguard']);
    const policy = fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8');
    // sample-api.json: GET /items, GET /items/{id}, POST /items.
    expect(listAfter(policy, 'allow').sort()).toEqual(['createItem', 'getItemById', 'listItems']);
    expect(listAfter(policy, 'tools')).toEqual(['createItem']);
    const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    expect(pkg.scripts['start:guarded']).toBe(
      `npm run build && npx -y ${TOOLGUARD_PACKAGE} run --policy toolguard.yaml --server-id sample-api -- node build/index.js`
    );
    // The generator adds no dependency for this.
    expect(JSON.stringify(pkg.dependencies)).not.toContain('toolguard');
  });

  it('respects tool filters: excluded operations are not allowed', () => {
    const out = path.join(workdir, 'filtered');
    generate(out, ['--toolguard', '--exclude-operations', 'createItem']);
    const policy = fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8');
    expect(listAfter(policy, 'allow').sort()).toEqual(['getItemById', 'listItems']);
    expect(listAfter(policy, 'tools')).toEqual([]);
  });

  it('denies every definition and call if filtering removes all tools', () => {
    const out = path.join(workdir, 'empty');
    generate(out, ['--toolguard', '--exclude-operations', 'createItem,getItemById,listItems']);
    const { policy } = loadPolicy(path.join(out, 'toolguard.yaml'));
    const engine = createPolicyEngine(policy);
    const name = 'newWriteTool';
    const listed = engine.evaluate({ kind: 'tool_definition', tool: { name } }, []);
    expect(listed.action).toBe('block');
    const call = engine.evaluate(
      { kind: 'tool_call', requestId: 1, toolName: name, arguments: {} },
      [],
      { knownTool: true }
    );
    expect(call.action).toBe('block');
  });

  function guard(out: string, env: Record<string, string>) {
    return spawnSync(process.execPath, [path.join(out, 'build/start-guarded.js')], {
      cwd: workdir,
      encoding: 'utf8',
      env,
    });
  }

  function buildGuard(name: string, options: string[]) {
    const out = path.join(workdir, name);
    generate(out, ['--toolguard', ...options]);
    const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    expect(pkg.scripts['start:guarded']).toBe('node build/start-guarded.js');
    execFileSync(process.execPath, [
      path.join(repoRoot, 'node_modules/typescript/bin/tsc'),
      '-p',
      out,
    ]);
    expect(pkg.dependencies['mcp-toolguard-cli']).toBe(TOOLGUARD_VERSION);
    expect(pkg.overrides).toEqual({ [TOOLGUARD_PACKAGE]: { zod: '^4.6.6' } });
    // Compile against the real library, then observe the in-memory call from a separate cwd.
    const mock = path.join(out, 'node_modules/mcp-toolguard-cli');
    fs.mkdirSync(mock, { recursive: true });
    fs.writeFileSync(
      path.join(mock, 'package.json'),
      JSON.stringify({ type: 'module', exports: './index.js' })
    );
    fs.writeFileSync(
      path.join(mock, 'index.js'),
      `
      import { realpathSync } from 'node:fs';
      import assert from 'node:assert/strict';
      export async function runCli(args, io) {
        assert.deepEqual(process.argv.slice(2), []);
        assert.equal(realpathSync(io.cwd), realpathSync(${JSON.stringify(out)}));
        io.stdout.write(JSON.stringify(args));
        return 0;
      }
    `
    );
    return out;
  }

  it('uses the HTTP server port and token precedence, including .env and rotation', () => {
    const out = buildGuard('http', ['--transport', 'streamable-http', '--inbound-auth', 'bearer']);
    expect(guard(out, {}).stderr).toContain('Set MCP_AUTH_TOKEN');
    expect(guard(out, { MCP_AUTH_TOKEN: 'single' }).stdout).toContain('http://localhost:3000/mcp');
    fs.writeFileSync(path.join(out, '.env'), 'PORT=4010\nMCP_AUTH_TOKEN=single\n');
    const fromFile = JSON.parse(guard(out, {}).stdout);
    expect(fromFile.slice(-4)).toEqual([
      '--url',
      'http://localhost:4010/mcp',
      '--header',
      'Authorization: Bearer single',
    ]);
    for (const tokens of ['new,old', ' new , old', ',new', ' , ,new', '*']) {
      const run = guard(out, { PORT: '4123', MCP_AUTH_TOKENS: tokens });
      expect(run.status, run.stderr).toBe(0);
      const args = JSON.parse(run.stdout);
      expect(args.slice(0, 5)).toEqual([
        'run',
        '--policy',
        'toolguard.yaml',
        '--server-id',
        'sample-api',
      ]);
      expect(args.slice(-6)).toEqual([
        '--transport',
        'http',
        '--url',
        'http://localhost:4123/mcp',
        '--header',
        'Authorization: Bearer ' + (tokens === '*' ? '*' : 'new'),
      ]);
    }
  });

  it('keeps an explicit port ahead of PORT for SSE', () => {
    const out = buildGuard('sse', ['--transport', 'web', '--port', '4567']);
    const args = JSON.parse(guard(out, { PORT: '4010' }).stdout);
    expect(args.slice(-4)).toEqual(['--transport', 'sse', '--url', 'http://localhost:4567/sse']);
  });

  it('requires the bound port for --port 0 and rejects invalid values', () => {
    const out = buildGuard('ephemeral', ['--transport', 'streamable-http', '--port', '0']);
    const policy = fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8');
    expect(policy).toContain('Set TOOLGUARD_PORT');
    for (const port of ['', '0', '65536', 'invalid']) {
      const run = guard(out, { PORT: '3000', TOOLGUARD_PORT: port });
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain('Set TOOLGUARD_PORT');
    }
    expect(guard(out, { TOOLGUARD_PORT: '43123' }).stdout).toContain('http://localhost:43123/mcp');
  });

  it.each([
    ['streamable-http', 'streamable-http', []],
    ['web', 'web', []],
    ['web', 'web', ['--generate-lib', '--toolguard']],
    ['streamable-http', 'stdio', ['--toolguard']],
    ['web', 'cloudflare-worker', []],
  ] as const)(
    'excludes obsolete HTTP sources when regenerating %s as %s with %j',
    (from, to, flags) => {
      const out = fs.mkdtempSync(path.join(workdir, 'regenerate-'));
      const guarded = ['--transport', from, '--toolguard'];
      generate(out, guarded);
      const launcher = path.join(out, 'src/start-guarded.ts');
      fs.appendFileSync(launcher, '\n// Local customization\n');
      const original = fs.readFileSync(launcher, 'utf8');
      const policy = fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8');
      generate(out, ['--transport', to, ...flags]);
      const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
      expect(pkg.dependencies['mcp-toolguard-cli']).toBeUndefined();
      expect(fs.readFileSync(launcher, 'utf8')).toBe(original);
      if (to !== 'stdio') {
        expect(fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8')).toBe(policy);
      }

      // The repo itself installs Toolguard, which can hide a missing dependency during compilation.
      const config = execFileSync(
        process.execPath,
        [path.join(repoRoot, 'node_modules/typescript/bin/tsc'), '--showConfig', '-p', out],
        { encoding: 'utf8' }
      );
      const files: string[] = JSON.parse(config).files;
      expect(files).toContain('./src/index.ts');
      expect(files).not.toContain('./src/start-guarded.ts');
      if (from !== to) {
        expect(files).not.toContain('./src/streamable-http.ts');
        expect(files).not.toContain('./src/web-server.ts');
      }
    }
  );

  it('--force without --toolguard keeps an existing toolguard.yaml but warns it may be stale', () => {
    const out = path.join(workdir, 'stale');
    generate(out, ['--toolguard']);
    const before = fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8');
    const res = spawnSync('node', [cliEntry, '--input', fixture, '--output', out, '--force'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('is from an earlier --toolguard run and was not regenerated');
    expect(fs.readFileSync(path.join(out, 'toolguard.yaml'), 'utf8')).toBe(before);
    // A fresh run with --toolguard does not warn.
    const again = spawnSync(
      'node',
      [cliEntry, '--input', fixture, '--output', out, '--force', '--toolguard'],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    expect(again.status).toBe(0);
    expect(again.stderr).not.toContain('earlier --toolguard run');
  });

  it('--generate-lib: warns and writes no policy or start:guarded', () => {
    const out = path.join(workdir, 'lib');
    const res = spawnSync(
      'node',
      [cliEntry, '--input', fixture, '--output', out, '--force', '--generate-lib', '--toolguard'],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('--toolguard is not supported with --generate-lib');
    expect(fs.existsSync(path.join(out, 'toolguard.yaml'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    expect(pkg.scripts['start:guarded']).toBeUndefined();
  });

  it('cloudflare-worker: warns and writes no policy', () => {
    const out = path.join(workdir, 'worker');
    const realSpec = path.join(here, 'fixtures', 'real-petstore.json');
    const res = spawnSync(
      'node',
      [
        cliEntry,
        '--input',
        realSpec,
        '--output',
        out,
        '--force',
        '--transport',
        'cloudflare-worker',
        '--toolguard',
      ],
      { cwd: repoRoot, encoding: 'utf8' }
    );
    expect(res.status).toBe(0);
    expect(res.stderr).toContain('--toolguard is not supported with --transport cloudflare-worker');
    expect(fs.existsSync(path.join(out, 'toolguard.yaml'))).toBe(false);
  });
});
