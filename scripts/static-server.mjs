// Minimal static JSON server for the consumer smoke test. Usage: node static-server.mjs <dir> <port>
import { existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const [dir, port] = [path.resolve(process.argv[2]), Number(process.argv[3])];
http
  .createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
    const file = path.join(dir, rel);
    if (!file.startsWith(dir) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(readFileSync(file));
  })
  .listen(port, () => console.log(`serving ${dir} on ${port}`));
