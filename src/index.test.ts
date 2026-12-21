import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { VERSION } from "./index.ts";

test("VERSION matches package.json", () => {
  const pkg: unknown = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.ok(typeof pkg === "object" && pkg !== null && "version" in pkg);
  assert.equal(VERSION, pkg.version);
});
