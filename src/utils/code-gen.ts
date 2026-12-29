/**
 * Code generation utilities for OpenAPI to MCP generator
 */
import { McpToolDefinition } from '../types/index.js';
import { OpenAPIV3 } from 'openapi-types';
import { JSON_MEDIA_TYPE, sanitizeForTemplate } from './helpers.js';

/**
 * Generates the tool definition map code
 *
 * @param tools List of tool definitions
 * @param securitySchemes Security schemes from OpenAPI spec
 * @returns Generated code for the tool definition map
 */
export function generateToolDefinitionMap(
  tools: McpToolDefinition[],
  securitySchemes?: OpenAPIV3.ComponentsObject['securitySchemes']
): string {
  if (tools.length === 0) return '';

  return tools
    .map((tool) => {
      // Safely stringify complex objects
      let schemaString;
      try {
        schemaString = JSON.stringify(tool.inputSchema);
      } catch (e) {
        schemaString = '{}';
        console.warn(`Failed to stringify schema for tool ${tool.name}: ${e}`);
      }

      let execParamsString;
      try {
        execParamsString = JSON.stringify(tool.executionParameters);
      } catch (e) {
        execParamsString = '[]';
        console.warn(`Failed to stringify execution parameters for tool ${tool.name}: ${e}`);
      }

      let securityReqsString;
      try {
        securityReqsString = JSON.stringify(tool.securityRequirements);
      } catch (e) {
        securityReqsString = '[]';
        console.warn(`Failed to stringify security requirements for tool ${tool.name}: ${e}`);
      }

      // Decorate the description with deprecation marker and tags for
      // discoverability/filtering, then sanitize for the template literal.
      const tags = Array.isArray(tool.tags) ? tool.tags.filter(Boolean) : [];
      let decoratedDescription = tool.description;
      if (tool.deprecated) {
        decoratedDescription = `[DEPRECATED] ${decoratedDescription}`;
      }
      if (tags.length > 0) {
        decoratedDescription = `${decoratedDescription}\n(Tags: ${tags.join(', ')})`;
      }
      const escapedDescription = sanitizeForTemplate(decoratedDescription);

      let tagsString;
      try {
        tagsString = JSON.stringify(tags);
      } catch (e) {
        tagsString = '[]';
        console.warn(`Failed to stringify tags for tool ${tool.name}: ${e}`);
      }

      // JSON string literals are safe inside the generated source.
      const titleLine =
        tool.title !== undefined ? `\n    title: ${JSON.stringify(tool.title)},` : '';
      const annotationsString = JSON.stringify(tool.annotations ?? {});
      const rawBodyLine = tool.rawJsonBody ? '\n    rawJsonBody: true,' : '';
      const formLine = tool.formEncoding
        ? `\n    formEncoding: ${JSON.stringify(tool.formEncoding)},`
        : '';
      const serverUrlLine =
        tool.serverUrl !== undefined ? `\n    serverUrl: ${JSON.stringify(tool.serverUrl)},` : '';
      const outputSchemaLine =
        tool.outputSchema !== undefined
          ? `,\n    outputSchema: ${JSON.stringify(tool.outputSchema)}`
          : '';

      // Build the tool definition entry
      return `
  ["${tool.name}", {
    name: "${tool.name}",${titleLine}
    description: \`${escapedDescription}\`,
    inputSchema: ${schemaString},
    method: "${tool.method}",
    pathTemplate: ${JSON.stringify(tool.pathTemplate)},
    executionParameters: ${execParamsString},
    requestBodyContentType: ${JSON.stringify(tool.requestBodyContentType)},${rawBodyLine}${formLine}${serverUrlLine}
    securityRequirements: ${securityReqsString},
    tags: ${tagsString},
    deprecated: ${tool.deprecated ? 'true' : 'false'},
    annotations: ${annotationsString}${outputSchemaLine}
  }],`;
    })
    .join('');
}

