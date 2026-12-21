// Conformance: every contract fixture matches the vendored spec, and the
// client sends and reads them byte for byte.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";
import { describe, test } from "node:test";
import { createClient, OzApiError, USER_AGENT } from "./client.ts";
import type { AudioMeta, TranscriptsPayload } from "./generated.ts";
import { VERSION } from "./version.ts";

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
type Schema = { readonly [key: string]: Json };

const readJson = (path: string): Json =>
  JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

const spec = readJson("openapi/v1.json");
const fixture = (name: string): Json => readJson(`fixtures/${name}.json`);

const isObject = (v: Json | undefined): v is Schema =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const at = (v: Json | undefined, ...keys: string[]): Json | undefined =>
  keys.reduce<Json | undefined>((node, key) => (isObject(node) ? node[key] : undefined), v);
const schemaAt = (...keys: string[]): Schema => {
  const node = at(spec, ...keys);
  assert.ok(isObject(node), `no schema at ${keys.join("/")}`);
  return node;
};
const component = (name: string): Schema => schemaAt("components", "schemas", name);

/**
 * The JSON Schema subset the spec uses. Returns the paths that fail, so a
 * failing fixture names the field.
 */
const validate = (schema: Schema, value: Json, path = "$"): string[] => {
  const ref = schema["$ref"];
  if (typeof ref === "string") {
    return validate(component(ref.replace("#/components/schemas/", "")), value, path);
  }
  const not = schema["not"];
  if (isObject(not) && Object.keys(not).length === 0) return [`${path}: must be absent`];
  const anyOf = schema["anyOf"] ?? schema["oneOf"];
  if (Array.isArray(anyOf)) {
    const ok = anyOf.some((s) => isObject(s) && validate(s, value, path).length === 0);
    return ok ? [] : [`${path}: matches no anyOf branch`];
  }
  const errors: string[] = [];
  const fail = (why: string) => errors.push(`${path}: ${why}`);
  const enumValues = schema["enum"];
  if (Array.isArray(enumValues) && !enumValues.includes(value)) fail("not in enum");

  switch (schema["type"]) {
    case "string": {
      if (typeof value !== "string") return [`${path}: not a string`];
      const media = schema["contentMediaType"];
      const content = schema["contentSchema"];
      if (media === "application/json" && isObject(content)) {
        errors.push(...validate(content, JSON.parse(value), path));
      }
      const pattern = schema["pattern"];
      if (typeof pattern === "string" && !new RegExp(pattern, "u").test(value)) fail("pattern");
      const max = schema["maxLength"];
      if (typeof max === "number" && value.length > max) fail("too long");
      const min = schema["minLength"];
      if (typeof min === "number" && value.length < min) fail("too short");
      break;
    }
    case "integer":
    case "number": {
      if (typeof value !== "number") return [`${path}: not a number`];
      if (schema["type"] === "integer" && !Number.isInteger(value)) fail("not an integer");
      const max = schema["maximum"];
      if (typeof max === "number" && value > max) fail("above maximum");
      const min = schema["minimum"];
      if (typeof min === "number" && value < min) fail("below minimum");
      break;
    }
    case "boolean":
      if (typeof value !== "boolean") fail("not a boolean");
      break;
    case "null":
      if (value !== null) fail("not null");
      break;
    case "array": {
      if (!Array.isArray(value)) return [`${path}: not an array`];
      const max = schema["maxItems"];
      if (typeof max === "number" && value.length > max) fail("too many items");
      const min = schema["minItems"];
      if (typeof min === "number" && value.length < min) fail("too few items");
      const items = schema["items"];
      if (isObject(items)) {
        value.forEach((item: Json, i: number) => {
          errors.push(...validate(items, item, `${path}[${i}]`));
        });
      }
      break;
    }
    case "object": {
      if (!isObject(value)) return [`${path}: not an object`];
      const props = isObject(schema["properties"]) ? schema["properties"] : {};
      const required = schema["required"];
      if (Array.isArray(required)) {
        for (const key of required) {
          if (typeof key === "string" && !(key in value)) fail(`missing ${key}`);
        }
      }
      for (const [key, item] of Object.entries(value)) {
        const propSchema = props[key];
        if (isObject(propSchema)) {
          errors.push(...validate(propSchema, item, `${path}.${key}`));
        } else if (schema["additionalProperties"] === false) {
          fail(`unexpected ${key}`);
        }
      }
      break;
    }
    default:
      break;
  }
  return errors;
};

