#!/usr/bin/env node
/**
 * MCP Server generated from an OpenAPI specification.
 * Generated on: 2026-12-29T03:32:48.416Z
 */

import { existsSync } from 'node:fs';

// Load environment variables from .env in the working directory, when present.
// Node's built-in loader never overrides variables that are already set and,
// unlike dotenv 17+, never writes to stdout (which would corrupt stdio servers).
if (existsSync('.env')) process.loadEnvFile('.env');

import { Server, ProtocolError, ProtocolErrorCode, type Tool, type CallToolResult, type CallToolRequest } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { Validator, type OutputUnit } from '@cfworker/json-schema';
import axios, { type AxiosRequestConfig, type AxiosError } from 'axios';

/**
 * Type definition for JSON objects
 */
type JsonObject = Record<string, any>;

/**
 * Interface for MCP Tool Definition
 */
interface McpToolDefinition {
    name: string;
    title?: string;
    description: string;
    inputSchema: any;
    method: string;
    pathTemplate: string;
    executionParameters: { name: string; in: string; style?: string; explode?: boolean; jsonContent?: boolean; argumentName?: string; allowReserved?: boolean }[];
    requestBodyContentType?: string;
    rawJsonBody?: boolean;
    formEncoding?: Record<string, { style?: string; explode?: boolean; allowReserved?: boolean }>;
    serverUrl?: string;
    securityRequirements: any[];
    tags?: string[];
    deprecated?: boolean;
    outputSchema?: any;
    annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
}

/**
 * Server configuration
 */
export const SERVER_NAME = "swagger-petstore---openapi-3-0";
export const SERVER_VERSION = "1.0.27";
// Instructions sent to clients, from the OpenAPI info.description.
export const SERVER_INSTRUCTIONS = "This is a sample Pet Store Server based on the OpenAPI 3.0 specification.  You can find out more about\nSwagger at [https://swagger.io](https://swagger.io). In the third iteration of the pet store, we've switched to the design first approach!\nYou can now help us improve the API whether it's by making changes to the definition itself or to the code.\nThat way, with time, we can improve the API in general, and expose some of the new features in OAS3.\n\nSome useful links:\n- [The Pet Store repository](https://github.com/swagger-api/swagger-petstore)\n- [The source API definition for the Pet Store](https://github.com/swagger-api/swagger-petstore/blob/master/src/main/resources/openapi.yaml)";
// Base URL for the API, can be set via environment variable or determined from OpenAPI spec
export const API_BASE_URL = process.env.API_BASE_URL || "https://petstore3.swagger.io/api/v3";


/**
 * Map of tool definitions by name
 */