/**
 * Returns the tools without their output schemas, for servers generated
 * without --output-schema.
 */
export function withoutOutputSchemas(tools: McpToolDefinition[]): McpToolDefinition[] {
  return tools.map(({ outputSchema: _outputSchema, ...tool }) => tool);
}

/** One deadline spans credential acquisition, upstream I/O and response consumption. */
export function generateUpstreamLimitsCode(): string {
  return `
function positiveLimit(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 2147483647 ? parsed : fallback;
}

function upstreamLimits(env: Record<string, string | undefined>, caller?: AbortSignal) {
  const timeout = AbortSignal.timeout(positiveLimit(env.MCP_UPSTREAM_TIMEOUT_MS, 30000));
  const signal = caller ? AbortSignal.any([caller, timeout]) : timeout;
  const maxBytes = positiveLimit(env.MCP_MAX_RESPONSE_BYTES, 10 * 1024 * 1024);
  return { signal, timeout, maxBytes, tokenBytes: Math.min(maxBytes, 1024 * 1024) };
}

type UpstreamLimits = ReturnType<typeof upstreamLimits>;

function abortMessage(limits: UpstreamLimits): string {
  return limits.timeout.aborted ? 'Upstream request timed out.' : 'Upstream request cancelled.';
}
`;
}

/** Request serialization shared by Node and Workers. */
export function generateRequestSerializationCode(): string {
  return `
const JSON_MEDIA_TYPE = ${JSON_MEDIA_TYPE};

/** URL parsers normalize dot segments, including ones formed by label delimiters. */
function assertNoDotSegments(path: string): void {
  if (path.split('/').some(segment => /^(?:[.]|%2e){1,2}$/i.test(segment))) {
    throw new Error('The expanded request path contains a dot segment. Check the path parameters.');
  }
}

function parameterPart(name: string, style: string, part: unknown): string {
  if (part !== null && typeof part === 'object') {
    throw new Error(
      'Parameter "' + name + '" requires primitive array items or object properties for ' + style + ' serialization.'
    );
  }
  return String(part);
}

/**
 * Expands one query, cookie or form parameter into name/value pairs following its
 * OpenAPI style and explode settings. Arrays repeat the name when exploded
 * (tag=red&tag=blue) and are joined by ',', ' ' or '|' otherwise (form,
 * spaceDelimited, pipeDelimited). Objects support form and deepObject.
 */
function serializeParameter(
  name: string,
  value: unknown,
  style: string = 'form',
  explode: boolean = style === 'form'
): [string, string][] {
  const separator = style === 'spaceDelimited' ? ' ' : style === 'pipeDelimited' ? '|' : ',';
  if (Array.isArray(value)) {
    const items = value.filter(item => item != null).map(item => parameterPart(name, style, item));
    if (!items.length) return [];
    if (explode) return items.map((item): [string, string] => [name, item]);
    return [[name, items.join(separator)]];
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item != null)
      .map(([key, item]): [string, string] => [key, parameterPart(name, style, item)]);
    if (!entries.length) return [];
    if (style === 'deepObject') {
      return entries.map(([key, item]): [string, string] => [name + '[' + key + ']', item]);
    }
    if (explode) return entries;
    return [[name, entries.map(([key, item]) => key + separator + item).join(separator)]];
  }
  return [[name, String(value)]];
}

// Restore reserved value characters only after encoding each pair. Keep delimiters
// that would start another field, fragment, or form-space escape encoded.
function encodePair(name: string, value: string, allowReserved = false): string {
  const pair = new URLSearchParams([[name, value]]).toString();
  if (!allowReserved) return pair;
  const start = pair.indexOf('=') + 1;
  const encoded = pair.slice(start).replace(/%(?:3A|2F|3F|5B|5D|40|21|24|27|28|29|2C|3B|3D)/gi,
    (escape) => decodeURIComponent(escape));
  return pair.slice(0, start) + encoded;
}

function serializeRequestBody(value: unknown, definition: McpToolDefinition): string {
  const { requestBodyContentType: contentType = '', rawJsonBody, formEncoding } = definition;
  if (formEncoding && value !== null && typeof value === 'object') {
    const fields: string[] = [];
    for (const [name, field] of Object.entries(value)) {
      if (field == null) continue;
      const options = formEncoding[name];
      for (const [key, item] of serializeParameter(name, field, options?.style, options?.explode)) {
        fields.push(encodePair(key, item, options?.allowReserved));
      }
    }
    return fields.join('&');
  }
  if (!JSON_MEDIA_TYPE.test(contentType)) return String(value);
  if (rawJsonBody && typeof value === 'string') {
    // Preserve serialized documents exactly, including numbers outside JS's safe integer range.
    try {
      JSON.parse(value);
      return value;
    } catch {
      // A plain string is also a valid value for an unconstrained JSON body.
    }
  }
  return JSON.stringify(value);
}

/** Serializes a primitive, array, or flat object using its OpenAPI style and explode options. */
function serializePathOrHeaderParameter(
  parameter: McpToolDefinition['executionParameters'][number],
  value: unknown
): string {
  const { name, in: location, style = 'simple', explode = false } = parameter;
  const encode = (part: unknown): string => {
    const text = parameterPart(name, style, part);
    return location === 'path' ? encodeURIComponent(text) : text;
  };
  const matrixPair = (key: string, item: string): string =>
    ';' + key + (item === '' ? '' : '=' + item);

  // Percent-encode path data before inserting the style delimiters.
  let parts: string[];
  if (Array.isArray(value)) {
    parts = value.map(encode);
  } else if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value).map(
      ([key, item]): [string, string] => [encode(key), encode(item)]
    );
    if (style === 'matrix' && explode) {
      return entries.map(([key, item]) => matrixPair(key, item)).join('');
    }
    parts = entries.map(([key, item]) => key + (explode ? '=' : ',') + item);
  } else {
    parts = [encode(value)];
  }

  // RFC 6570 §2.3 treats an empty collection as undefined. A single empty item still expands.
  if (parts.length === 0) return '';
  // RFC 6570 §3.2.5 uses commas for a non-exploded list, dots for an exploded list.
  if (style === 'label') return '.' + parts.join(explode ? '.' : ',');
  if (style === 'matrix') {
    const key = encode(name);
    return explode
      ? parts.map((item) => matrixPair(key, item)).join('')
      : matrixPair(key, parts.join(','));
  }
  return parts.join(',');
}
`;
}

