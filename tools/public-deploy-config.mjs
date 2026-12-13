const PUBLIC_CONFIG_KEYS = new Set([
  "$schema", "name", "main", "compatibility_date", "compatibility_flags",
  "keep_vars", "workers_dev", "preview_urls", "assets", "triggers", "observability"
]);
const PUBLIC_ASSET_KEYS = new Set(["binding", "directory", "run_worker_first", "not_found_handling"]);

export function deploymentTarget(argv = process.argv.slice(2), env = process.env) {
  const selfhost = argv.includes("--selfhost");
  return {
    selfhost,
    path: selfhost ? env.OMNIDOCK_CONFIG_PATH?.trim() || "wrangler.selfhost.jsonc" : "wrangler.jsonc"
  };
}

export function assertPublicDeployConfig(config) {
  if (Object.keys(config).some(key => !PUBLIC_CONFIG_KEYS.has(key)) ||
      config.main !== "src/worker/public.ts" || config.keep_vars !== false ||
      config.assets?.binding !== "ASSETS" ||
      config.assets?.directory !== "./dist/client" || config.assets?.run_worker_first !== true ||
      Object.keys(config.assets ?? {}).some(key => !PUBLIC_ASSET_KEYS.has(key)) ||
      Object.keys(config.triggers ?? {}).some(key => key !== "crons") ||
      !Array.isArray(config.triggers?.crons) || config.triggers.crons.length !== 0 ||
      config.observability?.enabled !== false ||
      Object.keys(config.observability ?? {}).some(key => key !== "enabled")) {
    throw new Error("Public deployment must use only static assets, without private bindings or scheduled handlers.");
  }
}