/** Narrows a fixture to its generated type by checking it against the spec. */
function conforms<T extends Json>(schema: Schema, value: Json): asserts value is T {
  assert.deepEqual(validate(schema, value), []);
}

const okSchema = (path: string, method: string): Schema =>
  schemaAt("paths", path, method, "responses", "200", "content", "application/json", "schema");
const problemSchema = (path: string, method: string, status: string): Schema =>
  schemaAt(
    "paths",
    path,
    method,
    "responses",
    status,
    "content",
    "application/problem+json",
    "schema",
  );
const requestSchema = (path: string, method: string, media: string): Schema =>
  schemaAt("paths", path, method, "requestBody", "content", media, "schema");

describe("fixtures match the spec", () => {
  const cases: [string, Schema][] = [
    ["transcripts-request", requestSchema("/v1/transcripts", "post", "application/json")],
    ["transcripts-accepted", okSchema("/v1/transcripts", "post")],
    ["transcripts-duplicate", okSchema("/v1/transcripts", "post")],
    ["transcripts-conflict", problemSchema("/v1/transcripts", "post", "409")],
    ["audio-meta", component("AudioMeta")],
    ["audio-uploaded", okSchema("/v1/audio", "post")],
  ];
  for (const [name, schema] of cases) {
    test(name, () => {
      assert.deepEqual(validate(schema, fixture(name)), []);
    });
  }

  test("the validator rejects a broken request", () => {
    const request = fixture("transcripts-request");
    assert.ok(isObject(request));
    const broken = { ...request, turns: [] };
    const schema = requestSchema("/v1/transcripts", "post", "application/json");
    assert.deepEqual(validate(schema, broken), ["$.turns: too few items"]);
  });
});

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: BodyInit | null | undefined;
}

const fakeFetch = (status: number, body: Json, contentType = "application/json") => {
  const sent: Sent[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    sent.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: init?.body,
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": contentType },
    });
  };
  return { sent, fetchImpl };
};

const TOKEN = "THISISAVERYLONGANDVERYOBVIOUSTESTVALUE";
const BASE = "https://runtime.example.test";