/**
 * Generates the list tools handler code
 *
 * @returns Generated code for the list tools handler
 */
export function generateListToolsHandler(): string {
  return `
server.setRequestHandler('tools/list', async () => {
  const toolsForClient: Tool[] = Array.from(toolDefinitionMap.values()).map(def => ({
    name: def.name,
    ...(def.title !== undefined && { title: def.title }),
    description: def.description,
    inputSchema: def.inputSchema,
    ...(def.outputSchema !== undefined && { outputSchema: def.outputSchema }),
    annotations: def.annotations
  }));
  return { tools: toolsForClient };
});
`;
}

/**
 * Generates the call tool handler code
 *
 * @returns Generated code for the call tool handler
 */
export function generateCallToolHandler(): string {
  return `
server.setRequestHandler('tools/call', async (request: CallToolRequest, ctx): Promise<CallToolResult> => {
  const { name: toolName, arguments: toolArgs } = request.params;
  const toolDefinition = toolDefinitionMap.get(toolName);
  if (!toolDefinition) {
    // An unknown tool is a protocol error (JSON-RPC -32602), not a tool result.
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, \`Unknown tool: \${toolName}\`);
  }
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const limits = upstreamLimits(process.env, ctx.mcpReq.signal);
  const result = await executeApiTool(toolName, toolDefinition, toolArgs ?? {}, securitySchemes, limits);
  console.error(JSON.stringify({
    requestId, tool: toolName, durationMs: Date.now() - started,
    outcome: result.isError ? 'error' : 'success',
  }));
  return result;
});
`;
}

