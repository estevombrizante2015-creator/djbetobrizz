/**
 * Gera no BUILD todas as versões das fotos (AVIF + WebP, por largura e qualidade) que o site pode
 * pedir — assim o servidor só entrega arquivo pronto, sem gastar CPU/memória a cada visita.
 *
 * Saída: .next/cache/img/ (build-static.mjs copia para out/_img/). O nome leva o código do conteúdo,
 * então num build seguinte só as fotos novas ou trocadas são processadas.
 */
import sharp from "sharp";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeImageMeta } from "./image-meta.mjs";

const OUT = path.join(process.cwd(), ".next", "cache", "img");
// Larguras e qualidades: mesma lista que o next.config.ts entrega ao next/image.
const { deviceSizes, imageSizes, qualities } = JSON.parse(fs.readFileSync(new URL("./image-sizes.json", import.meta.url), "utf8"));
const WIDTHS = [...imageSizes, ...deviceSizes];

const t0 = Date.now();
const images = await writeImageMeta({ onlyIfStale: true });

const jobs = [];
for (const { file, src, v } of images) {
  if (src.startsWith("/images/music/")) continue; // capas de 160 px: já são mínimas, vão como estão
  const { width } = await sharp(file).metadata();
  const name = src.replace(/^\/images\//, "").replace(/\.\w+$/, "");
  // Nunca amplia: acima da largura original, todas as larguras viram a própria largura original.
  for (const w of new Set(WIDTHS.map((x) => Math.min(x, width)))) {
    for (const q of qualities) {
      for (const format of ["avif", "webp"]) {
        jobs.push({ file, w, q, format, out: path.join(OUT, `${name}-${v}-${w}-${q}.${format}`) });
      }
    }
  }
}

// Limpa versões de fotos trocadas ou removidas.
const wanted = new Set(jobs.map((j) => j.out));
for (const entry of fs.existsSync(OUT) ? fs.readdirSync(OUT, { recursive: true, withFileTypes: true }) : []) {
  const file = path.join(entry.parentPath, entry.name);
  if (entry.isFile() && !wanted.has(file)) fs.rmSync(file);
}

const pending = jobs.filter((j) => !fs.existsSync(j.out));
for (const j of pending) fs.mkdirSync(path.dirname(j.out), { recursive: true });

// Fila limitada: um núcleo por imagem, no máximo 8 ao mesmo tempo (não estoura a memória do build).
sharp.concurrency(1);
sharp.cache(false);
const queue = pending[Symbol.iterator]();
async function worker() {
  for (const { file, w, q, format, out } of queue) {
    const img = sharp(file).resize({ width: w, withoutEnlargement: true });
    // Mesma equivalência de qualidade que o next/image usa (AVIF = WebP − 20).
    const data = await (format === "avif" ? img.avif({ quality: q - 20, effort: 3 }) : img.webp({ quality: q, effort: 4 })).toBuffer();
    // Grava e só depois renomeia: um build interrompido nunca deixa uma foto pela metade no cache.
    fs.writeFileSync(`${out}.tmp`, data);
    fs.renameSync(`${out}.tmp`, out);
  }
}
await Promise.all(Array.from({ length: Math.min(8, os.availableParallelism()) }, worker));

console.log(`imagens: ${jobs.length} versões (${pending.length} novas) em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
