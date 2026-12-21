// Copies the /v1 part of the runtime's device OpenAPI spec and the /v1
// contract fixtures into this repo. Until sdk-effect publishes the spec and
// fixtures as release assets, they come from a checkout of the Oz runtime:
//
//   node scripts/vendor.mjs <device.json> <fixtures dir>
//
// Only /v1 paths and the schemas they reach are kept. The rest of the device
// spec is internal and not part of the public contract.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

const FIXTURES = [
  "audio-meta.json",
  "audio-uploaded.json",
  "transcripts-accepted.json",
  "transcripts-conflict.json",
  "transcripts-duplicate.json",
  "transcripts-request.json",
];

const [specPath, fixturesDir] = process.argv.slice(2);
if (!(specPath && fixturesDir)) {
  console.error("usage: node scripts/vendor.mjs <device.json> <fixtures dir>");
  process.exit(2);
}

const spec = JSON.parse(readFileSync(specPath, "utf8"));
const paths = Object.fromEntries(
  Object.entries(spec.paths).filter(([path]) => path.startsWith("/v1/")),
);

const schemas = spec.components.schemas;
const keep = new Set();
const visit = (node) => {
  if (Array.isArray(node)) {
    for (const item of node) visit(item);
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") {
        const name = value.replace("#/components/schemas/", "");
        if (!keep.has(name)) {
          keep.add(name);
          visit(schemas[name]);
        }
      } else {
        visit(value);
      }
    }
  }
};
visit(paths);

const usedSchemes = new Set(
  Object.values(paths).flatMap((item) =>
    Object.values(item).flatMap((op) => (op.security ?? []).flatMap((s) => Object.keys(s))),
  ),
);

const out = {
  openapi: spec.openapi,
  info: spec.info,
  paths,
  components: {
    schemas: Object.fromEntries([...keep].sort().map((name) => [name, schemas[name]])),
    securitySchemes: Object.fromEntries(
      Object.entries(spec.components.securitySchemes).filter(([name]) => usedSchemes.has(name)),
    ),
  },
};
writeFileSync("openapi/v1.json", `${JSON.stringify(out, null, 2)}\n`);

for (const name of FIXTURES) {
  copyFileSync(join(fixturesDir, name), join("fixtures", name));
}
console.log(`openapi/v1.json: ${Object.keys(paths).length} paths, ${keep.size} schemas`);