/**
 * Generates the JSON Schema validation helpers shared by the Node and Worker
 * targets. Validation uses @cfworker/json-schema (JSON Schema 2020-12), which
 * interprets schemas directly: no code generation, no eval, safe on Workers.
 * The generated module must import `Validator` and `OutputUnit` from
 * '@cfworker/json-schema'.
 *
 * @returns Generated TypeScript source
 */
export function generateSchemaValidationCode(): string {
  return `
/** Compiled JSON Schema validators, created on first use and cached by key. */
const schemaValidators = new Map<string, Validator>();

/**
 * Returns the cached validator for a schema (JSON Schema 2020-12, all errors).
 * The validator gets its own copy because compiling annotates the schema object.
 */
function getSchemaValidator(key: string, schema: unknown): Validator {
    let validator = schemaValidators.get(key);
    if (!validator) {
        const compiled = typeof schema === 'boolean' ? schema : structuredClone(schema ?? {});
        validator = new Validator(compiled as any, '2020-12', false);
        schemaValidators.set(key, validator);
    }
    return validator;
}

/** Keywords whose errors only repeat that a nested value failed. */
const SUMMARY_KEYWORDS = new Set([
    'properties', 'patternProperties', 'additionalProperties', 'unevaluatedProperties',
    'items', 'prefixItems', 'additionalItems', 'unevaluatedItems', 'contains',
    'dependentSchemas', 'propertyNames', '$ref', '$recursiveRef', '$dynamicRef',
]);

/**
 * Readable text for one validation error. Exclusive bounds are reworded because
 * @cfworker/json-schema reports a value equal to the bound as, for example,
 * "1 is less than 1."
 */
function schemaErrorText(e: OutputUnit): string {
    if (e.keyword === 'false') return 'Not allowed by the schema.';
    if (e.keyword === 'exclusiveMinimum' || e.keyword === 'exclusiveMaximum') {
        const bound = /(?:than|to) (\\S+)\\.$/.exec(e.error)?.[1];
        if (bound !== undefined) {
            return \`must be \${e.keyword === 'exclusiveMinimum' ? 'greater' : 'less'} than \${bound}.\`;
        }
    }
    return e.error;
}

/**
 * Formats validation errors as "<location>: <message>" joined with "; ",
 * dropping summaries that only repeat a more specific error.
 */
function formatSchemaErrors(errors: OutputUnit[]): string {
    const location = (pointer: string) => (pointer === '#' || pointer === '' ? '(root)' : pointer.replace(/^#/, ''));
    const isUnder = (pointer: string, parent: string) => pointer === parent || pointer.startsWith(parent + '/');
    const specific = errors.filter((e) => !SUMMARY_KEYWORDS.has(e.keyword) && e.keyword !== 'false');
    const kept = errors.filter((e) => {
        if (SUMMARY_KEYWORDS.has(e.keyword)) {
            return !specific.some((other) => isUnder(other.instanceLocation, e.instanceLocation));
        }
        if (e.keyword === 'false') {
            // "false" schemas reject any value, e.g. a property additionalProperties forbids.
            return !specific.some((other) => other.instanceLocation === e.instanceLocation);
        }
        return true;
    });
    const messages: string[] = [];
    for (const e of kept.length > 0 ? kept : errors) {
        const message = \`\${location(e.instanceLocation)}: \${schemaErrorText(e)}\`;
        if (!messages.includes(message)) messages.push(message);
    }
    return messages.join('; ');
}

/**
 * Validates a structured result against the tool's declared output schema.
 * Returns a readable error message, or null when it conforms.
 */
function validateToolOutput(toolName: string, outputSchema: unknown, value: unknown): string | null {
    const result = getSchemaValidator(\`output:\${toolName}\`, outputSchema).validate(value);
    return result.valid ? null : formatSchemaErrors(result.errors);
}

/**
 * Validates tool arguments against the tool's input schema. Returns a readable
 * error message, or null when they are valid. Arguments are never modified:
 * schema defaults are not injected.
 */
function validateToolArguments(toolName: string, inputSchema: unknown, args: unknown): string | null {
    const result = getSchemaValidator(\`input:\${toolName}\`, inputSchema).validate(args);
    return result.valid ? null : \`Invalid arguments for tool '\${toolName}': \${formatSchemaErrors(result.errors)}\`;
}
`;
}

