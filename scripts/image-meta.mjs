/**
 * Metadados das fotos de public/images → src/data/image-meta.generated.ts
 * (dimensões, miniatura borrada e `v`, o código do conteúdo usado no nome das versões otimizadas).
 *
 * `npm run images` regrava sempre; o build só regrava se alguma foto entrou, saiu ou mudou.
 */
import sharp from "sharp";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const PUBLIC = path.join(ROOT, "public");
const TARGET = path.join(ROOT, "src", "data", "image-meta.generated.ts");

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : /\.(webp|jpe?g|png|avif)$/i.test(e.name) ? [p] : [];
  });
}

/** Todas as fotos do site: caminho público, arquivo no disco e código do conteúdo. */
export function listImages() {
  return walk(path.join(PUBLIC, "images"))
    .sort()
    .map((file) => ({
      file,
      src: "/" + path.relative(PUBLIC, file).split(path.sep).join("/"),
      v: crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 8),
    }));
}

export async function writeImageMeta({ onlyIfStale = false } = {}) {
  const images = listImages();

  if (onlyIfStale && fs.existsSync(TARGET)) {
    const current = [...fs.readFileSync(TARGET, "utf8").matchAll(/"(\/images\/[^"]+)": \{.*?v: "(\w+)"/g)];
    const known = new Map(current.map(([, src, v]) => [src, v]));
    if (known.size === images.length && images.every(({ src, v }) => known.get(src) === v)) return images;
  }

  const entries = [];
  for (const { file, src, v } of images) {
    const { width, height } = await sharp(file).metadata();
    const blur = await sharp(file).resize(12, 12, { fit: "inside" }).webp({ quality: 40 }).toBuffer();
    entries.push(
      `  ${JSON.stringify(src)}: { width: ${width}, height: ${height}, v: "${v}", blurDataURL: "data:image/webp;base64,${blur.toString("base64")}" },`,
    );
  }
  const body = `// Arquivo gerado por scripts/image-meta.mjs — não edite à mão.
// Rode \`npm run images\` após adicionar imagens em public/images/.

export type ImageMeta = { width: number; height: number; /** código do conteúdo (muda se a foto mudar) */ v: string; blurDataURL: string };

export const imageMeta: Record<string, ImageMeta> = {
${entries.join("\n")}
};
`;
  fs.writeFileSync(TARGET, body);
  console.log(`image-meta: ${entries.length} imagens`);
  return images;
}
