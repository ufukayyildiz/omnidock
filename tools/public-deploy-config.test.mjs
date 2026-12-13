import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertPublicDeployConfig, deploymentTarget } from "./public-deploy-config.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(fs.readFileSync(path.join(root, "wrangler.jsonc"), "utf8"));

test("default public build and legacy deploy command cannot restore private resources", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnidock-public-deploy-"));
  try {
    fs.writeFileSync(path.join(dir, "wrangler.jsonc"), JSON.stringify(config));
    const privateConfig = { ...config, name: "example-private-worker", main: "src/worker/index.ts", keep_vars: true };
    fs.writeFileSync(path.join(dir, "wrangler.selfhost.jsonc"), JSON.stringify(privateConfig));
    const networkCheck = path.join(dir, "no-network.mjs");
    fs.writeFileSync(networkCheck, `import fs from "node:fs";
globalThis.fetch = async () => { fs.writeFileSync(${JSON.stringify(path.join(dir, "unexpected-network"))}, "called"); throw new Error("Unexpected network access"); };`);
    fs.writeFileSync(path.join(dir, "npx"), `#!/usr/bin/env node
require("node:fs").appendFileSync(${JSON.stringify(path.join(dir, "commands.jsonl"))}, JSON.stringify(process.argv.slice(2)) + "\\n");`, { mode: 0o700 });
    const env = {
      ...process.env, PATH: dir + path.delimiter + process.env.PATH,
      NODE_OPTIONS: "", OMNIDOCK_CONFIG_PATH: "wrangler.selfhost.jsonc",
      OMNIDOCK_D1_DATABASE_ID: "11111111-1111-1111-1111-111111111111",
      OMNIDOCK_R2_BUCKET_NAME: "example-private-mail",
      OMNIDOCK_EXTRA_R2_BUCKETS: "EXAMPLE_FILES:example-private-files",
      CLOUDFLARE_API_TOKEN: "example-test-token", CLOUDFLARE_ACCOUNT_ID: "example-test-account",
      WORKER_SCRIPT_NAME: "example-private-worker", OMNIDOCK_DEPLOY_DRY_RUN: "1"
    };
    for (const script of ["prepare-deploy-config.mjs", "validate-deploy-config.mjs", "deploy-preserving-bindings.mjs"]) {
      const result = spawnSync(process.execPath, ["--import", networkCheck, path.join(root, "tools", script)], { cwd: dir, env, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "wrangler.jsonc"), "utf8")), config);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "wrangler.selfhost.jsonc"), "utf8")), privateConfig);
    assert.equal(fs.existsSync(path.join(dir, "unexpected-network")), false);
    assert.equal(fs.existsSync(path.join(dir, ".wrangler.omnidock.generated.jsonc")), false);
    assert.deepEqual(fs.readFileSync(path.join(dir, "commands.jsonl"), "utf8").trim().split("\n").map(JSON.parse), [
      ["wrangler", "deploy", "--config", "wrangler.jsonc", "--dry-run"]
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("public installation metadata requests no database, bucket or AI resources", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(pkg.cloudflare.products, ["Workers"]);
  assert.equal(Object.hasOwn(pkg.cloudflare, "bindings"), false);
});

test("public deployment rejects extra bindings, preserved variables and cron triggers", () => {
  assert.doesNotThrow(() => assertPublicDeployConfig(config));
  for (const key of ["d1_databases", "r2_buckets", "send_email", "ai", "queues", "services", "vars", "unsafe", "tail_consumers"]) {
    assert.throws(() => assertPublicDeployConfig({ ...config, [key]: [] }));
  }
  assert.throws(() => assertPublicDeployConfig({ ...config, keep_vars: true }));
  assert.throws(() => assertPublicDeployConfig({ ...config, triggers: { crons: ["* * * * *"] } }));
  assert.throws(() => assertPublicDeployConfig({ ...config, assets: { ...config.assets, directory: "." } }));
  assert.throws(() => assertPublicDeployConfig({ ...config, observability: { enabled: false, logs: { enabled: true } } }));
  assert.throws(() => assertPublicDeployConfig({ ...config, main: "src/worker/index.ts" }));
});

test("private configuration requires an explicit command flag", () => {
  const env = { OMNIDOCK_CONFIG_PATH: "custom-private.jsonc" };
  assert.deepEqual(deploymentTarget([], env), { selfhost: false, path: "wrangler.jsonc" });
  assert.deepEqual(deploymentTarget(["--selfhost"], env), { selfhost: true, path: "custom-private.jsonc" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnidock-explicit-selfhost-"));
  try {
    const privatePath = path.join(dir, "custom-private.jsonc");
    fs.writeFileSync(privatePath, JSON.stringify({ main: "src/worker/index.ts", name: "example-private-workspace" }));
    const result = spawnSync(process.execPath, [path.join(root, "tools/prepare-deploy-config.mjs"), "--selfhost"], {
      cwd: dir, encoding: "utf8",
      env: { ...process.env, OMNIDOCK_CONFIG_PATH: privatePath, OMNIDOCK_D1_DATABASE_ID: "11111111-1111-1111-1111-111111111111", OMNIDOCK_R2_BUCKET_NAME: "example-private-mail" }
    });
    assert.equal(result.status, 0, result.stderr);
    const prepared = JSON.parse(fs.readFileSync(privatePath, "utf8"));
    assert.equal(prepared.d1_databases[0].binding, "DB");
    assert.equal(prepared.r2_buckets[0].binding, "MAIL_BUCKET");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
