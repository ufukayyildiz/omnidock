import assert from "node:assert/strict";
import test from "node:test";

test("a locally hosted demo keeps API requests on its own path and omits credentials", async () => {
  const original = { location: globalThis.location, document: globalThis.document, fetch: globalThis.fetch };
  try {
    globalThis.location = { pathname: "/tools/sample/demo" };
    globalThis.document = { querySelector: selector => ({ content: selector.includes("demo-base") ? "/tools/sample/demo" : "/tools/sample" }) };
    const requests = [];
    globalThis.fetch = async (url, init) => { requests.push({ url, init }); return new Response("{}"); };
    const context = await import("../src/ui/workspace-context.ts?hosted-demo");
    assert.equal(context.isDemoMode, true);
    assert.equal(context.demoExitPath, "/tools/sample");
    await context.workspaceFetch("/api/bootstrap", { credentials: "include" });
    await context.workspaceFetch("/api/conversions/admin/overview");
    assert.deepEqual(requests.map(row => [row.url, row.init.credentials]), [
      ["/tools/sample/demo/api/bootstrap", "omit"],
      ["/tools/sample/demo/api/conversions/admin/overview", "omit"]
    ]);
    globalThis.document = { querySelector: () => ({ content: "https://outside.example" }) };
    globalThis.location = { pathname: "/demo" };
    const fallback = await import("../src/ui/workspace-context.ts?invalid-demo-location");
    assert.equal(fallback.demoBasePath, "/demo");
    assert.equal(fallback.demoExitPath, "/");
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
