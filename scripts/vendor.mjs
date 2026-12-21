// Copies the /v1 spec and the conformance fixtures from an sdk-effect
// release into this repo, unchanged:
//
//   node scripts/vendor.mjs <dir>
//
// <dir> holds the release's openapi/v1.json and fixtures/ (the unpacked
// contract.tar.gz asset, or an sdk-effect checkout at the release tag).
// The spec's info block, paths and schemas come from sdk-effect as is.
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const [dir] = process.argv.slice(2);
if (!dir) {
  console.error("usage: node scripts/vendor.mjs <sdk-effect release dir>");
  process.exit(2);
}

copyFileSync(join(dir, "openapi/v1.json"), "openapi/v1.json");
const fixtures = readdirSync(join(dir, "fixtures")).filter((name) => name.endsWith(".json"));
if (fixtures.length === 0) {
  console.error(`no fixtures in ${join(dir, "fixtures")}`);
  process.exit(1);
}
// A fixture the release dropped must not linger and keep passing tests.
for (const name of readdirSync("fixtures")) {
  if (name.endsWith(".json") && !fixtures.includes(name)) rmSync(join("fixtures", name));
}
for (const name of fixtures) {
  copyFileSync(join(dir, "fixtures", name), join("fixtures", name));
}
console.log(`openapi/v1.json and ${fixtures.length} fixtures copied from ${dir}`);
