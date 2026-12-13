const PUBLIC_CONFIG_KEYS = new Set([
  "$schema", "name", "main", "compatibility_date", "compatibility_flags",
  "keep_vars", "workers_dev", "preview_urls", "assets", "triggers", "observability"
]);

export function assertPublicDeployConfig(config) {
  if (Object.keys(config).some(key => !PUBLIC_CONFIG_KEYS.has(key)) ||
      config.main !== "src/worker/public.ts" || config.keep_vars !== false ||
      config.assets?.binding !== "ASSETS" ||
      Object.keys(config.triggers ?? {}).some(key => key !== "crons") ||
      !Array.isArray(config.triggers?.crons) || config.triggers.crons.length !== 0 ||
      config.observability?.enabled !== false) {
    throw new Error("Public deployment must use only static assets, without private bindings or scheduled handlers.");
  }
}
