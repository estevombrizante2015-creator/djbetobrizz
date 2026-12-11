import type { NextConfig } from "next";
import imageSizes from "./scripts/image-sizes.json";

const nextConfig: NextConfig = {
  // Site 100% estático: o build gera a pasta out/ e em produção não roda Node nem Next — só arquivos.
  // Mantenha escrito assim: é por este texto que o Railway reconhece o site como estático.
  output: "export",
  // Fotos prontas no build (scripts/build-images.mjs), sem otimizador rodando no servidor.
  images: { loader: "custom", loaderFile: "./src/lib/image-loader.ts", ...imageSizes },
};

export default nextConfig;
