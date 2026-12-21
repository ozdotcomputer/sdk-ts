# sdk-ts

Zero-dependency TypeScript client for the Oz `/v1` device wire. Work in
progress; nothing is published yet.

## What we collect

- What this code sends: only what you configure, to the runtime you point it
  at, plus a `User-Agent` naming the client and version.
- What it never sends: no telemetry, no analytics, nothing to third parties.
- What happens on our side: server-side metrics only, never transcript text or
  audio.

Full text: <https://oz.computer/what-we-collect>.

## License

Apache 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
