import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";

/** Gerado uma vez, no build (o site é exportado como arquivos estáticos). */
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: siteConfig.url, changeFrequency: "monthly", priority: 1 }];
}
