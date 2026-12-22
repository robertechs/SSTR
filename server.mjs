import { createServer } from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";
import { readFile } from "node:fs/promises";
import { startWalletWatcher } from "./lib/wallet-orders.mjs";
const types = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  png: "image/png",
  ico: "image/x-icon",
  md: "text/plain",
  txt: "text/plain",
};
const routes = [
  "",
  "supply",
  "strategy",
  "chart",
  "accounts",
  "acquisitions",
  "orders",
  "about",
  "item",
];
const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 5174);
config({ path: [".env.development.local", ".env"], quiet: true });

async function callApi(req, res) {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (!pathname.startsWith("/api/")) return false;
  if (!/^\/api\/(?:admin\/)?[a-z-]+$/.test(pathname)) return false;
  const file = join(root, pathname.slice(1) + ".js");
  if (!existsSync(file)) return false;
  try {
    const handler = await import(pathToFileURL(file).href);
    const method = req.method === "HEAD" ? "GET" : req.method;
    if (!handler[method]) {
      res.writeHead(405).end();
      return true;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method,
      headers: req.headers,
      body: method === "GET" ? undefined : body,
    });
    const response = await handler[method](request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Local API request failed." }));
  }
  return true;
}
createServer(async (req, res) => {
  try {
    if (await callApi(req, res)) return;
    let name = new URL(req.url, "http://localhost").pathname.slice(1);
    if (name.endsWith("/") && (routes.includes(name.slice(0, -1)) || name === "hoards/" || name === "watchlist/" || name === "strategy/")) {
      res.writeHead(302, { Location: "/" + name.slice(0, -1) });
      res.end();
      return;
    }
    if (name === "hoards") {
      res.writeHead(302, { Location: "/accounts" });
      res.end();
      return;
    }
    if (name === "watchlist") {
      res.writeHead(302, { Location: "/supply" });
      res.end();
      return;
    }
    if (name === "strategy") {
      res.writeHead(302, { Location: "/" });
      res.end();
      return;
    }
    if (routes.includes(name) || /^acquisitions\/[A-Za-z0-9._-]+$/.test(name)) name = "index.html";
    if (
      !/^(assets\/(fonts\/)?[a-z0-9-]+\.(woff2|png|txt)|index\.html|app\.js|history\.js|style\.css|favicon\.ico|RESEARCH\.md)$/.test(
        name,
      )
    )
      throw Error();
    const data = await readFile(new URL(name, import.meta.url));
    res.writeHead(200, { "content-type": types[name.split(".").pop()], "cache-control": "no-cache" });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log("SSTR running at http://127.0.0.1:" + port + "/supply");
  if (!process.env.DEV_WALLET) startWalletWatcher();
});
