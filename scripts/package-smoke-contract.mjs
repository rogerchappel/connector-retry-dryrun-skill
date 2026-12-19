import { readFileSync } from "node:fs";
import { assertPackageContract } from "../dist/src/package-smoke-contract.js";

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const required = [
  "dist/src/cli.js", "dist/src/cli.d.ts", "dist/src/index.js", "dist/src/index.d.ts",
  "README.md", "SKILL.md", "LICENSE", "CHANGELOG.md", "fixtures/slack-failure.json",
  "docs/RELEASE_CANDIDATE.md", "scripts/smoke.sh", "scripts/package-smoke-contract.mjs"
];
const forbidden = ["dist/src/test/core.test.js", "dist/src/test/core.test.d.ts", "src/cli.ts", "src/index.ts"];
const included = new Set();
for (const pattern of manifest.files) {
  if (pattern.endsWith("/**")) continue;
  if (pattern === "docs" || pattern === "fixtures" || pattern === "scripts") {
    const { readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const visit = (directory, prefix) => {
      for (const name of readdirSync(directory)) {
        const relative = `${prefix}/${name}`;
        const full = join(directory, name);
        if (statSync(full).isDirectory()) visit(full, relative);
        else included.add(relative);
      }
    };
    visit(pattern, pattern);
  } else included.add(pattern);
}
const expected = new Set(required);
const metadataEntries = [manifest.main, manifest.types, manifest.bin?.["connector-retry-dryrun"], manifest.exports?.["."]?.import, manifest.exports?.["."]?.types]
  .map((entry) => typeof entry === "string" ? entry.replace(/^\.\//, "") : entry);
for (const entry of metadataEntries) {
  if (typeof entry !== "string") throw new Error(`Invalid package entry point: ${entry}`);
  expected.add(entry);
}
assertPackageContract({ files: included, required: [...expected], forbidden });
console.log(`package contents contract ok: ${required.length} required files and ${metadataEntries.length} entry points`);