/**
 * Generates the helper that picks the upstream base URL for one operation:
 * an absolute operation/path-item server replaces the base URL; a relative one
 * resolves against it. Shared by the Node and Worker targets.
 *
 * @returns Generated TypeScript source
 */
export function generateServerUrlResolutionCode(): string {
  return `
/**
 * Base URL for one operation. Without an operation or path-item server this is
 * the configured base URL (API_BASE_URL, else the spec's root server). An
 * absolute operation/path-item server is used as is, even when API_BASE_URL is
 * set; a relative one resolves against the configured base URL ("v2" appends a
 * segment, "/v2" replaces the path).
 */
function resolveOperationBaseUrl(serverUrl: string | undefined, baseUrl: string): string {
    if (!serverUrl) return baseUrl;
    const isAbsolute = (url: string) => /^[a-z][a-z0-9+.-]*:\\/\\//i.test(url);
    if (isAbsolute(serverUrl)) return serverUrl.replace(/\\/+$/, '');
    if (isAbsolute(baseUrl)) {
        return new URL(serverUrl, baseUrl.replace(/\\/*$/, '/')).href.replace(/\\/+$/, '');
    }
    // Both relative: join the paths.
    if (serverUrl.startsWith('/')) return serverUrl.replace(/\\/+$/, '');
    return \`\${baseUrl.replace(/\\/+$/, '')}/\${serverUrl}\`.replace(/\\/+$/, '');
}
`;
}

/**
 * Convert a string to title case
 *
 * @param str String to convert
 * @returns Title case string
 */
export function titleCase(str: string): string {
  // Converts snake_case, kebab-case, or path/parts to TitleCase
  return str
    .toLowerCase()
    .replace(/[-_\/](.)/g, (_, char) => char.toUpperCase()) // Handle separators
    .replace(/^{/, '') // Remove leading { from path params
    .replace(/}$/, '') // Remove trailing } from path params
    .replace(/^./, (char) => char.toUpperCase()); // Capitalize first letter
}

/**
 * Generates an operation ID from method and path
 *
 * @param method HTTP method
 * @param path API path
 * @returns Generated operation ID
 */
export function generateOperationId(method: string, path: string): string {
  // Generator: get /users/{userId}/posts -> GetUsersPostsByUserId
  const parts = path.split('/').filter((p) => p); // Split and remove empty parts

  let name = method.toLowerCase(); // Start with method name

  parts.forEach((part, index) => {
    if (part.startsWith('{') && part.endsWith('}')) {
      // Append 'By' + ParamName only for the *last* path parameter segment
      if (index === parts.length - 1) {
        name += 'By' + titleCase(part);
      }
      // Potentially include non-terminal params differently if needed, e.g.:
      // else { name += 'With' + titleCase(part); }
    } else {
      // Append the static path part in TitleCase
      name += titleCase(part);
    }
  });

  // Simple fallback if name is just the method (e.g., GET /)
  if (name === method.toLowerCase()) {
    name += 'Root';
  }

  // Ensure first letter is uppercase after potential lowercase method start
  name = name.charAt(0).toUpperCase() + name.slice(1);

  return name;
}
