import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";

/** Gerado uma vez, no build (o site é exportado como arquivos estáticos). */
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: `${siteConfig.url}/sitemap.xml`,
  };
}
