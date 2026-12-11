/**
 * Última etapa do build: fecha a pasta out/ que vai para produção.
 *  1. copia as fotos geradas por build-images.mjs para out/_img;
 *  2. confere que toda foto citada no HTML existe: se faltar alguma, o build FALHA e o site no ar
 *     continua sendo o anterior, em vez de publicar foto quebrada.
 */
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "out");

fs.cpSync(path.join(process.cwd(), ".next", "cache", "img"), path.join(OUT, "_img"), { recursive: true });

const html = fs.readFileSync(path.join(OUT, "index.html"), "utf8");
const urls = new Set(Array.from(html.matchAll(/\/_img\/[\w./-]+?\.(?:avif|webp)/g), ([url]) => url));
const missing = [...urls].filter((url) => !fs.existsSync(path.join(OUT, url)));
if (!urls.size || missing.length) {
  console.error(`Fotos do site não foram geradas:\n  ${missing.join("\n  ") || "(nenhuma encontrada no HTML)"}`);
  process.exit(1);
}
console.log(`out/ pronta: ${urls.size} fotos conferidas`);
