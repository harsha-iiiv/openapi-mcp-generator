/**
 * OpenAPI parameter serialization in generated servers. A stdio Node server and
 * an in-process Cloudflare Worker call a local upstream that records the raw
 * path, query string, and headers of each request.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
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
import type { OpenAPIV3 } from 'openapi-types';
import { extractToolsFromApi } from '../src/parser/extract-tools.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const cliEntry = path.join(repoRoot, 'bin', 'openapi-mcp-generator.js');
const tscEntry = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');

interface Seen {
  path: string;
  body: string;
  rawQuery: string;
  headers: http.IncomingHttpHeaders;
  cookie?: string;
}

interface Upstream {
  url: string;
  requests: Seen[];
  close(): Promise<void>;
}

function startUpstream(): Promise<Upstream> {
  const requests: Seen[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const raw = req.url ?? '/';
      const q = raw.indexOf('?');
      requests.push({
        body,
        path: q === -1 ? raw : raw.slice(0, q),
        rawQuery: q === -1 ? '' : raw.slice(q + 1),
        headers: req.headers,
        cookie: req.headers.cookie,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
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

const stringArray = { type: 'array', items: { type: 'string' } } as const;
const stringObject = { type: 'object', additionalProperties: { type: 'string' } } as const;
const pathParameters: OpenAPIV3.ParameterObject[] = [
  { name: 'simple' },
  { name: 'simpleExploded', style: 'simple', explode: true },
  { name: 'label', style: 'label' },
  { name: 'labelExploded', style: 'label', explode: true },
  { name: 'matrix', style: 'matrix' },
  { name: 'matrixExploded', style: 'matrix', explode: true },
].map((parameter) => ({
  ...parameter,
  in: 'path',
  required: true,
  schema: { oneOf: [{ type: 'string' }, stringArray, stringObject] },
}));

function serializationSpec(upstream: string): OpenAPIV3.Document {
  return {
    openapi: '3.0.3',
    info: { title: 'Serialization', version: '1.0.0' },
    servers: [{ url: upstream }],
    components: {
      securitySchemes: {
        cookieauth: { type: 'apiKey', in: 'cookie', name: 'api_token' },
        queryauth: { type: 'apiKey', in: 'query', name: 'key' },
      },
    },
    paths: {
      '/orders/{id}': {
        parameters: [{ name: 'id', in: 'query', schema: { type: 'string' } }],
        post: {
          operationId: 'saveOrder',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
            { name: 'id', in: 'header', schema: { type: 'string' } },
            { name: 'id', in: 'cookie', schema: { type: 'string' } },
            { name: 'requestBody', in: 'query', schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: stringObject } },
          },
          responses: { '200': { description: 'ok' } },
        },
      },
      '/reserved': {
        get: {
          operationId: 'reserved',
          parameters: [
            ...['ACCEPT', 'Content-Type', 'authorization'].map((name) => ({
              name,
              in: 'header',
              required: true,
              schema: { type: 'string' },
            })),
            { name: 'link', in: 'query', allowReserved: true, schema: { type: 'string' } },
            { name: 'plain', in: 'query', schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: stringObject } },
          },
          responses: { '200': { description: 'ok' } },
        },
      },
      '/auth-query': {
        get: {
          operationId: 'secureQuery',
          security: [{ queryauth: [] }],
          parameters: [{ name: 'filter', in: 'query', allowReserved: true, schema: stringObject }],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/form': {
        post: {
          operationId: 'submitForm',
          requestBody: {
            required: true,
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    colors: stringArray,
                    ids: stringArray,
                    link: { type: 'string' },
                  },
                },
                encoding: { ids: { explode: false }, link: { allowReserved: true } },
              },
            },
          },
          responses: { '200': { description: 'ok' } },
        },
      },
      '/filtered': {
        get: {
          operationId: 'filteredItems',
          parameters: [
            {
              name: 'filter',
              in: 'query',
              required: true,
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/collections': {
        get: {
          operationId: 'collections',
          parameters: [
            { name: 'items', in: 'query', schema: { type: 'array', items: {} } },
            { name: 'values', in: 'query', explode: false, schema: { type: 'object' } },
            { name: 'data', in: 'cookie', explode: false, schema: { type: 'array', items: {} } },
            { name: 'settings', in: 'cookie', schema: { type: 'object' } },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/items{labels}/colors{matrix}': {
        get: {
          operationId: 'emptyCollections',
          parameters: [
            {
              name: 'labels',
              in: 'path',
              required: true,
              style: 'label',
              schema: { oneOf: [stringArray, stringObject] },
            },
            {
              name: 'matrix',
              in: 'path',
              required: true,
              style: 'matrix',
              schema: { oneOf: [stringArray, stringObject] },
            },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      ['/path/' + pathParameters.map(({ name }) => `{${name}}`).join('/')]: {
        get: {
          operationId: 'pathParameters',
          parameters: pathParameters,
          responses: { '200': { description: 'ok' } },
        },
      },
      '/headers': {
        get: {
          operationId: 'headerParameters',
          parameters: [
            { name: 'X-Exploded', in: 'header', explode: true, schema: stringObject },
            { name: 'X-List', in: 'header', schema: stringArray },
            { name: 'X-Exploded-List', in: 'header', explode: true, schema: stringArray },
            { name: 'X-Enabled', in: 'header', schema: { type: 'boolean' } },
            { name: 'X-Count', in: 'header', schema: { type: 'integer' } },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/object-cookie': {
        get: {
          operationId: 'objectCookie',
          parameters: [
            {
              name: 'prefs_obj',
              in: 'cookie',
              schema: stringObject,
            },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/items': {
        get: {
          operationId: 'listItems',
          parameters: [
            // No style/explode: OpenAPI defaults to form + explode true.
            { name: 'tag', in: 'query', schema: stringArray },
            { name: 'ids', in: 'query', explode: false, schema: stringArray },
            {
              name: 'pipes',
              in: 'query',
              style: 'pipeDelimited',
              explode: false,
              schema: stringArray,
            },
            {
              name: 'spaces',
              in: 'query',
              style: 'spaceDelimited',
              explode: false,
              schema: stringArray,
            },
            { name: 'q', in: 'query', schema: { type: 'string' } },
            {
              name: 'filter',
              in: 'query',
              style: 'deepObject',
              explode: true,
              schema: { type: 'object', properties: { color: { type: 'string' } } },
            },
            {
              name: 'X-Filter',
              in: 'header',
              schema: { type: 'object', properties: { color: { type: 'string' } } },
            },
            { name: 'session_id', in: 'cookie', schema: { type: 'string' } },
            { name: 'prefs', in: 'cookie', explode: false, schema: stringArray },
          ],
          responses: { '200': { description: 'ok' } },
        },
      },
      '/secure': {
        get: {
          operationId: 'secureItems',
          security: [{ cookieauth: [] }],
          parameters: [{ name: 'session_id', in: 'cookie', schema: { type: 'string' } }],
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  } as OpenAPIV3.Document;
}

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
}

type CallTool = (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

let upstream: Upstream;
let workdir: string;
let nodeClient: Client;
const targets: { label: string; call: CallTool }[] = [];

function generate(specPath: string, outDir: string, args: string[] = []): void {
  execFileSync('node', [cliEntry, '--input', specPath, '--output', outDir, '--force', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

beforeAll(async () => {
  upstream = await startUpstream();
  workdir = fs.mkdtempSync(path.join(repoRoot, '.test-tmp-serialization-'));
  const specPath = path.join(workdir, 'spec.json');
  fs.writeFileSync(specPath, JSON.stringify(serializationSpec(upstream.url), null, 2));

  const nodeDir = path.join(workdir, 'node');
  generate(specPath, nodeDir);
  execFileSync('node', [tscEntry, '-p', path.join(nodeDir, 'tsconfig.json')], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  nodeClient = new Client({ name: 'serialization-test', version: '1.0.0' });
  await nodeClient.connect(
    new StdioClientTransport({
      command: 'node',
      args: [path.join(nodeDir, 'build', 'index.js')],
      cwd: nodeDir,
      stderr: 'pipe',
      env: {
        ...getDefaultEnvironment(),
        API_KEY_COOKIEAUTH: 'key-123',
        API_KEY_QUERYAUTH: 'a/b&c',
      },
    })
  );
  targets.push({
    label: 'node',
    call: (name, args) => nodeClient.callTool({ name, arguments: args }) as Promise<ToolResult>,
  });

  const workerDir = path.join(workdir, 'worker');
  generate(specPath, workerDir, ['--transport', 'cloudflare-worker']);
  const worker = (await import(pathToFileURL(path.join(workerDir, 'src', 'index.ts')).href))
    .default as { fetch(request: Request, env: Record<string, string>): Promise<Response> };
  targets.push({
    label: 'worker',
    call: async (name, args) => {
      const res = await worker.fetch(
        new Request('https://worker.test/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-06-18',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        }),
        { COOKIEAUTH_API_KEY: 'key-123', QUERYAUTH_API_KEY: 'a/b&c' }
      );
      const text = await res.text();
      const line = text.split('\n').find((l) => l.startsWith('data: '));
      return JSON.parse(line ? line.slice(6) : text).result as ToolResult;
    },
  });
}, 120_000);

afterAll(async () => {
  await nodeClient?.close();
  await upstream?.close();
  if (workdir && fs.existsSync(workdir)) fs.rmSync(workdir, { recursive: true, force: true });
});

async function lastRequest(
  call: CallTool,
  label: string,
  name: string,
  args: Record<string, unknown>
): Promise<Seen> {
  const before = upstream.requests.length;
  const result = await call(name, args);
  expect(result.isError ?? false, `${label}: ${JSON.stringify(result.content)}`).toBe(false);
  expect(upstream.requests.length, label).toBe(before + 1);
  return upstream.requests[before];
}

describe('execution metadata', () => {
  it('reserves original argument names before assigning aliases', () => {
    const spec = serializationSpec('https://api.test');
    spec.paths['/orders/{id}']!.post!.parameters!.push({
      name: 'query_id',
      in: 'query',
      schema: { type: 'string' },
    });
    const tool = extractToolsFromApi(spec).find((t) => t.name === 'saveOrder');
    expect(tool?.executionParameters).toContainEqual({
      name: 'id',
      in: 'query',
      argumentName: 'query_id_2',
    });
    expect(tool?.executionParameters).toContainEqual({ name: 'query_id', in: 'query' });
  });

  it('ignores reserved headers and GET bodies in 3.0 and preserves 3.1 body metadata', () => {
    const spec = serializationSpec('https://api.test');
    const getTool = () => extractToolsFromApi(spec).find((t) => t.name === 'reserved')!;
    const tool = getTool();
    expect(tool.parameters.map((p) => p.name)).toEqual(['link', 'plain']);
    expect(tool.inputSchema).not.toHaveProperty('properties.requestBody');
    expect(tool.requestBodyContentType).toBeUndefined();
    spec.openapi = '3.1.0';
    expect(getTool().requestBodyContentType).toBe('application/json');
  });

  it('records style and explode only when they differ from the OpenAPI defaults', () => {
    const tool = extractToolsFromApi(serializationSpec('https://api.test')).find(
      (t) => t.name === 'listItems'
    );
    expect(tool?.executionParameters).toEqual([
      { name: 'tag', in: 'query' },
      { name: 'ids', in: 'query', explode: false },
      { name: 'pipes', in: 'query', style: 'pipeDelimited' },
      { name: 'spaces', in: 'query', style: 'spaceDelimited' },
      { name: 'q', in: 'query' },
      { name: 'filter', in: 'query', style: 'deepObject', explode: true },
      { name: 'X-Filter', in: 'header' },
      { name: 'session_id', in: 'cookie' },
      { name: 'prefs', in: 'cookie', explode: false },
    ]);
  });

  it('keeps non-default path and header serialization options', () => {
    const tools = extractToolsFromApi(serializationSpec('https://api.test'));
    expect(tools.find((tool) => tool.name === 'pathParameters')?.executionParameters).toEqual([
      { name: 'simple', in: 'path' },
      { name: 'simpleExploded', in: 'path', explode: true },
      { name: 'label', in: 'path', style: 'label' },
      { name: 'labelExploded', in: 'path', style: 'label', explode: true },
      { name: 'matrix', in: 'path', style: 'matrix' },
      { name: 'matrixExploded', in: 'path', style: 'matrix', explode: true },
    ]);
    expect(
      tools.find((tool) => tool.name === 'headerParameters')?.executionParameters
    ).toContainEqual({ name: 'X-Exploded', in: 'header', explode: true });
  });
});

describe('query parameter serialization', () => {
  it('keeps parameters sharing wire names and the JSON body independent', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'saveOrder', {
        id: 42,
        query_id: 'filter',
        header_id: 'trace',
        cookie_id: 'session',
        query_requestBody: 'query',
        requestBody: { status: 'ok' },
      });
      expect(seen.path, label).toBe('/orders/42');
      expect(seen.rawQuery, label).toBe('id=filter&requestBody=query');
      expect(seen.headers.id, label).toBe('trace');
      expect(seen.cookie, label).toBe('id=session');
      expect(seen.body, label).toBe('{"status":"ok"}');
      const minimal = await lastRequest(call, label, 'saveOrder', { id: 42, requestBody: {} });
      expect(minimal.rawQuery, label).toBe('');
    }
  });

  it('applies allowReserved per value and keeps query field boundaries intact', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'reserved', {
        link: 'https://host/path?x=1&y=2#tag+',
        plain: 'a/b',
        ACCEPT: 'invalid',
        'Content-Type': 'invalid',
        authorization: 'invalid',
        requestBody: { test: 'ignored' },
      });
      expect(seen.rawQuery, label).toBe('link=https://host/path?x=1%26y=2%23tag%2B&plain=a%2Fb');
      expect(seen.headers.accept, label).toBe('application/json');
      expect(seen.headers.authorization, label).toBeUndefined();
      expect(seen.headers['content-type'], label).toBeUndefined();
      expect(seen.body, label).toBe('');
    }
  });

  it('keeps query credentials encoded and gives them precedence over exploded fields', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'secureQuery', {
        filter: { key: 'wrong', page: 'a/b' },
      });
      expect(seen.rawQuery, label).toBe('page=a/b&key=a%2Fb%26c');
      expect((await lastRequest(call, label, 'secureQuery', {})).rawQuery, label).toBe(
        'key=a%2Fb%26c'
      );
    }
  });

  it('validates object forms, honors field encoding, and preserves raw forms', async () => {
    for (const { label, call } of targets) {
      const before = upstream.requests.length;
      expect((await call('submitForm', { requestBody: { name: 42 } })).isError, label).toBe(true);
      const nested = await call('submitForm', { requestBody: { name: 'a', nested: [{ id: 1 }] } });
      expect(nested.isError, label).toBe(true);
      expect(upstream.requests.length, label).toBe(before);
      const seen = await lastRequest(call, label, 'submitForm', {
        requestBody: { name: 'a & b', colors: ['red', 'blue'], ids: ['1', '2'], link: 'a/b' },
      });
      expect(seen.headers['content-type'], label).toBe('application/x-www-form-urlencoded');
      expect(seen.body, label).toBe('name=a+%26+b&colors=red&colors=blue&ids=1%2C2&link=a/b');
      const raw = await lastRequest(call, label, 'submitForm', { requestBody: 'name=raw%20value' });
      expect(raw.body, label).toBe('name=raw%20value');
    }
  });
  it('requires JSON content parameters and sends each as one JSON value', async () => {
    for (const { label, call } of targets) {
      const before = upstream.requests.length;
      const missing = await call('filteredItems', {});
      expect(missing.isError, label).toBe(true);
      expect(upstream.requests.length, label).toBe(before);
      const filter = { color: 'red & blue', size: 'large', nested: [{ id: 1 }] };
      const seen = await lastRequest(call, label, 'filteredItems', { filter });
      expect([...new URLSearchParams(seen.rawQuery)], label).toEqual([
        ['filter', JSON.stringify(filter)],
      ]);
    }
  });

  it.each([
    ['collections', { items: [{ x: 1 }] }],
    ['collections', { values: { x: [1] } }],
    ['collections', { data: [{ x: 1 }] }],
    ['collections', { settings: { x: { id: 1 } } }],
    ['listItems', { filter: { nested: { id: 1 } } }],
  ] as const)(
    'rejects nested style parameters for %s %j before sending a request',
    async (name, args) => {
      for (const { label, call } of targets) {
        const before = upstream.requests.length;
        const result = await call(name, args);
        expect(result.isError, label).toBe(true);
        expect(result.content[0].text, label).toContain('requires primitive');
        expect(upstream.requests.length, label).toBe(before);
      }
    }
  );

  it('omits empty collections and null entries while preserving a single empty item', async () => {
    for (const { label, call } of targets) {
      const empty = await lastRequest(call, label, 'listItems', { tag: [], ids: [], prefs: [] });
      expect(empty.rawQuery, label).toBe('');
      expect(empty.cookie, label).toBeUndefined();
      const mixed = await lastRequest(call, label, 'collections', {
        items: [null, '', false],
        values: { a: null },
        data: [null, ''],
        settings: { a: null },
      });
      expect(mixed.rawQuery, label).toBe('items=&items=false');
      expect(mixed.cookie, label).toBe('data=');
      const form = await lastRequest(call, label, 'submitForm', {
        requestBody: { name: '', colors: [], ids: [] },
      });
      expect(form.body, label).toBe('name=');
    }
  });

  it('repeats the key for arrays by default (form, explode true)', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', { tag: ['red', 'blue'] });
      expect(seen.rawQuery, label).toBe('tag=red&tag=blue');
    }
  });

  it('joins arrays with commas for explode: false', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', { ids: ['1', '2'] });
      expect(seen.rawQuery, label).toBe('ids=1%2C2');
      expect(new URLSearchParams(seen.rawQuery).getAll('ids'), label).toEqual(['1,2']);
    }
  });

  it('joins pipeDelimited and spaceDelimited arrays with | and a space', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', {
        pipes: ['a', 'b'],
        spaces: ['c', 'd'],
      });
      const params = new URLSearchParams(seen.rawQuery);
      expect(params.getAll('pipes'), label).toEqual(['a|b']);
      expect(params.getAll('spaces'), label).toEqual(['c d']);
    }
  });

  it('sends scalars unchanged and deepObject objects as name[key]', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', {
        q: 'hello world',
        filter: { color: 'red' },
      });
      expect(seen.rawQuery, label).toBe('q=hello+world&filter%5Bcolor%5D=red');
    }
  });
});

describe('path parameter serialization', () => {
  const defaults = Object.fromEntries(pathParameters.map(({ name }) => [name, 'item']));

  it.each([
    { simple: '.' },
    { simple: '..' },
    { label: '.' },
    { label: '' },
    { labelExploded: ['', ''] },
  ])('rejects dot segments after expansion without calling the API: %j', async (values) => {
    for (const { label, call } of targets) {
      const before = upstream.requests.length;
      const result = await call('pathParameters', { ...defaults, ...values });
      expect.soft(result.isError, label).toBe(true);
      expect.soft(result.content[0].text, label).toContain('dot segment');
      expect.soft(upstream.requests.length, label).toBe(before);
    }
  });

  it('allows dots within path segments', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'pathParameters', {
        ...defaults,
        simple: '..x',
        simpleExploded: 'v1.2',
        label: '.file',
        matrix: '..',
      });
      expect(seen.path, label).toBe('/path/..x/v1.2/..file/.item/;matrix=../;matrixExploded=item');
    }
  });

  it.each([
    { value: [], expected: '/items/colors' },
    { value: {}, expected: '/items/colors' },
    { value: [''], expected: '/items./colors;matrix' },
  ])('expands label and matrix collections to $expected', async ({ value, expected }) => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'emptyCollections', {
        labels: value,
        matrix: value,
      });
      expect.soft(seen.path, label).toBe(expected);
    }
  });

  it.each([
    {
      shape: 'primitives',
      value: 'red/blue?size=2 #',
      segments: [
        'red%2Fblue%3Fsize%3D2%20%23',
        'red%2Fblue%3Fsize%3D2%20%23',
        '.red%2Fblue%3Fsize%3D2%20%23',
        '.red%2Fblue%3Fsize%3D2%20%23',
        ';matrix=red%2Fblue%3Fsize%3D2%20%23',
        ';matrixExploded=red%2Fblue%3Fsize%3D2%20%23',
      ],
    },
    {
      shape: 'arrays',
      value: ['red,blue', 'green/yellow'],
      segments: [
        'red%2Cblue,green%2Fyellow',
        'red%2Cblue,green%2Fyellow',
        '.red%2Cblue,green%2Fyellow',
        '.red%2Cblue.green%2Fyellow',
        ';matrix=red%2Cblue,green%2Fyellow',
        ';matrixExploded=red%2Cblue;matrixExploded=green%2Fyellow',
      ],
    },
    {
      shape: 'objects',
      value: { 'color/type': 'red,blue', size: 'large' },
      segments: [
        'color%2Ftype,red%2Cblue,size,large',
        'color%2Ftype=red%2Cblue,size=large',
        '.color%2Ftype,red%2Cblue,size,large',
        '.color%2Ftype=red%2Cblue.size=large',
        ';matrix=color%2Ftype,red%2Cblue,size,large',
        ';color%2Ftype=red%2Cblue;size=large',
      ],
    },
  ])('serializes $shape with simple, label, and matrix styles', async ({ value, segments }) => {
    const args = Object.fromEntries(pathParameters.map(({ name }) => [name, value]));
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'pathParameters', args);
      expect.soft(seen.path, label).toBe('/path/' + segments.join('/'));
    }
  });
});

describe('header parameter serialization', () => {
  it('serializes an object header using the default simple style', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', { 'X-Filter': { color: 'red' } });
      expect.soft(seen.headers['x-filter'], label).toBe('color,red');
    }
  });

  it('serializes exploded objects, arrays, and primitives as simple headers', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'headerParameters', {
        'X-Exploded': { color: 'red', size: 'large' },
        'X-List': ['red', 'green'],
        'X-Exploded-List': ['red', 'green'],
        'X-Enabled': false,
        'X-Count': 0,
      });
      expect.soft(seen.headers, label).toMatchObject({
        'x-exploded': 'color=red,size=large',
        'x-list': 'red,green',
        'x-exploded-list': 'red,green',
        'x-enabled': 'false',
        'x-count': '0',
      });
    }
  });

  it('returns a tool error for nested objects before calling the upstream', async () => {
    for (const { label, call } of targets) {
      const before = upstream.requests.length;
      const result = await call('listItems', { 'X-Filter': { color: 'red', nested: { x: 1 } } });
      expect.soft(result.isError, label).toBe(true);
      expect
        .soft(result.content[0].text, label)
        .toContain('Parameter "X-Filter" requires primitive');
      expect.soft(upstream.requests.length, label).toBe(before);
    }
  });
});

describe('cookie parameters', () => {
  it('sends cookie parameters in the Cookie header, percent-encoded', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'listItems', {
        session_id: 'sess 123',
        prefs: ['a', 'b'],
      });
      expect(seen.rawQuery, label).toBe('');
      expect(seen.cookie, label).toBe('session_id=sess%20123; prefs=a%2Cb');
    }
  });

  it('keeps both a cookie parameter and an apiKey cookie credential', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'secureItems', { session_id: 'sess-123' });
      const pairs = (seen.cookie ?? '').split('; ').sort();
      expect(pairs, label).toEqual(['api_token=key-123', 'session_id=sess-123']);
    }
  });

  it('percent-encodes cookie names from an exploded object, so keys cannot add pairs', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'objectCookie', {
        prefs_obj: { theme: 'dark', 'a;b=c': 'x' },
      });
      expect(seen.cookie, label).toBe('theme=dark; a%3Bb%3Dc=x');
    }
  });

  it('sends only the credential cookie when no cookie parameter is given', async () => {
    for (const { label, call } of targets) {
      const seen = await lastRequest(call, label, 'secureItems', {});
      expect(seen.cookie, label).toBe('api_token=key-123');
    }
  });
});

describe('every Node transport', () => {
  it('serializes query and cookie parameters the same way', () => {
    const specPath = path.join(workdir, 'spec.json');
    for (const transport of ['web', 'streamable-http']) {
      const dir = path.join(workdir, `node-${transport}`);
      generate(specPath, dir, ['--transport', transport]);
      const index = fs.readFileSync(path.join(dir, 'src', 'index.ts'), 'utf8');
      expect(index, transport).toContain('function serializeParameter(');
      expect(index, transport).toContain("param.in === 'cookie'");
      expect(index, transport).not.toContain("value.join(',')");
    }
  });
});
