import { type Operations, operations, type Problem } from "./generated.ts";
import { VERSION } from "./version.ts";

/** Sent on every request. Names the client and version, nothing else. */
export const USER_AGENT = `sdk-ts/${VERSION}`;

export interface ClientOptions {
  /** Runtime URL, such as `https://runtime.example.com`. Paths are appended to it. */
  readonly baseUrl: string | URL;
  /** Device token. Sent as `Authorization: Bearer <token>`. */
  readonly token: string;
  /** Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch;
}

export interface RequestOptions {
  readonly signal?: AbortSignal;
}

/**
 * A non-2xx answer. `problem` is the RFC 9457 body when the runtime sent one;
 * a proxy or load balancer in front of it may not.
 */
export class OzApiError extends Error {
  override readonly name = "OzApiError";
  readonly status: number;
  /** Stable problem code, such as `conflict`. Branch on this, not on `message`. */
  readonly code: string | undefined;
  readonly problem: Problem | undefined;
  /** Seconds to wait before retrying, from the problem or `Retry-After`. */
  readonly retryAfter: number | undefined;

  constructor(status: number, problem: Problem | undefined, retryAfter: number | undefined) {
    super(problem?.detail ?? problem?.title ?? `HTTP ${status}`);
    this.status = status;
    this.code = problem?.code;
    this.problem = problem;
    this.retryAfter = retryAfter;
  }
}

type Name = keyof Operations;
type Request<N extends Name> = Operations[N]["request"];
type Response<N extends Name> = Operations[N]["response"];

export interface Client {
  /**
   * Sends one chunk of turns you transcribed yourself. Safe to retry: the same
   * device, `capture_start` instant and `stream` with the same body answers
   * `duplicate: true`; with a different body it fails with code `conflict`.
   */
  transcripts(
    body: Request<"transcripts">,
    options?: RequestOptions,
  ): Promise<Response<"transcripts">>;
  /** Uploads one audio chunk for the runtime to transcribe. */
  audio(body: Request<"audio">, options?: RequestOptions): Promise<Response<"audio">>;
  /** Reports device status. */
  heartbeat(body: Request<"heartbeat">, options?: RequestOptions): Promise<Response<"heartbeat">>;
  /** Reads device settings and the group profile. */
  config(options?: RequestOptions): Promise<Response<"config">>;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const createClient = (options: ClientOptions): Client => {
  const base = new URL(options.baseUrl);
  // The token is a device credential; never send it in clear text to a remote host.
  if (base.protocol !== "https:" && !(base.protocol === "http:" && LOOPBACK.has(base.hostname))) {
    throw new TypeError("baseUrl must use https (http is allowed for localhost only)");
  }
  if (options.token === "") {
    throw new TypeError("token is empty");
  }
  const doFetch = options.fetch ?? globalThis.fetch;

  const call = async <N extends Name>(
    name: N,
    body: BodyInit | undefined,
    requestOptions: RequestOptions | undefined,
  ): Promise<Response<N>> => {
    const op = operations[name];
    const headers = new Headers({
      accept: "application/json, application/problem+json",
      authorization: `Bearer ${options.token}`,
      "user-agent": USER_AGENT,
    });
    // multipart/form-data sets its own boundary from the FormData body.
    if (op.contentType === "application/json") {
      headers.set("content-type", "application/json");
    }
    const init: RequestInit = { method: op.method, headers };
    if (body !== undefined) init.body = body;
    if (requestOptions?.signal) init.signal = requestOptions.signal;

    const url = new URL(`${base.pathname.replace(/\/$/, "")}${op.path}`, base);
    const res = await doFetch(url, init);
    if (res.ok) {
      // Typed by the spec; responses are not validated at runtime, and unknown
      // fields pass through untouched.
      const parsed: Response<N> = await res.json();
      return parsed;
    }
    throw await toError(res);
  };

  return {
    transcripts: (body, o) => call("transcripts", JSON.stringify(body), o),
    audio: (body, o) => {
      const form = new FormData();
      form.set("audio", body.audio);
      form.set("meta", JSON.stringify(body.meta));
      return call("audio", form, o);
    },
    heartbeat: (body, o) => call("heartbeat", JSON.stringify(body), o),
    config: (o) => call("config", undefined, o),
  };
};

const isProblem = (value: unknown): value is Problem =>
  typeof value === "object" &&
  value !== null &&
  "code" in value &&
  typeof value.code === "string" &&
  "type" in value &&
  typeof value.type === "string";

const toError = async (res: globalThis.Response): Promise<OzApiError> => {
  let problem: Problem | undefined;
  if (res.headers.get("content-type")?.includes("json")) {
    const body: unknown = await res.json().catch(() => undefined);
    if (isProblem(body)) problem = body;
  }
  const fromBody = problem && "retry_after" in problem ? problem.retry_after : undefined;
  const header = Number(res.headers.get("retry-after") ?? Number.NaN);
  const retryAfter = fromBody ?? (Number.isFinite(header) ? header : undefined);
  return new OzApiError(res.status, problem, retryAfter);
};
