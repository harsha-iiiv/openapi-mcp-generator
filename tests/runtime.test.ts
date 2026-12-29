/**
 * Runtime behavior of generated servers, exercised end to end with the official
 * MCP clients of both protocol eras (SDK v1 for 2025-era, SDK v2 pinned to
 * 2026-07-28) against a stdio Node server and an in-process Cloudflare Worker.
 * A local mock upstream API records every request it receives.
 *
 * Run with: npm test
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { type AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  Client as ModernClient,
  StreamableHTTPClientTransport as ModernHttpTransport,
} from '@modelcontextprotocol/client';
import { StdioClientTransport as ModernStdioTransport } from '@modelcontextprotocol/client/stdio';
import type { OpenAPIV3 } from 'openapi-types';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const cliEntry = path.join(repoRoot, 'bin', 'openapi-mcp-generator.js');
const tscEntry = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

// --- mock upstream ------------------------------------------------------------

interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: http.IncomingHttpHeaders;
  rawBody: string;
  body: unknown;
  disconnected?: boolean;
}

interface Upstream {
  url: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
}

/** Echoes every request as JSON (or as an array/text for a few special paths). */
function startUpstream(): Promise<Upstream> {
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      let body: unknown = undefined;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        body = raw;
      }
      const record: RecordedRequest = {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        headers: req.headers,
        rawBody: raw,
        body,
      };
      requests.push(record);
      const echo = { method: record.method, path: record.path, query: record.query, body };
      if (url.pathname.startsWith('/slow')) {
        res.write('partial');
        const timer = setTimeout(() => res.end(), 5000);
        res.on('close', () => {
          clearTimeout(timer);
          record.disconnected = !res.writableEnded;
        });
      } else if (url.pathname.startsWith('/oversized')) {
        // A chunked response whose character count fits, but byte count exceeds the limit.
        res.write('é'.repeat(100));
        res.end('é'.repeat(100));
      } else if (url.pathname.startsWith('/private/')) {
        res.writeHead(403);
        res.end('canary-error-body');
      } else if (url.pathname === '/vendor') {
        res.writeHead(200, { 'content-type': 'Application/Vnd.Api+JSON; charset=utf-8' });
        res.end(JSON.stringify(echo));
      } else if (url.pathname === '/legacy-json') {
        res.writeHead(200, { 'content-type': 'Text/JSON; charset=utf-8' });
        res.end(JSON.stringify(echo));
      } else if (url.pathname.startsWith('/text')) {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('plain text');
      } else if (url.pathname.startsWith('/list')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify([echo]));
      } else {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(echo));
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise<void>((r) => server.close(() => r())),
      });
    })
  );
}

/** A small API that exercises validation, schema fidelity and response handling. */
function featureSpec(upstream: string): OpenAPIV3.Document {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Feature Matrix',
      version: '1.0.0',
      description: '  Manage the pets of a small shop.\n\nIDs are integers.  ',
    },
    servers: [{ url: upstream }],
    paths: {
      '/pets/{petId}': {
        get: {
          operationId: 'getPet',
          summary: 'Get a pet',
          parameters: [
            { name: 'petId', in: 'path', required: true, schema: { type: 'integer' } },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['available', 'pending', 'sold'] },
            },
            {
              name: 'limit',
              in: 'query',
              schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
            },
          ],
          responses: { '200': { description: 'ok' } },
        },
        delete: {
          operationId: 'deletePet',
          summary: '  Delete a pet  ',
          'x-mcp-title': 'Remove pet',
          'x-mcp-annotations': { destructiveHint: false },
          parameters: [{ name: 'petId', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '204': { description: 'deleted' } },
        } as OpenAPIV3.OperationObject,
      },
      '/pets': {
        post: {
          operationId: 'createPet',
          summary: 'Create a pet',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['id', 'name'],
                  properties: {
                    id: { type: 'integer', readOnly: true },
                    name: { type: 'string', minLength: 1, example: 'Rex' },
                    age: { type: 'integer', minimum: 0 },
                    details: {
                      nullable: true,
                      allOf: [{ type: 'object', properties: { breed: { type: 'string' } } }],
                    },
                    owner: {
                      type: 'object',
                      properties: { email: { type: 'string', format: 'email' } },
                    },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  } as OpenAPIV3.Document;
}

// --- harness ------------------------------------------------------------------

interface CallResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: unknown;
}

interface AnyClient {
  label: string;
  callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<CallResult>;
  listTools(): Promise<{ tools: any[] }>;
  instructions(): string | undefined;
  close(): Promise<void>;
}

