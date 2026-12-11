/**
 * URLs das imagens otimizadas do site.
 *
 * As versões (AVIF e WebP, em cada largura) são geradas UMA vez, no build, por
 * scripts/build-images.mjs — em produção não existe otimizador de imagem rodando no servidor
 * (era o que mais gastava CPU e memória). O nome do arquivo leva um código do conteúdo (`v`):
 * trocou a foto, muda o nome, e o navegador pode guardar a antiga para sempre sem risco.
 *
 * O next/image usa o export padrão (images.loaderFile em next.config.ts); o AVIF entra por
 * src/components/ui/Image.tsx. Larguras e qualidades ficam em scripts/image-sizes.json.
 */
import { imageMeta } from "@/data/image-meta.generated";

type LoaderArgs = { src: string; width: number; quality?: number };

function variant({ src, width, quality = 75 }: LoaderArgs, format: "avif" | "webp") {
  const meta = imageMeta[src];
  // No `npm run dev` (e para uma foto ainda sem `npm run images`) vai o arquivo original.
  if (process.env.NODE_ENV === "development" || !meta) return `${src}?w=${width}`;
  const name = src.replace(/^\/images\//, "").replace(/\.\w+$/, "");
  return `/_img/${name}-${meta.v}-${Math.min(width, meta.width)}-${quality}.${format}`;
}

export default function imageLoader(args: LoaderArgs) {
  return variant(args, "webp");
}

export function avifLoader(args: LoaderArgs) {
  return variant(args, "avif");
}
