/**
 * Servidor da pasta out/, sem dependências: `npm start` mostra aqui o site como ele vai para o ar.
 *
 * No Railway quem entrega o site é o servidor estático deles; este é o plano B, para o caso de o
 * serviço estar configurado lá com o comando `npm start`.
 *
 * Consumo sob controle:
 * - back-pressure: cada arquivo sai aos pedaços, no ritmo de quem recebe; com MAX_ACTIVE entregas em
 *   andamento, o próximo recebe 503 "tente já já" em vez de empilhar na memória;
 * - throttling: cada IP tem uma cota, folgada para gente de verdade; quem insiste recebe 429;
 * - POST (robô tentando invasão) recebe 405 sem o corpo ser lido.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";
import { promisify } from "node:util";
import zlib from "node:zlib";

const ROOT = path.join(import.meta.dirname, "..", "out");
const PORT = Number(process.env.PORT) || 3000;
const MAX_ACTIVE = Number(process.env.MAX_ACTIVE) || 300;
/** Cota por IP: uma festa inteira no mesmo Wi-Fi abrindo o site junto cabe aqui. */
const BURST = Number(process.env.RATE_BURST) || 3000;
const PER_SECOND = Number(process.env.RATE_PER_SECOND) || 150;

const TYPES = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  txt: "text/plain; charset=utf-8", xml: "application/xml", json: "application/json",
  webmanifest: "application/manifest+json", svg: "image/svg+xml", webp: "image/webp", avif: "image/avif",
  png: "image/png", jpg: "image/jpeg", ico: "image/x-icon", woff2: "font/woff2", mp3: "audio/mpeg", mp4: "video/mp4",
};
const COMPRESSIBLE = /^(html|js|css|txt|xml|json|webmanifest|svg)$/;

/* ---------- O que existe para ser servido (nada fora desta lista sai daqui) ---------- */

const files = new Map();
for (const e of fs.readdirSync(ROOT, { recursive: true, withFileTypes: true })) {
  if (!e.isFile() || e.name === "_headers") continue;
  const file = path.join(e.parentPath, e.name);
  const { size, mtimeMs } = fs.statSync(file);
  const ext = path.extname(e.name).slice(1).toLowerCase();
  const etag = `"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}"`;
  files.set("/" + path.relative(ROOT, file).split(path.sep).join("/"), { file, size, ext, etag });
}
files.set("/", files.get("/index.html"));

/** Regras de public/_headers (as mesmas que o Railway aplica): vale a primeira que casar. */
const rules = [];
for (const line of fs.readFileSync(path.join(ROOT, "_headers"), "utf8").split(/\r?\n/)) {
  if (/^\//.test(line)) rules.push({ prefix: line.trim().replace(/\*$/, ""), headers: {} });
  else if (line.trim()) rules.at(-1).headers[line.slice(0, line.indexOf(":")).trim()] = line.slice(line.indexOf(":") + 1).trim();
}
const headersFor = (url) => rules.find((r) => url.startsWith(r.prefix))?.headers;

/* ---------- Textos comprimidos: uma vez cada, guardados na memória (~0,5 MB no total) ---------- */

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const packed = new Map();
function pack({ file }, encoding) {
  const key = `${encoding} ${file}`;
  if (!packed.has(key)) {
    const data = fs.readFileSync(file);
    const quality = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } };
    packed.set(key, encoding === "br" ? brotli(data, quality) : gzip(data));
  }
  return packed.get(key);
}

/* ---------- Cota por IP ---------- */

const quotas = new Map();
function withinQuota(req) {
  const ip = req.headers["x-real-ip"] ?? req.socket.remoteAddress ?? "";
  const now = Date.now();
  const last = quotas.get(ip) ?? { left: BURST, at: now };
  const left = Math.min(BURST, last.left + ((now - last.at) / 1000) * PER_SECOND);
  const allowed = left >= 1; // pedido recusado não gasta cota: quem para de insistir volta a ser atendido logo
  quotas.delete(ip); // reinsere no fim: o Map fica em ordem de uso e o mais antigo sai primeiro
  quotas.set(ip, { left: allowed ? left - 1 : left, at: now });
  if (quotas.size > 5000) quotas.delete(quotas.keys().next().value);
  return allowed;
}

/* ---------- Pedidos ---------- */

let active = 0;

const server = http.createServer(async (req, res) => {
  const refuse = (status, headers) => res.writeHead(status, { "Cache-Control": "no-store", ...headers }).end();
  if (req.method !== "GET" && req.method !== "HEAD") return refuse(405, { Allow: "GET, HEAD", Connection: "close" });
  if (!withinQuota(req)) return refuse(429, { "Retry-After": "10" });
  if (active >= MAX_ACTIVE) return refuse(503, { "Retry-After": "2" });
  active++;
  res.once("close", () => active--);

  const url = req.url.split("?")[0];
  const found = files.get(url);
  if (!found && !req.headers.accept?.includes("text/html")) return refuse(404); // robô: resposta vazia
  const entry = found ?? files.get("/404.html");

  const headers = {
    "Cache-Control": "public, max-age=0, must-revalidate",
    ...headersFor(url),
    "Content-Type": TYPES[entry.ext] ?? "application/octet-stream",
    ETag: entry.etag,
  };
  const finish = (status, extra, body) => res.writeHead(status, { ...headers, ...extra }).end(req.method === "HEAD" ? undefined : body);

  if (found && req.headers["if-none-match"]?.includes(entry.etag)) return finish(304);

  if (COMPRESSIBLE.test(entry.ext)) {
    const accepts = req.headers["accept-encoding"] ?? "";
    const encoding = accepts.includes("br") ? "br" : accepts.includes("gzip") ? "gzip" : "";
    const body = encoding ? await pack(entry, encoding) : fs.readFileSync(entry.file);
    return finish(found ? 200 : 404, { Vary: "Accept-Encoding", "Content-Length": body.length, ...(encoding && { "Content-Encoding": encoding }) }, body);
  }

  // Mídia: em pedaços e com suporte a Range (avançar a música, retomar o vídeo).
  let start = 0;
  let end = entry.size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else start = Math.max(0, entry.size - Number(range[2]));
    if (start > end) return finish(416, { "Content-Range": `bytes */${entry.size}` });
    headers["Content-Range"] = `bytes ${start}-${end}/${entry.size}`;
  }
  res.writeHead(range ? 206 : 200, { ...headers, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
  if (req.method === "HEAD") return res.end();
  // pipeline = back-pressure (só lê do disco o que o visitante já recebeu) e fecha o arquivo se ele desistir.
  pipeline(fs.createReadStream(entry.file, { start, end }), res, () => {});
});

server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 65_000; // maior que o do proxy do Railway (60 s): quem fecha a conexão é ele
server.listen(PORT, () => console.log(`Site no ar: http://localhost:${PORT} (${files.size} arquivos)`));

// Troca de versão sem cortar ninguém: para de aceitar, termina o que está em andamento e sai.
process.once("SIGTERM", () => {
  server.close(() => process.exit(143));
  server.closeIdleConnections();
  setTimeout(() => process.exit(143), 10_000).unref();
});