function wrap(label: string, client: Client | ModernClient): AnyClient {
  return {
    label,
    callTool: (name, args, signal) => {
      const params = { name, arguments: args };
      return (
        client instanceof Client
          ? client.callTool(params, undefined, { signal })
          : client.callTool(params, { signal })
      ) as Promise<CallResult>;
    },
    listTools: () => client.listTools() as Promise<{ tools: any[] }>,
    instructions: () => client.getInstructions(),
    close: () => client.close(),
  };
}

function writeSpec(dir: string, spec: OpenAPIV3.Document): string {
  const specPath = path.join(dir, `${spec.info.title.replace(/\W+/g, '-')}.json`);
  fs.writeFileSync(specPath, JSON.stringify(spec, null, 2));
  return specPath;
}

function generate(specPath: string, outDir: string, args: string[] = []): void {
  execFileSync('node', [cliEntry, '--input', specPath, '--output', outDir, '--force', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

/** Generates and starts every target for a spec, connecting a client of each era to each. */
async function connectAll(
  workdir: string,
  name: string,
  spec: OpenAPIV3.Document,
  options: {
    args?: string[];
    env?: Record<string, string>;
    onLog?: (label: string, data: Buffer) => void;
  } = {}
): Promise<AnyClient[]> {
  const specPath = writeSpec(workdir, spec);
  const env = options.env ?? {};

  const nodeDir = path.join(workdir, `${name}-node`);
  generate(specPath, nodeDir, options.args);
  execFileSync('node', [tscEntry, '-p', path.join(nodeDir, 'tsconfig.json')], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  const stdioParams = {
    command: 'node',
    args: [path.join(nodeDir, 'build', 'index.js')],
    cwd: nodeDir,
    stderr: 'pipe' as const,
    env: { ...getDefaultEnvironment(), ...env },
  };
  const nodeLegacy = new Client({ name: 'runtime-test', version: '1.0.0' });
  const transport = new StdioClientTransport(stdioParams);
  transport.stderr?.on('data', (data) => options.onLog?.('node/2025', data));
  await nodeLegacy.connect(transport);
  const nodeModern = new ModernClient(
    { name: 'runtime-test', version: '1.0.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } }
  );
  const modernTransport = new ModernStdioTransport(stdioParams);
  modernTransport.stderr?.on('data', (data) => options.onLog?.('node/2026-07-28', data));
  await nodeModern.connect(modernTransport);

  const workerDir = path.join(workdir, `${name}-worker`);
  generate(specPath, workerDir, ['--transport', 'cloudflare-worker', ...(options.args ?? [])]);
  const worker = (await import(pathToFileURL(path.join(workerDir, 'src', 'index.ts')).href))
    .default as { fetch(request: Request, env: Record<string, string>): Promise<Response> };
  const workerFetch = (url: string | URL, init?: RequestInit) =>
    worker.fetch(new Request(url, init), env);
  const workerLegacy = new Client({ name: 'runtime-test', version: '1.0.0' });
  await workerLegacy.connect(
    new StreamableHTTPClientTransport(new URL('https://worker.test/mcp'), { fetch: workerFetch })
  );
  const workerModern = new ModernClient(
    { name: 'runtime-test', version: '1.0.0' },
    { versionNegotiation: { mode: { pin: '2026-07-28' } } }
  );
  await workerModern.connect(
    new ModernHttpTransport(new URL('https://worker.test/mcp'), { fetch: workerFetch })
  );
  expect(nodeModern.getProtocolEra()).toBe('modern');
  expect(workerModern.getProtocolEra()).toBe('modern');

  return [
    wrap('node/2025', nodeLegacy),
    wrap('node/2026-07-28', nodeModern),
    wrap('worker/2025', workerLegacy),
    wrap('worker/2026-07-28', workerModern),
  ];
}

const textOf = (result: CallResult) => result.content.map((c) => c.text ?? '').join('\n');

// --- shared state ---------------------------------------------------------------

let upstream: Upstream;
let workdir: string;

beforeAll(async () => {
  upstream = await startUpstream();
  workdir = fs.mkdtempSync(path.join(repoRoot, '.test-tmp-runtime-'));
});

afterAll(async () => {
  await upstream?.close();
  if (workdir && fs.existsSync(workdir)) fs.rmSync(workdir, { recursive: true, force: true });
});

// --- argument validation ----------------------------------------------------------

describe('spec-correct errors', () => {
  let clients: AnyClient[] = [];

  beforeAll(async () => {
    clients = await connectAll(workdir, 'errors', featureSpec(upstream.url));
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it('answers an unknown tool with JSON-RPC -32602, not a tool result', async () => {
    for (const client of clients) {
      const error = await client.callTool('noSuchTool', {}).then(
        () => undefined,
        (e: unknown) => e as { code?: number; message?: string }
      );
      expect(error, client.label).toBeDefined();
      expect(error?.code, client.label).toBe(-32602);
      expect(error?.message, client.label).toContain('Unknown tool: noSuchTool');
    }
  });

  it('keeps invalid arguments as tool execution errors (isError)', async () => {
    for (const client of clients) {
      const result = await client.callTool('getPet', { petId: 'x' });
      expect(result.isError, client.label).toBe(true);
    }
  });
});

describe('input schema fidelity seen by clients', () => {
  let clients: AnyClient[] = [];

  beforeAll(async () => {
    clients = await connectAll(workdir, 'fidelity', featureSpec(upstream.url));
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it('applies nullable only to an explicit local type, preserving allOf constraints', async () => {
    for (const client of clients) {
      const args = { requestBody: { name: 'Rex', details: { breed: 'poodle' } } };
      expect((await client.callTool('createPet', args)).isError, client.label).toBeFalsy();
      const invalid = await client.callTool('createPet', {
        requestBody: { name: 'Rex', details: null },
      });
      expect(invalid.isError, client.label).toBe(true);
    }
  });

  it('lists integer types, examples and request bodies without readOnly properties', async () => {
    for (const client of clients) {
      const { tools } = await client.listTools();
      const getPet = tools.find((t) => t.name === 'getPet');
      expect(getPet.inputSchema.properties.petId.type, client.label).toBe('integer');
      expect(getPet.inputSchema.properties.limit, client.label).toMatchObject({
        type: 'integer',
        minimum: 1,
        maximum: 100,
      });
      const body = tools.find((t) => t.name === 'createPet').inputSchema.properties.requestBody;
      expect(body.properties.id, client.label).toBeUndefined();
      expect(body.required, client.label).toEqual(['name']);
      expect(body.properties.name.examples, client.label).toEqual(['Rex']);
    }
  });

  it('sends the trimmed info.description as server instructions', async () => {
    for (const client of clients) {
      expect(client.instructions(), client.label).toBe(
        'Manage the pets of a small shop.\n\nIDs are integers.'
      );
    }
  });

  it('lists titles and method-derived annotations, with x-mcp overrides', async () => {
    for (const client of clients) {
      const { tools } = await client.listTools();
      const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
      expect(byName.getPet.title, client.label).toBe('Get a pet');
      expect(byName.getPet.annotations, client.label).toEqual({
        readOnlyHint: true,
        openWorldHint: true,
      });
      expect(byName.createPet.annotations, client.label).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      });
      expect(byName.deletePet.title, client.label).toBe('Remove pet');
      expect(byName.deletePet.annotations, client.label).toEqual({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      });
    }
  });

  it('enforces integer and range constraints', async () => {
    for (const client of clients) {
      const fractional = await client.callTool('getPet', { petId: 1.5 });
      expect(fractional.isError, client.label).toBe(true);
      expect(textOf(fractional), client.label).toContain('Expected "integer"');
      const outOfRange = await client.callTool('getPet', { petId: 1, limit: 0 });
      expect(outOfRange.isError, client.label).toBe(true);
      expect(textOf(outOfRange), client.label).toContain('/limit:');
    }
  });
});

describe('request body encoding', () => {
  const cases = [
    { name: 'vendorObject', media: 'application/vnd.api+json', value: { x: 1 } },
    { name: 'vendorString', media: 'application/vnd.api+json', value: 'hello' },
    { name: 'legacyString', media: 'text/json', value: 'hello' },
    { name: 'legacyObject', media: 'Text/JSON; charset=utf-8', value: { x: 1 } },
    { name: 'legacySequence', media: 'text/json-seq', value: '\u001e1\n', raw: true },
    { name: 'mixedCase', media: 'Application/JSON', value: 'true' },
    { name: 'rawDocument', media: 'application/json', value: '{"x":1}', noSchema: true, raw: true },
    {
      name: 'rawVendor',
      media: 'application/vnd.api+json',
      value: '[1,2]',
      noSchema: true,
      raw: true,
    },
    { name: 'rawText', media: 'application/json', value: 'hello', noSchema: true },
    { name: 'typedText', media: 'application/json', value: '{"x":1}' },
    { name: 'vendorBoolean', media: 'application/problem+json', value: false },
    { name: 'parameterized', media: 'application/json; charset=utf-8', value: 42 },
    { name: 'sequence', media: 'Application/JSON-SEQ', value: '\u001e1\n', raw: true },
    { name: 'lowerSequence', media: 'application/json-seq', value: '\u001e1\n', raw: true },
    { name: 'ndjson', media: 'application/x-ndjson', value: '1\n2\n', raw: true },
  ];
  let clients: AnyClient[] = [];

  beforeAll(async () => {
    const spec: OpenAPIV3.Document = {
      openapi: '3.0.3',
      info: { title: 'Request media types', version: '1' },
      servers: [{ url: upstream.url }],
      paths: {},
    };
    for (const { name, media, value, noSchema } of cases) {
      const schema: OpenAPIV3.SchemaObject =
        typeof value === 'object'
          ? { type: 'object' }
          : { type: typeof value as 'string' | 'number' | 'boolean' };
      spec.paths['/' + name] = {
        post: {
          operationId: name,
          requestBody: { required: true, content: { [media]: noSchema ? {} : { schema } } },
          responses: { '200': { description: 'ok' } },
        },
      };
    }
    clients = await connectAll(workdir, 'media', spec);
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it.each(cases)('sends the expected bytes for $name', async ({ name, media, value, raw }) => {
    for (const client of clients) {
      const before = upstream.requests.length;
      const result = await client.callTool(name, { requestBody: value });
      expect(result.isError ?? false, client.label).toBe(false);
      const seen = upstream.requests[before];
      expect(seen.headers['content-type'], client.label).toBe(media);
      expect(seen.rawBody, client.label).toBe(raw ? value : JSON.stringify(value));
    }
  });
});

describe('argument validation with JSON Schema (no eval)', () => {
  let clients: AnyClient[] = [];

  beforeAll(async () => {
    clients = await connectAll(workdir, 'validation', featureSpec(upstream.url));
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it('passes valid arguments through unchanged and injects no defaults', async () => {
    for (const client of clients) {
      const before = upstream.requests.length;
      const result = await client.callTool('getPet', { petId: 7, status: 'sold' });
      expect(result.isError ?? false, client.label).toBe(false);
      const seen = upstream.requests.slice(before);
      expect(seen.length, client.label).toBe(1);
      expect(seen[0].path).toBe('/pets/7');
      // The schema default (limit: 20) is documentation, not a value to send.
      expect(seen[0].query, client.label).toEqual({ status: 'sold' });
    }
  });

  it('rejects invalid arguments as a readable tool error without calling the API', async () => {
    for (const client of clients) {
      const before = upstream.requests.length;
      const result = await client.callTool('getPet', { petId: 'seven', status: 'lost' });
      expect(result.isError, client.label).toBe(true);
      const text = textOf(result);
      expect(text, client.label).toMatch(/^Invalid arguments for tool 'getPet': /);
      expect(text, client.label).toContain('/petId: Instance type "string" is invalid.');
      expect(text, client.label).toContain('/status: Instance does not match any of');
      // All errors are reported, joined with "; ", without redundant summaries.
      expect(text.split('; ').length, client.label).toBe(2);
      expect(upstream.requests.length, client.label).toBe(before);
    }
  });

  it('reports missing required arguments and nested request-body errors by location', async () => {
    for (const client of clients) {
      const missing = await client.callTool('getPet', {});
      expect(missing.isError, client.label).toBe(true);
      expect(textOf(missing), client.label).toContain(
        '(root): Instance does not have required property "petId".'
      );

      const nested = await client.callTool('createPet', {
        requestBody: { name: 'Rex', owner: { email: 'not-an-email' } },
      });
      expect(nested.isError, client.label).toBe(true);
      expect(textOf(nested), client.label).toContain(
        '/requestBody/owner/email: String does not match format "email".'
      );

      const ok = await client.callTool('createPet', {
        requestBody: { name: 'Rex', owner: { email: 'rex@example.com' } },
      });
      expect(ok.isError ?? false, client.label).toBe(false);
      expect(upstream.requests.at(-1)?.body, client.label).toEqual({
        name: 'Rex',
        owner: { email: 'rex@example.com' },
      });
    }
  });
});

// --- exclusive bound messages -------------------------------------------------------

/** One operation whose integer query parameter has exclusive bounds (1, 10). */
function boundsSpec(upstream: string, openapi: '3.0.3' | '3.1.0'): OpenAPIV3.Document {
  const schema =
    openapi === '3.0.3'
      ? // OpenAPI 3.0 boolean form, converted to numeric JSON Schema bounds.
        { type: 'integer', minimum: 1, exclusiveMinimum: true, maximum: 10, exclusiveMaximum: true }
      : // OpenAPI 3.1 (JSON Schema) numeric form.
        { type: 'integer', exclusiveMinimum: 1, exclusiveMaximum: 10 };
  return {
    openapi,
    info: { title: `Exclusive Bounds ${openapi}`, version: '1.0.0' },
    servers: [{ url: upstream }],
    paths: {
      '/bounds': {
        get: {
          operationId: 'checkBounds',
          parameters: [{ name: 'count', in: 'query', required: true, schema }],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  } as unknown as OpenAPIV3.Document;
}

describe('exclusive bound messages', () => {
  let clients: AnyClient[] = [];

  beforeAll(async () => {
    clients = [
      ...(await connectAll(workdir, 'bounds-30', boundsSpec(upstream.url, '3.0.3'))),
      ...(await connectAll(workdir, 'bounds-31', boundsSpec(upstream.url, '3.1.0'))),
    ];
  }, 240_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it('says "must be greater/less than N" for a value equal to an exclusive bound', async () => {
    expect(clients).toHaveLength(8);
    for (const [index, client] of clients.entries()) {
      const label = `${index < 4 ? '3.0' : '3.1'} ${client.label}`;
      const before = upstream.requests.length;

      const atMinimum = await client.callTool('checkBounds', { count: 1 });
      expect(atMinimum.isError, label).toBe(true);
      expect(textOf(atMinimum), label).toBe(
        "Invalid arguments for tool 'checkBounds': /count: must be greater than 1."
      );

      const atMaximum = await client.callTool('checkBounds', { count: 10 });
      expect(atMaximum.isError, label).toBe(true);
      expect(textOf(atMaximum), label).toBe(
        "Invalid arguments for tool 'checkBounds': /count: must be less than 10."
      );
      expect(upstream.requests.length, label).toBe(before);

      const inside = await client.callTool('checkBounds', { count: 5 });
      expect(inside.isError ?? false, label).toBe(false);
      expect(upstream.requests.at(-1)?.query, label).toEqual({ count: '5' });
    }
  });
});

// --- lean generated Node projects --------------------------------------------------

describe('lean generated Node projects', () => {
  let nodeDir: string;

  beforeAll(() => {
    const specPath = writeSpec(workdir, {
      ...featureSpec(upstream.url),
      info: { title: 'Lean', version: '1.0.0' },
    });
    nodeDir = path.join(workdir, 'lean-node');
    // Bake an unreachable base URL so the test can tell where API_BASE_URL came from.
    generate(specPath, nodeDir, ['--base-url', 'http://127.0.0.1:9']);
    execFileSync('node', [tscEntry, '-p', path.join(nodeDir, 'tsconfig.json')], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    fs.writeFileSync(path.join(nodeDir, '.env'), `API_BASE_URL=${upstream.url}\n`);
  }, 60_000);

  const connect = async (env: Record<string, string>) => {
    const client = new Client({ name: 'lean-test', version: '1.0.0' });
    await client.connect(
      new StdioClientTransport({
        command: 'node',
        args: [path.join(nodeDir, 'build', 'index.js')],
        cwd: nodeDir,
        stderr: 'pipe',
        env: { ...getDefaultEnvironment(), ...env },
      })
    );
    return client;
  };

  it('loads .env with the built-in loader, without overriding the environment', async () => {
    const fromFile = await connect({});
    const ok = (await fromFile.callTool({ name: 'getPet', arguments: { petId: 3 } })) as CallResult;
    expect(ok.isError ?? false).toBe(false);
    expect(upstream.requests.at(-1)?.path).toBe('/pets/3');
    await fromFile.close();

    const fromEnv = await connect({ API_BASE_URL: 'http://127.0.0.1:9' });
    const refused = (await fromEnv.callTool({
      name: 'getPet',
      arguments: { petId: 4 },
    })) as CallResult;
    expect(refused.isError).toBe(true);
    await fromEnv.close();
  }, 60_000);

  it('ships no dotenv, uuid, ESLint or Jest leftovers', () => {
    expect(fs.existsSync(path.join(nodeDir, '.eslintrc.json'))).toBe(false);
    expect(fs.existsSync(path.join(nodeDir, 'jest.config.js'))).toBe(false);
    const pkg = JSON.parse(fs.readFileSync(path.join(nodeDir, 'package.json'), 'utf8'));
    for (const dep of ['dotenv', 'uuid', '@types/uuid', 'zod', 'json-schema-to-zod']) {
      expect(pkg.dependencies[dep] ?? pkg.devDependencies[dep], dep).toBeUndefined();
    }
    const tsconfig = JSON.parse(fs.readFileSync(path.join(nodeDir, 'tsconfig.json'), 'utf8'));
    // Both are required by TypeScript 6 (which compiled this project above).
    expect(tsconfig.compilerOptions.types).toEqual(['node']);
    expect(tsconfig.compilerOptions.rootDir).toBe('./src');
    expect(pkg.devDependencies.typescript).toBe('^6.0.3');
    const index = fs.readFileSync(path.join(nodeDir, 'src', 'index.ts'), 'utf8');
    expect(index).toContain("if (existsSync('.env')) process.loadEnvFile('.env');");
    expect(index).not.toMatch(/from ['"]dotenv['"]/);
  });
});

// --- per-operation and per-path servers (#73) -------------------------------------

describe('per-operation and per-path servers (#73)', () => {
  let clients: AnyClient[] = [];

  const serversSpec = (): OpenAPIV3.Document =>
    ({
      openapi: '3.0.3',
      info: { title: 'Servers Matrix', version: '1.0.0' },
      servers: [{ url: `${upstream.url}/root` }],
      paths: {
        '/default': {
          get: { operationId: 'useRoot', responses: { '200': { description: 'ok' } } },
        },
        '/rooted': {
          servers: [{ url: '/other' }],
          get: { operationId: 'useRootedServer', responses: { '200': { description: 'ok' } } },
        },
        '/relative': {
          servers: [{ url: 'path-level' }],
          get: { operationId: 'usePathServer', responses: { '200': { description: 'ok' } } },
          post: {
            operationId: 'useOperationServer',
            servers: [
              {
                url: `${upstream.url}/{area}/v{version}`,
                variables: {
                  area: { default: 'abs' },
                  version: { default: '9', enum: ['8', '9'] },
                },
              },
            ],
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    }) as OpenAPIV3.Document;

  beforeAll(async () => {
    // API_BASE_URL overrides the root server; relative servers resolve against it,
    // absolute operation servers ignore it.
    clients = await connectAll(workdir, 'servers', serversSpec(), {
      env: { API_BASE_URL: `${upstream.url}/env` },
    });
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it('omits instructions when the spec has no description', () => {
    for (const client of clients) expect(client.instructions(), client.label).toBeUndefined();
  });

  it('routes each operation to its operation, path-item or base server', async () => {
    for (const client of clients) {
      await client.callTool('useRoot', {});
      expect(upstream.requests.at(-1)?.path, client.label).toBe('/env/default');
      await client.callTool('useRootedServer', {});
      expect(upstream.requests.at(-1)?.path, client.label).toBe('/other/rooted');
      await client.callTool('usePathServer', {});
      expect(upstream.requests.at(-1)?.path, client.label).toBe('/env/path-level/relative');
      const result = await client.callTool('useOperationServer', {});
      expect(result.isError ?? false, client.label).toBe(false);
      expect(upstream.requests.at(-1)?.path, client.label).toBe('/abs/v9/relative');
    }
  });
});

// --- structured output -------------------------------------------------------------

describe('structured output', () => {
  const echoSchema = {
    type: 'object',
    required: ['method', 'path'],
    properties: {
      method: { type: 'string', enum: ['GET'] },
      path: { type: 'string' },
      query: { type: 'object' },
      secret: { type: 'string', writeOnly: true },
    },
  };
  const json = (schema: object, media = 'application/json') => ({
    '200': { description: 'ok', content: { [media]: { schema } } },
  });
  const outputSpec = (): OpenAPIV3.Document =>
    ({
      openapi: '3.0.3',
      info: { title: 'Output Matrix', version: '1.0.0' },
      servers: [{ url: upstream.url }],
      paths: {
        '/objects/{id}': {
          get: {
            operationId: 'getObject',
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            responses: json({ ...echoSchema, required: ['method', 'path', 'secret'] }),
          },
        },
        '/vendor': {
          get: {
            operationId: 'getVendor',
            responses: json(echoSchema, 'application/vnd.api+json'),
          },
        },
        '/legacy-json': {
          get: { operationId: 'getLegacyJson', responses: json(echoSchema, 'text/json') },
        },
        '/mismatch': {
          get: {
            operationId: 'getMismatch',
            responses: json({ type: 'object', required: ['missing'], properties: { missing: {} } }),
          },
        },
        '/list': {
          get: { operationId: 'getList', responses: json({ type: 'array', items: echoSchema }) },
        },
        '/text': {
          get: { operationId: 'getText', responses: json(echoSchema) },
        },
      },
    }) as OpenAPIV3.Document;

  describe('default', () => {
    let clients: AnyClient[] = [];
    beforeAll(async () => {
      clients = await connectAll(workdir, 'structured', outputSpec());
    }, 120_000);
    afterAll(async () => {
      for (const client of clients) await client.close();
    });

    it('returns JSON object responses as structuredContent too, without declaring a schema', async () => {
      for (const client of clients) {
        const { tools } = await client.listTools();
        for (const tool of tools) expect(tool.outputSchema, client.label).toBeUndefined();

        const result = await client.callTool('getObject', { id: 'a1' });
        expect(result.isError ?? false, client.label).toBe(false);
        expect(result.structuredContent, client.label).toEqual({
          method: 'GET',
          path: '/objects/a1',
          query: {},
        });
        expect(textOf(result), client.label).toContain('"path": "/objects/a1"');

        // Arrays, primitives and text stay text-only.
        const list = await client.callTool('getList', {});
        expect(list.structuredContent, client.label).toBeUndefined();
        expect(textOf(list), client.label).toContain('/list');
        const text = await client.callTool('getText', {});
        expect(text.structuredContent, client.label).toBeUndefined();
        expect(text.isError ?? false, client.label).toBe(false);

        // Without the flag a mismatching response is still returned as is.
        const mismatch = await client.callTool('getMismatch', {});
        expect(mismatch.isError ?? false, client.label).toBe(false);
      }
    });
  });

  describe('--output-schema', () => {
    let clients: AnyClient[] = [];
    beforeAll(async () => {
      clients = await connectAll(workdir, 'output-schema', outputSpec(), {
        args: ['--output-schema'],
      });
    }, 120_000);
    afterAll(async () => {
      for (const client of clients) await client.close();
    });

    it('declares object output schemas from the first 2xx JSON response, without writeOnly properties', async () => {
      for (const client of clients) {
        const { tools } = await client.listTools();
        const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
        expect(byName.getObject.outputSchema, client.label).toEqual({
          type: 'object',
          required: ['method', 'path'],
          properties: {
            method: { type: 'string', enum: ['GET'] },
            path: { type: 'string' },
            query: { type: 'object' },
          },
        });
        expect(byName.getMismatch.outputSchema, client.label).toBeDefined();
        expect(byName.getVendor.outputSchema, client.label).toEqual(byName.getObject.outputSchema);
        // Array responses cannot be structured content, so no schema is declared.
        expect(byName.getList.outputSchema, client.label).toBeUndefined();
      }
    });

    it('returns text/json objects as structured content with an output schema', async () => {
      for (const client of clients) {
        const { tools } = await client.listTools();
        const tool = tools.find((t) => t.name === 'getLegacyJson');
        expect.soft(tool?.outputSchema?.type, client.label).toBe('object');
        const result = await client.callTool('getLegacyJson', {});
        expect.soft(result.isError ?? false, client.label).toBe(false);
        expect.soft(result.structuredContent, client.label).toMatchObject({ path: '/legacy-json' });
        expect.soft(textOf(result), client.label).toContain('"path": "/legacy-json"');
      }
    });

    it('returns conforming responses and refuses ones that violate the declared schema', async () => {
      for (const client of clients) {
        const ok = await client.callTool('getObject', { id: 'b2' });
        expect(ok.isError ?? false, client.label).toBe(false);
        expect(ok.structuredContent, client.label).toMatchObject({ path: '/objects/b2' });

        const vendor = await client.callTool('getVendor', {});
        expect(vendor.isError ?? false, client.label).toBe(false);
        expect(vendor.structuredContent, client.label).toMatchObject({ path: '/vendor' });
        expect(textOf(vendor), client.label).toContain('"path": "/vendor"');

        const mismatch = await client.callTool('getMismatch', {});
        expect(mismatch.isError, client.label).toBe(true);
        expect(mismatch.structuredContent, client.label).toBeUndefined();
        expect(textOf(mismatch), client.label).toContain(
          "Response for tool 'getMismatch' does not match its output schema: " +
            '(root): Instance does not have required property "missing".'
        );
        // The raw response is still visible to the model.
        expect(textOf(mismatch), client.label).toContain('/mismatch');

        const text = await client.callTool('getText', {});
        expect(text.isError, client.label).toBe(true);
        expect(textOf(text), client.label).toContain('expected a JSON object response');
      }
    });
  });
});

describe('upstream limits and logging', () => {
  let clients: AnyClient[] = [];
  const logs = new Map<string, string>();

  beforeAll(async () => {
    const spec = featureSpec(upstream.url);
    const responses = { '200': { description: 'ok' } };
    spec.components = { securitySchemes: {} };
    for (const name of ['slow', 'oversized']) {
      spec.components.securitySchemes![name] = {
        type: 'oauth2',
        flows: {
          clientCredentials: { tokenUrl: upstream.url + '/' + name + '/token', scopes: {} },
        },
      };
      spec.paths['/' + name] = { get: { operationId: name, responses } };
      spec.paths['/protected/' + name] = {
        get: { operationId: name + 'Token', security: [{ [name]: [] }], responses },
      };
    }
    spec.paths['/private/{id}'] = {
      post: {
        operationId: 'privateCall',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'X-Key', in: 'header', schema: { type: 'string' } },
        ],
        requestBody: { content: { 'application/json': { schema: { type: 'string' } } } },
        responses,
      },
    };
    clients = await connectAll(workdir, 'limits', spec, {
      env: {
        MCP_UPSTREAM_TIMEOUT_MS: '1500',
        MCP_MAX_RESPONSE_BYTES: '256',
        OAUTH_CLIENT_ID_SLOW: 'canary-id',
        OAUTH_CLIENT_SECRET_SLOW: 'canary-secret',
        OAUTH_CLIENT_ID_OVERSIZED: 'canary-id',
        OAUTH_CLIENT_SECRET_OVERSIZED: 'canary-secret',
        SLOW_CLIENT_ID: 'canary-id',
        SLOW_CLIENT_SECRET: 'canary-secret',
        OVERSIZED_CLIENT_ID: 'canary-id',
        OVERSIZED_CLIENT_SECRET: 'canary-secret',
      },
      onLog: (label, chunk) => {
        logs.set(label, (logs.get(label) ?? '') + chunk.toString());
      },
    });
  }, 120_000);

  afterAll(async () => {
    for (const client of clients) await client.close();
  });

  it.each([
    ['slow', 'timed out'],
    ['slowToken', 'timed out'],
    ['oversized', 'size limit'],
    ['oversizedToken', 'size limit'],
  ])('bounds %s while independent calls still succeed', async (tool, message) => {
    const before = upstream.requests.length;
    await Promise.all(
      clients.map(async (client) => {
        const [failure, success] = await Promise.all([
          client.callTool(tool, {}),
          client.callTool('getPet', { petId: 42 }),
        ]);
        expect(failure.isError, client.label).toBe(true);
        expect(textOf(failure), client.label).toContain(message);
        expect(success.isError, client.label).toBeFalsy();
      })
    );
    const records = upstream.requests.slice(before);
    expect(records.some((r) => r.path.startsWith('/protected'))).toBe(false);
    if (tool.startsWith('slow')) {
      await vi.waitFor(() =>
        expect(records.filter((r) => r.disconnected)).toHaveLength(clients.length)
      );
    }
  });

  it('cancels in-flight upstream requests before the deadline', async () => {
    for (const client of clients.filter((c) => c.label.endsWith('2026-07-28'))) {
      const controller = new AbortController();
      const before = upstream.requests.length;
      const pending = client.callTool('slow', {}, controller.signal).catch(() => undefined);
      await vi.waitFor(() => expect(upstream.requests[before]?.path, client.label).toBe('/slow'));
      controller.abort();
      await vi.waitFor(
        () => expect(upstream.requests[before].disconnected, client.label).toBe(true),
        { timeout: 800 }
      );
      await pending;
      expect((await client.callTool('getPet', { petId: 2 })).isError, client.label).toBeFalsy();
    }
  });

  it('redacts HTTP failures on all targets and correlates both Node stderr streams', async () => {
    for (const client of clients) {
      const worker = client.label.startsWith('worker/');
      const errors = worker ? vi.spyOn(console, 'error') : undefined;
      try {
        const result = await client.callTool('privateCall', {
          id: 'canary-path',
          search: 'canary-query',
          'X-Key': 'canary-header',
          requestBody: 'canary-body',
        });
        expect(result.isError, client.label).toBe(true);
        expect(textOf(result), client.label).toContain('403');
        expect(textOf(result), client.label).not.toContain('canary');
        if (errors) {
          // Workers return the HTTP status without writing an error to the console.
          expect(errors, client.label).not.toHaveBeenCalled();
          continue;
        }
        await vi.waitFor(() =>
          expect(logs.get(client.label), client.label).toContain('"tool":"privateCall"')
        );
        const output = logs.get(client.label)!;
        expect(output, client.label).not.toContain('canary');
        expect(output, client.label).not.toContain(upstream.url);
        const entry = output.split('\n').find((line) => line.includes('"tool":"privateCall"'))!;
        expect(JSON.parse(entry), client.label).toMatchObject({
          requestId: expect.stringMatching(/^[\da-f-]{36}$/),
          durationMs: expect.any(Number),
          outcome: 'error',
        });
      } finally {
        errors?.mockRestore();
      }
    }
  });
});
