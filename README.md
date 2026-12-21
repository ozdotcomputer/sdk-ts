# sdk-ts

Zero-dependency TypeScript client for the Oz `/v1` device wire. Types are
generated from the OpenAPI spec in [`openapi/v1.json`](openapi/v1.json); the
contract fixtures in [`fixtures/`](fixtures) run in CI.

Docs: <https://docs.oz.computer>. API reference: <https://docs.oz.computer/api/>.

```sh
pnpm add @ozdotcomputer/sdk-ts
```

Node 26 or later. It uses the global `fetch`, `FormData` and `Blob`, so it
also runs in Deno, Bun and browsers. Browsers do not let scripts set
`User-Agent`, so there the browser's own value is sent instead.

## Send transcripts

No hardware needed: transcribe audio yourself and send the turns. One request
carries one chunk.

```ts
import { createClient, OzApiError } from "@ozdotcomputer/sdk-ts";

const oz = createClient({
  baseUrl: "https://runtime.example.com",
  token: process.env.OZ_DEVICE_TOKEN ?? "",
});

const res = await oz.transcripts({
  capture_start: { kind: "instant", at: "2026-12-08T09:15:00.25-03:00" },
  duration_ms: 8400,
  clock_synced: true,
  turns: [{ text: "Example line one.", start_ms: 0, end_ms: 2900 }],
  transcriber: { provider: "whisper.cpp", model: "large-v3" },
});
// { chunk_id, duplicate, appended, discarded, turns_count }
```

Retries are safe. The runtime matches a repeat by device, `capture_start`
instant and `stream`. The same body answers `duplicate: true` and writes
nothing new. A different body fails with code `conflict`. There is no
`Idempotency-Key` header.

## Other endpoints

| Method                   | Endpoint                   | Does                                                              |
| ------------------------ | -------------------------- | ----------------------------------------------------------------- |
| `audio({ audio, meta })` | `POST /v1/audio`           | Uploads one audio chunk (multipart) for the runtime to transcribe |
| `heartbeat(status)`      | `PUT /v1/device/heartbeat` | Reports device status                                             |
| `config()`               | `GET /v1/device/config`    | Reads device settings and the group profile                       |

Every method takes an optional `{ signal }` last.

## Errors

A non-2xx answer throws `OzApiError`. When the runtime sent an RFC 9457
problem, `code` is its stable code (`invalid_request`, `conflict`,
`rate_limited`, `upgrade_required` and so on) and `problem` is the body.
Branch on `code`, never on `message`. `retryAfter` is set from the problem or
the `Retry-After` header.

`baseUrl` must be `https`, except for `localhost`, because every request
carries the device token.

## Compatibility

The client follows the `/v1` spec from
[`sdk-effect`](https://github.com/ozdotcomputer/sdk-effect). Inside `v1` the
wire only grows: new endpoints, optional fields, new enum values. Responses are
not validated at runtime, and unknown fields pass through.

Fixes go to the latest release only. A release with a known security problem
gets an advisory and a cutoff date, after which runtimes answer it with
`426 Upgrade Required`.

## What we collect

- What this code sends: only what you configure, to the runtime you point it
  at, plus a `User-Agent` naming the client and version (`sdk-ts/X.Y.Z`).
- What it never sends: no telemetry, no analytics, nothing to third parties.
- What happens on our side: server-side metrics only, never transcript text or
  audio.

Full text: <https://docs.oz.computer/what-we-collect/>. Hosted runtimes: <https://oz.computer/data-policy>.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Contract changes start as an issue in
`sdk-effect`. Commits need a DCO sign-off. Security reports go through
[SECURITY.md](SECURITY.md), not public issues.

## License

Apache 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
