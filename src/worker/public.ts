import { demoApi } from "../demo/worker";
import website from "../../website/src/worker";
import { json, withSecurityHeaders } from "./http";

type PublicEnv = { ASSETS: Fetcher };

export default {
  async fetch(request: Request, env: PublicEnv): Promise<Response> {
    const url = new URL(request.url);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!local && url.protocol !== "https:") {
      if (!["GET", "HEAD"].includes(request.method)) return json({ error: "HTTPS required." }, { status: 400 });
      url.protocol = "https:";
      url.port = "";
      return withSecurityHeaders(Response.redirect(url.toString(), 308));
    }

    if (url.pathname.startsWith("/demo/api/")) return withSecurityHeaders(demoApi(request));
    if (!["GET", "HEAD"].includes(request.method)) {
      return withSecurityHeaders(new Response("Method not allowed.", { status: 405, headers: { Allow: "GET, HEAD" } }));
    }
    if (url.pathname === "/app" || url.pathname === "/index.html") {
      return withSecurityHeaders(Response.redirect(new URL("/demo", url).toString(), 308));
    }
    if (url.pathname.startsWith("/api/") && !["/api/project", "/api/health"].includes(url.pathname)) {
      return json({ error: "Not found." }, { status: 404 });
    }
    if (url.pathname.startsWith("/demo/") && url.pathname !== "/demo/") {
      return withSecurityHeaders(new Response("Demo page not found.", { status: 404 }));
    }

    let response: Response;
    if (url.pathname === "/demo" || url.pathname === "/demo/") {
      response = withSecurityHeaders(await env.ASSETS.fetch(new Request(new URL("/app", url), { method: request.method })));
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    } else if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/fonts/") || url.pathname === "/omnidock-mark.svg") {
      response = withSecurityHeaders(await env.ASSETS.fetch(request));
    } else {
      response = await website.fetch(request, env);
    }
    if (response.headers.get("Content-Type")?.startsWith("text/html")) {
      response.headers.set("Cache-Control", "public, max-age=60, no-transform");
    }
    return response;
  }
} satisfies ExportedHandler<PublicEnv>;
