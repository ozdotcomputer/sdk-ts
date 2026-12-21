/**
 * Zero-dependency TypeScript client for the Oz `/v1` device wire.
 *
 * `createClient` is the entry point. Types come from the OpenAPI spec in
 * `openapi/v1.json` and are regenerated with `pnpm generate`.
 */
export * from "./client.ts";
export * from "./generated.ts";
export { VERSION } from "./version.ts";
