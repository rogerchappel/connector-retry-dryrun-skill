#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workspace = mkdtempSync(join(tmpdir(), "connector-retry-package-smoke-"));

try {
  const output = execFileSync("npm", ["pack", "--json", "--pack-destination", workspace], {
    encoding: "utf8"
  });
  const [pack] = JSON.parse(output);
  const packageRoot = join(workspace, "package");
  const archive = join(workspace, pack.filename);
  execFileSync("tar", ["-xzf", archive, "-C", workspace]);
  const files = new Set(pack.files.map((file) => file.path));

  const required = [
    "dist/src/cli.js", "dist/src/cli.d.ts", "dist/src/index.js", "dist/src/index.d.ts", "README.md",
    "SKILL.md", "LICENSE", "CHANGELOG.md", "fixtures/slack-failure.json",
    "docs/RELEASE_CANDIDATE.md", "scripts/smoke.sh"
  ];
  const forbidden = ["dist/src/test/core.test.js", "dist/src/test/core.test.d.ts", "src/cli.ts", "src/index.ts"];
  const missing = required.filter((file) => !files.has(file));
  const unexpected = forbidden.filter((file) => files.has(file));

  if (missing.length || unexpected.length) {
    if (missing.length) console.error(`Package smoke failed; missing files:\n${missing.join("\n")}`);
    if (unexpected.length) console.error(`Package smoke failed; unexpectedly packed:\n${unexpected.join("\n")}`);
    process.exit(1);
  }

  const manifest = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  const packedManifest = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8"));
  const expectedMetadata = {
    name: manifest.name,
    version: manifest.version,
    main: manifest.main,
    types: manifest.types,
    exports: manifest.exports,
    bin: manifest.bin
  };
  for (const [key, value] of Object.entries(expectedMetadata)) {
    if (value === undefined || JSON.stringify(packedManifest[key]) !== JSON.stringify(value)) {
      throw new Error(`Packed package has invalid ${key}: expected ${JSON.stringify(value)}, got ${JSON.stringify(packedManifest[key])}`);
    }
  }
  for (const entry of [manifest.main, manifest.types, manifest.bin?.["connector-retry-dryrun"], manifest.exports?.["."]?.import, manifest.exports?.["."]?.types]) {
    const normalizedEntry = typeof entry === "string" ? entry.replace(/^\.\//, "") : entry;
    if (typeof normalizedEntry !== "string" || !files.has(normalizedEntry)) throw new Error(`Package entry point is missing from tarball: ${entry}`);
  }
  if (!pack.filename.startsWith(`${manifest.name.replaceAll("/", "-")}-${manifest.version}.`)) {
    throw new Error(`Unexpected package filename ${pack.filename} for ${manifest.name}@${manifest.version}`);
  }

  execFileSync("npm", ["init", "--yes"], { cwd: workspace, stdio: "ignore" });
  execFileSync("npm", ["install", "--ignore-scripts", archive], { cwd: workspace, stdio: "ignore" });
  const probe = join(workspace, "probe.mjs");
  writeFileSync(probe, `
import { planFromLog } from "connector-retry-dryrun-skill";
const plan = planFromLog("smoke", { connector: "github", action: "issues.get" });
if (plan.classification !== "safe") throw new Error(JSON.stringify(plan));
`);
  execFileSync(process.execPath, [probe], { cwd: workspace, stdio: "inherit" });

  const fixture = join(workspace, "node_modules", manifest.name, "fixtures", "slack-failure.json");
  const cli = join(workspace, "node_modules", ".bin", "connector-retry-dryrun");
  const cliOutputPath = join(workspace, "cli-plan.json");
  execFileSync(cli, ["plan", fixture, "--json", cliOutputPath], { cwd: workspace, encoding: "utf8" });
  const cliOutput = readFileSync(cliOutputPath, "utf8");
  const plan = JSON.parse(cliOutput);
  if (!plan || typeof plan !== "object" || Array.isArray(plan) || plan.classification !== "needs_idempotency_key" || typeof plan.action !== "string" || typeof plan.source !== "string" || typeof plan.approval !== "string" || !Array.isArray(plan.nextSteps) || plan.nextSteps.length === 0) {
    throw new Error(`Packed CLI returned an invalid structured plan:\n${cliOutput}`);
  }
  console.log(`package smoke ok: ${pack.filename} includes ${pack.files.length} files; package metadata, entry points, library and structured CLI probes passed`);
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