describe("client", () => {
  const transcriptsRequest = requestSchema("/v1/transcripts", "post", "application/json");

  test("transcripts sends the fixture and reads the accepted answer", async () => {
    const { sent, fetchImpl } = fakeFetch(200, fixture("transcripts-accepted"));
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fetchImpl });
    const payload = fixture("transcripts-request");
    conforms<TranscriptsPayload>(transcriptsRequest, payload);

    const res = await client.transcripts(payload);

    assert.deepEqual(res, fixture("transcripts-accepted"));
    const [req] = sent;
    assert.ok(req);
    assert.equal(req.url, `${BASE}/v1/transcripts`);
    assert.equal(req.method, "POST");
    assert.equal(req.headers.get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(req.headers.get("content-type"), "application/json");
    assert.equal(req.headers.get("idempotency-key"), null);
    assert.equal(typeof req.body, "string");
    assert.deepEqual(JSON.parse(String(req.body)), fixture("transcripts-request"));
  });

  test("a repeat reads the duplicate answer", async () => {
    const { fetchImpl } = fakeFetch(200, fixture("transcripts-duplicate"));
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fetchImpl });
    const payload = fixture("transcripts-request");
    conforms<TranscriptsPayload>(transcriptsRequest, payload);
    const res = await client.transcripts(payload);
    assert.equal(res.duplicate, true);
    assert.equal(res.appended, 0);
  });

  test("a conflict throws OzApiError with the problem", async () => {
    const { fetchImpl } = fakeFetch(
      409,
      fixture("transcripts-conflict"),
      "application/problem+json",
    );
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fetchImpl });
    const payload = fixture("transcripts-request");
    conforms<TranscriptsPayload>(transcriptsRequest, payload);
    const err = await client.transcripts(payload).then(
      () => assert.fail("expected a rejection"),
      (e: unknown) => e,
    );
    assert.ok(err instanceof OzApiError);
    assert.equal(err.status, 409);
    assert.equal(err.code, "conflict");
    assert.deepEqual(err.problem, fixture("transcripts-conflict"));
  });

  test("audio sends multipart with the meta fixture as JSON", async () => {
    const { sent, fetchImpl } = fakeFetch(200, fixture("audio-uploaded"));
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fetchImpl });
    const meta = fixture("audio-meta");
    conforms<AudioMeta>(component("AudioMeta"), meta);
    const audio = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/ogg" });

    const res = await client.audio({ audio, meta });

    assert.deepEqual(res, fixture("audio-uploaded"));
    const [req] = sent;
    assert.ok(req);
    assert.equal(req.url, `${BASE}/v1/audio`);
    assert.ok(req.body instanceof FormData);
    assert.deepEqual(JSON.parse(String(req.body.get("meta"))), fixture("audio-meta"));
    const sentAudio = req.body.get("audio");
    assert.ok(sentAudio instanceof Blob);
    assert.equal(sentAudio.size, 3);
    // fetch sets the multipart boundary itself.
    assert.equal(req.headers.get("content-type"), null);
  });

  test("User-Agent is sdk-ts/<version> and nothing else", async () => {
    const { sent, fetchImpl } = fakeFetch(200, {});
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fetchImpl });
    await client.config();
    assert.equal(USER_AGENT, `sdk-ts/${VERSION}`);
    assert.equal(sent[0]?.headers.get("user-agent"), `sdk-ts/${VERSION}`);
    assert.equal(sent[0]?.method, "GET");
    assert.equal(sent[0]?.url, `${BASE}/v1/device/config`);
  });

  test("a path prefix on baseUrl is kept", async () => {
    const { sent, fetchImpl } = fakeFetch(200, {});
    const client = createClient({ baseUrl: `${BASE}/oz/`, token: TOKEN, fetch: fetchImpl });
    await client.config();
    assert.equal(sent[0]?.url, `${BASE}/oz/v1/device/config`);
  });

  test("retry_after comes from the problem, else Retry-After", async () => {
    const limited = {
      type: "https://oz.computer/problems/rate_limited",
      code: "rate_limited",
      status: 429,
      retry_after: 7,
    };
    const fromBody = fakeFetch(429, limited, "application/problem+json");
    const client = createClient({ baseUrl: BASE, token: TOKEN, fetch: fromBody.fetchImpl });
    const err = await client.config().catch((e: unknown) => e);
    assert.ok(err instanceof OzApiError);
    assert.equal(err.retryAfter, 7);

    const plain: typeof fetch = async () =>
      new Response("<html>bad gateway</html>", {
        status: 502,
        headers: { "content-type": "text/html", "retry-after": "3" },
      });
    const err2 = await createClient({ baseUrl: BASE, token: TOKEN, fetch: plain })
      .config()
      .catch((e: unknown) => e);
    assert.ok(err2 instanceof OzApiError);
    assert.equal(err2.status, 502);
    assert.equal(err2.code, undefined);
    assert.equal(err2.retryAfter, 3);
  });

  test("refuses http to a remote host and an empty token", () => {
    assert.throws(() => createClient({ baseUrl: "http://runtime.example.test", token: TOKEN }));
    assert.throws(() => createClient({ baseUrl: BASE, token: "" }));
    assert.doesNotThrow(() => createClient({ baseUrl: "http://localhost:8787", token: TOKEN }));
  });
});

test("src/generated.ts matches openapi/v1.json", () => {
  execFileSync(process.execPath, ["scripts/generate.mjs", "--check"], {
    cwd: new URL("..", import.meta.url),
    stdio: "pipe",
  });
});
