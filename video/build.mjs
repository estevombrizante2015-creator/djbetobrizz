/**
 * Gera video/promo.html (autocontido) a partir de video/promo.src.html:
 * fontes (url(fonts/…)) e imagens (src="assets/…") viram data: URIs em base64.
 *
 * Uso: node video/build.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const MIME = { ".woff2": "font/woff2", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };

let html = fs.readFileSync(path.join(DIR, "promo.src.html"), "utf8");
let count = 0;
html = html.replace(/(url\(|src=")((?:fonts|assets)\/[^)"]+)/g, (_, pre, rel) => {
  const mime = MIME[path.extname(rel)];
  if (!mime) throw new Error(`tipo desconhecido: ${rel}`);
  count++;
  return `${pre}data:${mime};base64,${fs.readFileSync(path.join(DIR, rel)).toString("base64")}`;
});
fs.writeFileSync(path.join(DIR, "promo.html"), html);
console.log(`promo.html: ${count} arquivos embutidos, ${(html.length / 1048576).toFixed(1)} MB`);