const toolDefinitionMap: Map<string, McpToolDefinition> = new Map([

  ["updatePet", {
    name: "updatePet",
    title: "Update an existing pet.",
    description: `Update an existing pet by Id.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"requestBody":{"required":["name","photoUrls"],"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"name":{"type":"string","examples":["doggie"]},"category":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[1]},"name":{"type":"string","examples":["Dogs"]}}},"photoUrls":{"type":"array","items":{"type":"string"}},"tags":{"type":"array","items":{"type":"object","properties":{"id":{"type":"integer","format":"int64"},"name":{"type":"string"}}}},"status":{"type":"string","description":"pet status in the store","enum":["available","pending","sold"]}},"description":"Update an existent pet in the store"}},"required":["requestBody"]},
    method: "put",
    pathTemplate: "/pet",
    executionParameters: [],
    requestBodyContentType: "application/json",
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true}
  }],
  ["addPet", {
    name: "addPet",
    title: "Add a new pet to the store.",
    description: `Add a new pet to the store.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"requestBody":{"required":["name","photoUrls"],"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"name":{"type":"string","examples":["doggie"]},"category":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[1]},"name":{"type":"string","examples":["Dogs"]}}},"photoUrls":{"type":"array","items":{"type":"string"}},"tags":{"type":"array","items":{"type":"object","properties":{"id":{"type":"integer","format":"int64"},"name":{"type":"string"}}}},"status":{"type":"string","description":"pet status in the store","enum":["available","pending","sold"]}},"description":"Create a new pet in the store"}},"required":["requestBody"]},
    method: "post",
    pathTemplate: "/pet",
    executionParameters: [],
    requestBodyContentType: "application/json",
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["findPetsByStatus", {
    name: "findPetsByStatus",
    title: "Finds Pets by status.",
    description: `Multiple status values can be provided with comma separated strings.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"status":{"type":"string","default":"available","enum":["available","pending","sold"],"description":"Status values that need to be considered for filter"}},"required":["status"]},
    method: "get",
    pathTemplate: "/pet/findByStatus",
    executionParameters: [{"name":"status","in":"query"}],
    requestBodyContentType: undefined,
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["findPetsByTags", {
    name: "findPetsByTags",
    title: "Finds Pets by tags.",
    description: `Multiple tags can be provided with comma separated strings. Use tag1, tag2, tag3 for testing.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"tags":{"type":"array","items":{"type":"string"},"description":"Tags to filter by"}},"required":["tags"]},
    method: "get",
    pathTemplate: "/pet/findByTags",
    executionParameters: [{"name":"tags","in":"query"}],
    requestBodyContentType: undefined,
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["getPetById", {
    name: "getPetById",
    title: "Find pet by ID.",
    description: `Returns a single pet.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"petId":{"type":"integer","format":"int64","description":"ID of pet to return"}},"required":["petId"]},
    method: "get",
    pathTemplate: "/pet/{petId}",
    executionParameters: [{"name":"petId","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [{"api_key":[]},{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["updatePetWithForm", {
    name: "updatePetWithForm",
    title: "Updates a pet in the store with form data.",
    description: `Updates a pet resource based on the form data.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"petId":{"type":"integer","format":"int64","description":"ID of pet that needs to be updated"},"name":{"type":"string","description":"Name of pet that needs to be updated"},"status":{"type":"string","description":"Status of pet that needs to be updated"}},"required":["petId"]},
    method: "post",
    pathTemplate: "/pet/{petId}",
    executionParameters: [{"name":"petId","in":"path"},{"name":"name","in":"query"},{"name":"status","in":"query"}],
    requestBodyContentType: undefined,
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["deletePet", {
    name: "deletePet",
    title: "Deletes a pet.",
    description: `Delete a pet.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"api_key":{"type":"string"},"petId":{"type":"integer","format":"int64","description":"Pet id to delete"}},"required":["petId"]},
    method: "delete",
    pathTemplate: "/pet/{petId}",
    executionParameters: [{"name":"api_key","in":"header"},{"name":"petId","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true}
  }],
  ["uploadFile", {
    name: "uploadFile",
    title: "Uploads an image.",
    description: `Upload image of the pet.
(Tags: pet)`,
    inputSchema: {"type":"object","properties":{"petId":{"type":"integer","format":"int64","description":"ID of pet to update"},"additionalMetadata":{"type":"string","description":"Additional Metadata"},"requestBody":{"type":"string","description":"Request body (content type: application/octet-stream)"}},"required":["petId"]},
    method: "post",
    pathTemplate: "/pet/{petId}/uploadImage",
    executionParameters: [{"name":"petId","in":"path"},{"name":"additionalMetadata","in":"query"}],
    requestBodyContentType: "application/octet-stream",
    securityRequirements: [{"petstore_auth":["write:pets","read:pets"]}],
    tags: ["pet"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["getInventory", {
    name: "getInventory",
    title: "Returns pet inventories by status.",
    description: `Returns a map of status codes to quantities.
(Tags: store)`,
    inputSchema: {"type":"object","properties":{}},
    method: "get",
    pathTemplate: "/store/inventory",
    executionParameters: [],
    requestBodyContentType: undefined,
    securityRequirements: [{"api_key":[]}],
    tags: ["store"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["placeOrder", {
    name: "placeOrder",
    title: "Place an order for a pet.",
    description: `Place a new order in the store.
(Tags: store)`,
    inputSchema: {"type":"object","properties":{"requestBody":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"petId":{"type":"integer","format":"int64","examples":[198772]},"quantity":{"type":"integer","format":"int32","examples":[7]},"shipDate":{"type":"string","format":"date-time"},"status":{"type":"string","description":"Order Status","enum":["placed","approved","delivered"],"examples":["approved"]},"complete":{"type":"boolean"}},"description":"The JSON request body."}}},
    method: "post",
    pathTemplate: "/store/order",
    executionParameters: [],
    requestBodyContentType: "application/json",
    securityRequirements: [],
    tags: ["store"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["getOrderById", {
    name: "getOrderById",
    title: "Find purchase order by ID.",
    description: `For valid response try integer IDs with value <= 5 or > 10. Other values will generate exceptions.
(Tags: store)`,
    inputSchema: {"type":"object","properties":{"orderId":{"type":"integer","format":"int64","description":"ID of order that needs to be fetched"}},"required":["orderId"]},
    method: "get",
    pathTemplate: "/store/order/{orderId}",
    executionParameters: [{"name":"orderId","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["store"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["deleteOrder", {
    name: "deleteOrder",
    title: "Delete purchase order by identifier.",
    description: `For valid response try integer IDs with value < 1000. Anything above 1000 or non-integers will generate API errors.
(Tags: store)`,
    inputSchema: {"type":"object","properties":{"orderId":{"type":"integer","format":"int64","description":"ID of the order that needs to be deleted"}},"required":["orderId"]},
    method: "delete",
    pathTemplate: "/store/order/{orderId}",
    executionParameters: [{"name":"orderId","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["store"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true}
  }],
  ["createUser", {
    name: "createUser",
    title: "Create user.",
    description: `This can only be done by the logged in user.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"requestBody":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"username":{"type":"string","examples":["theUser"]},"firstName":{"type":"string","examples":["John"]},"lastName":{"type":"string","examples":["James"]},"email":{"type":"string","examples":["john@email.com"]},"password":{"type":"string","examples":["12345"]},"phone":{"type":"string","examples":["12345"]},"userStatus":{"type":"integer","description":"User Status","format":"int32","examples":[1]}},"description":"Created user object"}}},
    method: "post",
    pathTemplate: "/user",
    executionParameters: [],
    requestBodyContentType: "application/json",
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["createUsersWithListInput", {
    name: "createUsersWithListInput",
    title: "Creates list of users with given input array.",
    description: `Creates list of users with given input array.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"requestBody":{"type":"array","items":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"username":{"type":"string","examples":["theUser"]},"firstName":{"type":"string","examples":["John"]},"lastName":{"type":"string","examples":["James"]},"email":{"type":"string","examples":["john@email.com"]},"password":{"type":"string","examples":["12345"]},"phone":{"type":"string","examples":["12345"]},"userStatus":{"type":"integer","description":"User Status","format":"int32","examples":[1]}}},"description":"The JSON request body."}}},
    method: "post",
    pathTemplate: "/user/createWithList",
    executionParameters: [],
    requestBodyContentType: "application/json",
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":false,"idempotentHint":false,"openWorldHint":true}
  }],
  ["loginUser", {
    name: "loginUser",
    title: "Logs user into the system.",
    description: `Log into the system.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"username":{"type":"string","description":"The user name for login"},"password":{"type":"string","description":"The password for login in clear text"}}},
    method: "get",
    pathTemplate: "/user/login",
    executionParameters: [{"name":"username","in":"query"},{"name":"password","in":"query"}],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["logoutUser", {
    name: "logoutUser",
    title: "Logs out current logged in user session.",
    description: `Log user out of the system.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{}},
    method: "get",
    pathTemplate: "/user/logout",
    executionParameters: [],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["getUserByName", {
    name: "getUserByName",
    title: "Get user by user name.",
    description: `Get user detail based on username.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"username":{"type":"string","description":"The name that needs to be fetched. Use user1 for testing"}},"required":["username"]},
    method: "get",
    pathTemplate: "/user/{username}",
    executionParameters: [{"name":"username","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":true,"openWorldHint":true}
  }],
  ["updateUser", {
    name: "updateUser",
    title: "Update user resource.",
    description: `This can only be done by the logged in user.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"username":{"type":"string","description":"name that need to be deleted"},"requestBody":{"type":"object","properties":{"id":{"type":"integer","format":"int64","examples":[10]},"username":{"type":"string","examples":["theUser"]},"firstName":{"type":"string","examples":["John"]},"lastName":{"type":"string","examples":["James"]},"email":{"type":"string","examples":["john@email.com"]},"password":{"type":"string","examples":["12345"]},"phone":{"type":"string","examples":["12345"]},"userStatus":{"type":"integer","description":"User Status","format":"int32","examples":[1]}},"description":"Update an existent user in the store"}},"required":["username"]},
    method: "put",
    pathTemplate: "/user/{username}",
    executionParameters: [{"name":"username","in":"path"}],
    requestBodyContentType: "application/json",
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true}
  }],
  ["deleteUser", {
    name: "deleteUser",
    title: "Delete user resource.",
    description: `This can only be done by the logged in user.
(Tags: user)`,
    inputSchema: {"type":"object","properties":{"username":{"type":"string","description":"The name that needs to be deleted"}},"required":["username"]},
    method: "delete",
    pathTemplate: "/user/{username}",
    executionParameters: [{"name":"username","in":"path"}],
    requestBodyContentType: undefined,
    securityRequirements: [],
    tags: ["user"],
    deprecated: false,
    annotations: {"readOnlyHint":false,"destructiveHint":true,"idempotentHint":true,"openWorldHint":true}
  }],
]);

/**
 * Security schemes from the OpenAPI spec
 */
const securitySchemes =   {
    "petstore_auth": {
      "type": "oauth2",
      "flows": {
        "implicit": {
          "authorizationUrl": "https://petstore3.swagger.io/oauth/authorize",
          "scopes": {
            "write:pets": "modify pets in your account",
            "read:pets": "read your pets"
          }
        }
      }
    },
    "api_key": {
      "type": "apiKey",
      "name": "api_key",
      "in": "header"
    }
  };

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
        const bound = /(?:than|to) (\S+)\.$/.exec(e.error)?.[1];
        if (bound !== undefined) {
            return `must be ${e.keyword === 'exclusiveMinimum' ? 'greater' : 'less'} than ${bound}.`;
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
        const message = `${location(e.instanceLocation)}: ${schemaErrorText(e)}`;
        if (!messages.includes(message)) messages.push(message);
    }
    return messages.join('; ');
}

/**
 * Validates a structured result against the tool's declared output schema.
 * Returns a readable error message, or null when it conforms.
 */
function validateToolOutput(toolName: string, outputSchema: unknown, value: unknown): string | null {
    const result = getSchemaValidator(`output:${toolName}`, outputSchema).validate(value);
    return result.valid ? null : formatSchemaErrors(result.errors);
}

/**
 * Validates tool arguments against the tool's input schema. Returns a readable
 * error message, or null when they are valid. Arguments are never modified:
 * schema defaults are not injected.
 */
function validateToolArguments(toolName: string, inputSchema: unknown, args: unknown): string | null {
    const result = getSchemaValidator(`input:${toolName}`, inputSchema).validate(args);
    return result.valid ? null : `Invalid arguments for tool '${toolName}': ${formatSchemaErrors(result.errors)}`;
}

/**
 * Base URL for one operation. Without an operation or path-item server this is
 * the configured base URL (API_BASE_URL, else the spec's root server). An
 * absolute operation/path-item server is used as is, even when API_BASE_URL is
 * set; a relative one resolves against the configured base URL ("v2" appends a
 * segment, "/v2" replaces the path).
 */
function resolveOperationBaseUrl(serverUrl: string | undefined, baseUrl: string): string {
    if (!serverUrl) return baseUrl;
    const isAbsolute = (url: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
    if (isAbsolute(serverUrl)) return serverUrl.replace(/\/+$/, '');
    if (isAbsolute(baseUrl)) {
        return new URL(serverUrl, baseUrl.replace(/\/*$/, '/')).href.replace(/\/+$/, '');
    }
    // Both relative: join the paths.
    if (serverUrl.startsWith('/')) return serverUrl.replace(/\/+$/, '');
    return `${baseUrl.replace(/\/+$/, '')}/${serverUrl}`.replace(/\/+$/, '');
}

/**
 * Creates a fresh MCP server instance with the tool handlers registered.
 * Transports call this once per request, connection or era probe: an SDK server
 * instance serves exactly one transport, and the same factory backs both the
 * 2026-07-28 and 2025-era protocols.
 */
export function createServer(): Server {
  const server = new Server(
      { name: SERVER_NAME, version: SERVER_VERSION },
      { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS }
  );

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


server.setRequestHandler('tools/call', async (request: CallToolRequest, ctx): Promise<CallToolResult> => {
  const { name: toolName, arguments: toolArgs } = request.params;
  const toolDefinition = toolDefinitionMap.get(toolName);
  if (!toolDefinition) {
    // An unknown tool is a protocol error (JSON-RPC -32602), not a tool result.
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown tool: ${toolName}`);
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

  return server;
}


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

/**
 * Type definition for cached OAuth tokens
 */
interface TokenCacheEntry {
    token: string;
    expiresAt: number;
}

/**
 * Declare global __oauthTokenCache property for TypeScript
 */
declare global {
    var __oauthTokenCache: Record<string, TokenCacheEntry> | undefined;
}

/**
 * Acquires an OAuth2 token with the client credentials grant, or with the resource
 * owner password grant for schemes that declare only a password flow
 * 
 * @param schemeName Name of the security scheme
 * @param scheme OAuth2 security scheme
 * @param requiredScopes Scopes declared by the operation's security requirement
 * @returns Acquired token or null if unable to acquire
 */
async function acquireOAuth2Token(schemeName: string, scheme: any, requiredScopes: string[], limits: UpstreamLimits): Promise<string | null | undefined> {
    try {
        // Check if we have the necessary credentials (resolved per-scheme at runtime)
        const clientId = process.env[`OAUTH_CLIENT_ID_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`];
        const clientSecret = process.env[`OAUTH_CLIENT_SECRET_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`];
        const configuredScopes = process.env[`OAUTH_SCOPES_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`];
        // An explicit OAUTH_SCOPES_<SCHEME> wins; otherwise request the scopes the
        // operation's security requirement declares (issue #81).
        const scopes = configuredScopes || (requiredScopes.length > 0 ? requiredScopes.join(' ') : '');

        // A client credentials flow wins; otherwise a password flow requests a token
        // with the resource owner's username and password.
        const usePasswordGrant = !scheme.flows?.clientCredentials && Boolean(scheme.flows?.password);
        const username = usePasswordGrant ? process.env[`OAUTH_USERNAME_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`] : undefined;
        const password = usePasswordGrant ? process.env[`OAUTH_PASSWORD_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`] : undefined;

        if (usePasswordGrant) {
            if (!username || !password) {
                console.error(`Missing username or password for OAuth2 scheme '${schemeName}'`);
                return null;
            }
        } else if (!clientId || !clientSecret) {
            console.error(`Missing client credentials for OAuth2 scheme '${schemeName}'`);
            return null;
        }
        
        // Initialize token cache if needed
        if (typeof global.__oauthTokenCache === 'undefined') {
            global.__oauthTokenCache = {};
        }
        
        // Check if we have a cached token
        // Cache per scope set so a narrower token is never reused for a wider requirement.
        const cacheKey = usePasswordGrant
            ? `${schemeName}_password_${username}_${clientId ?? ''}_${scopes}`
            : `${schemeName}_${clientId}_${scopes}`;
        const cachedToken = global.__oauthTokenCache[cacheKey];
        const now = Date.now();
        
        if (cachedToken && cachedToken.expiresAt > now) {
            console.error(`Using cached OAuth2 token for '${schemeName}' (expires in ${Math.floor((cachedToken.expiresAt - now) / 1000)} seconds)`);
            return cachedToken.token;
        }
        
        // Determine token URL based on flow type
        let tokenUrl = '';
        if (usePasswordGrant) {
            tokenUrl = scheme.flows.password.tokenUrl ?? '';
            console.error(`Using password flow for '${schemeName}'`);
        } else if (scheme.flows?.clientCredentials?.tokenUrl || scheme.flows?.password?.tokenUrl) {
            tokenUrl = scheme.flows?.clientCredentials?.tokenUrl || scheme.flows?.password?.tokenUrl;
            console.error(`Using client credentials flow for '${schemeName}'`);
        }
        if (!tokenUrl) {
            console.error(`No supported OAuth2 flow found for '${schemeName}'`);
            return null;
        }
        
        // Prepare the token request
        const formData = new URLSearchParams();
        const tokenRequestHeaders: Record<string, string> = {
            'Content-Type': 'application/x-www-form-urlencoded',
        };
        if (usePasswordGrant) {
            formData.append('grant_type', 'password');
            formData.append('username', username as string);
            formData.append('password', password as string);
        } else {
            formData.append('grant_type', 'client_credentials');
        }
        
        // Add scopes if specified
        if (scopes) {
            formData.append('scope', scopes);
        }

        if (clientId && clientSecret) {
            // Confidential client
            tokenRequestHeaders['Authorization'] = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
        } else if (clientId) {
            // Public client (password grant): identify the client without a secret
            formData.append('client_id', clientId);
        }

        console.error(`Requesting OAuth2 token for '${schemeName}'`);

        // Make the token request
        const response = await axios({
            method: 'POST',
            url: tokenUrl,
            signal: limits.signal,
            maxContentLength: limits.tokenBytes,
            headers: tokenRequestHeaders,
            data: formData.toString()
        });
        
        // Process the response
        if (response.data?.access_token) {
            const token = response.data.access_token;
            const expiresIn = response.data.expires_in || 3600; // Default to 1 hour
            
            // Cache the token
            global.__oauthTokenCache[cacheKey] = {
                token,
                expiresAt: now + (expiresIn * 1000) - 60000 // Expire 1 minute early
            };
            
            return token;
        } else {
            console.error(`Failed to acquire OAuth2 token for '${schemeName}': No access_token in response`);
            return null;
        }
    } catch (error: unknown) {
        if (limits.signal.aborted || exceedsResponseLimit(error)) throw error;
        console.error('OAuth2 token request failed.');
        return null;
    }
}

/**
 * A credential to place on the upstream request for one security scheme.
 */
interface UpstreamCredential {
    schemeName: string;
    location: 'header' | 'query' | 'cookie';
    name: string;
    value: string;
}

/**
 * Outcome of resolving a tool's OpenAPI security requirements.
 */
type SecurityResolution =
    | { status: 'none' }
    | { status: 'optional' }
    | { status: 'applied'; credentials: UpstreamCredential[] }
    | { status: 'unsatisfied'; summary: string };

/**
 * Reads a per-scheme credential from the environment, e.g. API_KEY_PETSTORE_AUTH.
 */
function getSchemeEnv(prefix: string, schemeName: string): string | undefined {
    return process.env[`${prefix}_${schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()}`];
}

/**
 * Resolves the credential for one security scheme, or null when it is not
 * configured or cannot be obtained (for example, an OAuth2 token request failed).
 */
async function resolveSchemeCredential(
    schemeName: string,
    scheme: any,
    scopes: string[],
    limits: UpstreamLimits
): Promise<UpstreamCredential | null> {
    if (!scheme) return null;

    // API Key security (header, query, cookie)
    if (scheme.type === 'apiKey') {
        const apiKey = getSchemeEnv('API_KEY', schemeName);
        if (!apiKey || !scheme.name) return null;
        const location: UpstreamCredential['location'] =
            scheme.in === 'query' ? 'query' : scheme.in === 'cookie' ? 'cookie' : 'header';
        return {
            schemeName,
            location,
            name: location === 'header' ? String(scheme.name).toLowerCase() : String(scheme.name),
            value: apiKey,
        };
    }

    // HTTP security (bearer, basic)
    if (scheme.type === 'http') {
        const httpScheme = String(scheme.scheme ?? '').toLowerCase();
        if (httpScheme === 'bearer') {
            const token = getSchemeEnv('BEARER_TOKEN', schemeName);
            if (!token) return null;
            return {
                schemeName,
                location: 'header',
                name: 'authorization',
                value: `Bearer ${token}`,
            };
        }
        if (httpScheme === 'basic') {
            const username = getSchemeEnv('BASIC_USERNAME', schemeName);
            // Empty password is valid per RFC 7617 (issue #66); only username is required.
            if (username == null) return null;
            const password = getSchemeEnv('BASIC_PASSWORD', schemeName) ?? '';
            return {
                schemeName,
                location: 'header',
                name: 'authorization',
                value: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
            };
        }
        return null;
    }

    // OAuth2: a pre-provided token, else a token fetched with the client credentials
    // grant or, for password-only schemes, the resource owner password grant
    if (scheme.type === 'oauth2') {
        let token = getSchemeEnv('OAUTH_TOKEN', schemeName);
        if (!token && (scheme.flows?.clientCredentials || scheme.flows?.password)) {
            token = (await acquireOAuth2Token(schemeName, scheme, scopes, limits)) ?? undefined;
        }
        if (!token) return null;
        return {
            schemeName,
            location: 'header',
            name: 'authorization',
            value: `Bearer ${token}`,
        };
    }

    // OpenID Connect
    if (scheme.type === 'openIdConnect') {
        const token = getSchemeEnv('OPENID_TOKEN', schemeName);
        if (!token) return null;
        return {
            schemeName,
            location: 'header',
            name: 'authorization',
            value: `Bearer ${token}`,
        };
    }

    return null;
}

/**
 * The request header a scheme's credential travels in, when it travels in one.
 */
function credentialHeaderName(scheme: any): string | undefined {
    if (!scheme) return undefined;
    if (scheme.type === 'apiKey') {
        return scheme.in === 'query' || scheme.in === 'cookie' || !scheme.name
            ? undefined
            : String(scheme.name).toLowerCase();
    }
    if (scheme.type === 'http' || scheme.type === 'oauth2' || scheme.type === 'openIdConnect') {
        return 'authorization';
    }
    return undefined;
}

/**
 * True when two credentials from one requirement would overwrite each other
 * (for example, two schemes that both need the Authorization header).
 */
function hasConflictingCredentials(credentials: UpstreamCredential[]): boolean {
    const seen = new Set<string>();
    for (const credential of credentials) {
        // Several cookies combine into one Cookie header, so they never conflict.
        if (credential.location === 'cookie') continue;
        const key = `${credential.location}:${credential.name.toLowerCase()}`;
        if (seen.has(key)) return true;
        seen.add(key);
    }
    return false;
}

/**
 * Places one resolved credential on the outgoing request.
 */
function applyUpstreamCredential(
    credential: UpstreamCredential,
    headers: Record<string, string>,
    queryCredentials: URLSearchParams
): void {
    if (credential.location === 'query') {
        queryCredentials.set(credential.name, credential.value);
    } else if (credential.location === 'cookie') {
        // Add the cookie, preserving other cookies if they exist
        headers['cookie'] = `${credential.name}=${credential.value}${headers['cookie'] ? `; ${headers['cookie']}` : ''}`;
    } else {
        headers[credential.name] = credential.value;
    }
}

/**
 * Human-readable security requirements, e.g. "[apiKey AND oauth (scopes: read)] OR [bearer]".
 */
function describeSecurityRequirements(requirements: Record<string, string[]>[]): string {
    return requirements
        .map((requirement) => {
            const parts = Object.entries(requirement ?? {}).map(([name, scopes]) =>
                Array.isArray(scopes) && scopes.length > 0 ? `${name} (scopes: ${scopes.join(', ')})` : name
            );
            return `[${parts.length > 0 ? parts.join(' AND ') : 'no auth'}]`;
        })
        .join(' OR ');
}

/**
 * Environment variables (or forwarded headers) that supply one scheme's credential.
 */
function credentialHint(schemeName: string, scheme: any, passthroughNames: string[]): string {
    const suffix = schemeName.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase();
    let hint: string;
    if (!scheme) {
        return `(security scheme '${schemeName}' is not defined in the spec)`;
    } else if (scheme.type === 'apiKey') {
        hint = `API_KEY_${suffix}`;
    } else if (scheme.type === 'http' && String(scheme.scheme ?? '').toLowerCase() === 'bearer') {
        hint = `BEARER_TOKEN_${suffix}`;
    } else if (scheme.type === 'http' && String(scheme.scheme ?? '').toLowerCase() === 'basic') {
        hint = `BASIC_USERNAME_${suffix} (and BASIC_PASSWORD_${suffix})`;
    } else if (scheme.type === 'oauth2') {
        hint = scheme.flows?.clientCredentials
            ? `OAUTH_TOKEN_${suffix} (or OAUTH_CLIENT_ID_${suffix} and OAUTH_CLIENT_SECRET_${suffix})`
            : scheme.flows?.password
              ? `OAUTH_TOKEN_${suffix} (or OAUTH_USERNAME_${suffix} and OAUTH_PASSWORD_${suffix})`
              : `OAUTH_TOKEN_${suffix}`;
    } else if (scheme.type === 'openIdConnect') {
        hint = `OPENID_TOKEN_${suffix}`;
    } else {
        return `(security scheme '${schemeName}' of type ${scheme.type} is not supported)`;
    }
    const header = credentialHeaderName(scheme);
    return header !== undefined && passthroughNames.includes(header)
        ? `${hint} or the '${header}' request header`
        : hint;
}

/**
 * Tool error text for an operation whose security requirements cannot be met,
 * e.g. "Missing credentials for 'getPet': set API_KEY_PETSTORE_AUTH."
 */
function describeMissingCredentials(
    toolName: string,
    requirements: Record<string, string[]>[],
    allSecuritySchemes: Record<string, any>,
    passthroughNames: string[]
): string {
    const alternatives = requirements
        .filter((requirement) => Object.keys(requirement ?? {}).length > 0)
        .map((requirement) =>
            Object.keys(requirement)
                .map((schemeName) => credentialHint(schemeName, allSecuritySchemes[schemeName], passthroughNames))
                .join(' and ')
        );
    return `Missing credentials for '${toolName}': set ${alternatives.join(', or ')}. Required security: ${describeSecurityRequirements(requirements)}.`;
}

/**
 * Resolves an operation's OpenAPI security requirements (issue #81).
 *
 * Requirement objects are alternatives tried in order (OR); every scheme inside one
 * object must resolve (AND). A partially satisfied alternative is never applied, so
 * an incomplete set of credentials is never sent. An empty object ({}) makes
 * authentication optional: it is used only when no other alternative is complete.
 * A forwarded passthrough header (--header-passthrough) satisfies the scheme whose
 * credential travels in it, so a client that sends its own API key still gets the
 * other schemes of an AND requirement.
 */
async function resolveSecurityRequirements(
    requirements: Record<string, string[]>[] | undefined,
    allSecuritySchemes: Record<string, any>,
    forwarded: Record<string, string>,
    limits: UpstreamLimits
): Promise<SecurityResolution> {
    if (!Array.isArray(requirements) || requirements.length === 0) return { status: 'none' };
    let optional = false;
    for (const requirement of requirements) {
        const entries = Object.entries(requirement ?? {});
        if (entries.length === 0) {
            optional = true;
            continue;
        }
        const credentials: UpstreamCredential[] = [];
        let complete = true;
        for (const [schemeName, scopes] of entries) {
            const headerName = credentialHeaderName(allSecuritySchemes[schemeName]);
            const credential: UpstreamCredential | null =
                headerName !== undefined && forwarded[headerName] !== undefined
                    ? {
                          schemeName,
                          location: 'header',
                          name: headerName,
                          value: forwarded[headerName],
                      }
                    : await resolveSchemeCredential(
                          schemeName,
                          allSecuritySchemes[schemeName],
                          Array.isArray(scopes) ? scopes : [],
                          limits
                      );
            if (!credential) {
                complete = false;
                break;
            }
            credentials.push(credential);
        }
        if (!complete) continue;
        if (hasConflictingCredentials(credentials)) {
            console.error(`Skipping security requirement ${describeSecurityRequirements([requirement])}: two of its schemes need the same request location.`);
            continue;
        }
        return { status: 'applied', credentials };
    }
    return optional
        ? { status: 'optional' }
        : { status: 'unsatisfied', summary: describeSecurityRequirements(requirements) };
}


const JSON_MEDIA_TYPE = /^(?:application\/(?:[^;\s]+\+)?|text\/)json\s*(?:;|$)/i;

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


/**
 * Executes an API tool with the provided arguments
 * 
 * @param toolName Name of the tool to execute
 * @param definition Tool definition
 * @param toolArgs Arguments provided by the user
 * @param allSecuritySchemes Security schemes from the OpenAPI spec
 * @returns Call tool result
 */
async function executeApiTool(
    toolName: string,
    definition: McpToolDefinition,
    toolArgs: JsonObject,
    allSecuritySchemes: Record<string, any>,
    limits: UpstreamLimits
): Promise<CallToolResult> {
  try {
    // Validate arguments against the tool's JSON Schema (no code generation, no eval).
    // Invalid arguments are a tool execution error the model can read and correct.
    const validatedArgs: JsonObject = (typeof toolArgs === 'object' && toolArgs !== null) ? toolArgs : {};
    const validationError = validateToolArguments(toolName, definition.inputSchema, validatedArgs);
    if (validationError) {
        return { isError: true, content: [{ type: 'text', text: validationError }] };
    }

    // Prepare URL, query parameters, headers, and request body
    let urlPath = definition.pathTemplate;
    const queryParams: Record<string, any> = {};
    const queryCredentials = new URLSearchParams();
    const headers: Record<string, string> = { 'Accept': 'application/json' };
    let requestBodyData: string | undefined;
    const cookiePairs: [string, string][] = [];

    // Apply parameters to the URL path, query, headers, or cookies
    definition.executionParameters.forEach((param) => {
        const input = validatedArgs[param.argumentName ?? param.name];
        const value = param.jsonContent ? JSON.stringify(input) : input;
        if (typeof value !== 'undefined' && value !== null) {
            if (param.in === 'path') {
                urlPath = urlPath.replaceAll('{' + param.name + '}', serializePathOrHeaderParameter(param, value));
            }
            else if (param.in === 'query') {
                queryParams[param.name] = value;
            }
            else if (param.in === 'header') {
                headers[param.name.toLowerCase()] = serializePathOrHeaderParameter(param, value);
            }
            else if (param.in === 'cookie') {
                cookiePairs.push(...serializeParameter(param.name, value, param.style, param.explode));
            }
        }
    });

    // Cookie parameters share one Cookie header; an apiKey cookie credential is added to it later
    if (cookiePairs.length > 0) {
        headers['cookie'] = cookiePairs
            .map(([name, value]) => encodeURIComponent(name) + '=' + encodeURIComponent(value))
            .join('; ');
    }

    // Ensure all path parameters are resolved
    if (urlPath.includes('{')) {
        throw new Error('Failed to resolve path parameters.');
    }
    assertNoDotSegments(urlPath);
    
    // Construct the full URL (operation and path-item servers win over the base URL)
    const baseUrl = resolveOperationBaseUrl(definition.serverUrl, API_BASE_URL);
    const requestUrl = baseUrl ? `${baseUrl}${urlPath}` : urlPath;

    // Handle request body if needed
    if (definition.requestBodyContentType && typeof validatedArgs['requestBody'] !== 'undefined') {
        requestBodyData = serializeRequestBody(validatedArgs['requestBody'], definition);
        headers['content-type'] = definition.requestBodyContentType;
    }

    const forwardedHeaders: Record<string, string> = {};

    // Validate query shapes before requesting credentials. Axios wraps serializer errors.
    const queryPairs: [string, string, boolean?][] = [];
    for (const [key, value] of Object.entries(queryParams)) {
        if (value == null) continue;
        const param = definition.executionParameters.find((p) => p.in === 'query' && p.name === key);
        for (const [name, item] of serializeParameter(key, value, param?.style, param?.explode)) {
            queryPairs.push([name, item, param?.allowReserved]);
        }
    }

    // Apply upstream credentials for this operation's security requirements
    // (OR across requirement objects, AND within one; see resolveSecurityRequirements).
    const securityResolution = await resolveSecurityRequirements(definition.securityRequirements, allSecuritySchemes, forwardedHeaders, limits);
    if (securityResolution.status === 'applied') {
        for (const credential of securityResolution.credentials) {
            applyUpstreamCredential(credential, headers, queryCredentials);
        }
    } else if (securityResolution.status === 'unsatisfied') {
        // Fail closed (issue #82): do not call the API without the credentials it requires,
        // unless MCP_ALLOW_MISSING_CREDENTIALS=true restores the old warn-and-send behavior.
        if (String(process.env.MCP_ALLOW_MISSING_CREDENTIALS ?? '').toLowerCase() === 'true') {
            console.warn(`Tool '${toolName}' requires security: ${securityResolution.summary}, but no complete set of credentials is configured. Sending the request without upstream credentials (MCP_ALLOW_MISSING_CREDENTIALS=true).`);
        } else {
            const message = describeMissingCredentials(toolName, definition.securityRequirements, allSecuritySchemes, []);
            return { isError: true, content: [{ type: 'text', text: message }] };
        }
    }
    

    // Prepare the axios request configuration
    const config: AxiosRequestConfig = {
      method: definition.method.toUpperCase(),
      url: requestUrl,
      signal: limits.signal,
      maxContentLength: limits.maxBytes,
      params: queryParams,
      headers: headers,
      paramsSerializer: () => {
        // An exploded object can emit a key that belongs to an API credential.
        const search = queryPairs
          .filter(([name]) => !queryCredentials.has(name))
          .map(([name, item, allowReserved]) => encodePair(name, item, allowReserved));
        if (queryCredentials.size) search.push(queryCredentials.toString());
        return search.join('&');
      },
      // The body is already encoded. Axios otherwise reinterprets strings and JSON sequences.
      ...(requestBodyData !== undefined && { data: requestBodyData, transformRequest: [] }),
    };

    // Execute the request
    const response = await axios(config);

    // Process and format the response
    let responseText = '';
    // Coerce header value to string before lowercasing (issue #65)
    const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
    
    // Handle JSON responses
    if (JSON_MEDIA_TYPE.test(contentType) && typeof response.data === 'object' && response.data !== null) {
         try { 
             responseText = JSON.stringify(response.data, null, 2); 
         } catch (e) { 
             responseText = "[Stringify Error]"; 
         }
    } 
    // Handle string responses
    else if (typeof response.data === 'string') { 
         responseText = response.data; 
    }
    // Handle other response types
    else if (response.data !== undefined && response.data !== null) { 
         responseText = String(response.data); 
    }
    // Handle empty responses
    else { 
         responseText = `(Status: ${response.status} - No body content)`; 
    }
    
    const text = `API Response (Status: ${response.status}):\n${responseText}`;

    // A JSON object response is also returned as structuredContent (text unchanged).
    const structuredContent =
        JSON_MEDIA_TYPE.test(contentType) &&
        typeof response.data === 'object' && response.data !== null && !Array.isArray(response.data)
            ? (response.data as Record<string, unknown>)
            : undefined;

    // With a declared outputSchema (--output-schema), never return a result that violates it.
    if (definition.outputSchema !== undefined) {
        const outputError = structuredContent === undefined
            ? 'expected a JSON object response'
            : validateToolOutput(toolName, definition.outputSchema, structuredContent);
        if (outputError) {
            return {
                isError: true,
                content: [{ type: 'text', text: `Response for tool '${toolName}' does not match its output schema: ${outputError}\n\n${text}` }],
            };
        }
    }

    return {
        content: [{ type: 'text', text }],
        ...(structuredContent !== undefined && { structuredContent }),
    };

  } catch (error: unknown) {
    // Handle errors during execution
    let errorMessage: string;
    
    // Format Axios errors specially
    if (limits.signal.aborted) {
        errorMessage = abortMessage(limits);
    } else if (exceedsResponseLimit(error)) {
        errorMessage = 'Upstream response exceeds the configured size limit.';
    } else if (axios.isAxiosError(error)) {
        errorMessage = formatApiError(error); 
    }
    // Handle standard errors
    else if (error instanceof Error) { 
        errorMessage = error.message; 
    }
    // Handle unexpected error types
    else { 
        errorMessage = 'Unexpected error: ' + String(error); 
    }
    
    // Return the error to the client as a tool error so the model knows the call failed
    return { isError: true, content: [{ type: "text", text: errorMessage }] };
  }
}


/**
 * Main function to start the server
 */
async function main() {
// Set up stdio transport. serveStdio picks the era from the client's opening
  // message: MCP 2026-07-28 (server/discover and per-request metadata) or a
  // 2025-era initialize handshake. Each connection gets its own server instance.
  try {
    serveStdio(() => createServer(), {
      onerror: () => console.error('MCP stdio error.'),
    });
    console.error('MCP server running on stdio.');
  } catch (error) {
    console.error("Error during server startup:", error);
    process.exit(1);
  }
}

/**
 * Cleanup function for graceful shutdown
 */
async function cleanup() {
    console.error("Shutting down MCP server...");
    process.exit(0);
}

// Register signal handlers
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

// Start the server
main().catch((error) => {
  console.error("Fatal error in main execution:", error);
  process.exit(1);
});

function exceedsResponseLimit(error: unknown): boolean {
  return axios.isAxiosError(error) && error.code === 'ERR_BAD_RESPONSE' &&
    error.message.includes('maxContentLength');
}

/** Status codes are safe to report. Upstream bodies and URLs can contain private data. */
function formatApiError(error: AxiosError): string {
  if (error.response) return 'Upstream API error ' + error.response.status + '.';
  return error.request ? 'API network error: no response received.' : 'API request setup failed.';
}
