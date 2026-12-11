"use client";

import NextImage, { getImageProps, type ImageProps } from "next/image";
import { preload } from "react-dom";
import { avifLoader } from "@/lib/image-loader";

/**
 * next/image + AVIF. Use este no lugar de "next/image" em todo o site: o <picture> oferece o AVIF
 * (~1/3 mais leve) e deixa o WebP de reserva, sem depender de o servidor negociar o formato.
 * `display: contents` → o layout é o mesmo de um <img> solto.
 */
export default function Image(props: ImageProps) {
  if (process.env.NODE_ENV === "development" || props.unoptimized) return <NextImage {...props} />;

  const { props: avif } = getImageProps({ ...props, loader: avifLoader, placeholder: "empty", blurDataURL: undefined });

  // Dentro de <picture> o React não pré-carrega sozinho: a imagem prioritária (logo do hero) pede aqui.
  if (props.fetchPriority === "high") {
    preload(avif.src, {
      as: "image",
      type: "image/avif",
      imageSrcSet: avif.srcSet,
      imageSizes: avif.sizes,
      fetchPriority: "high",
    });
  }

  return (
    <picture className="contents">
      <source type="image/avif" srcSet={avif.srcSet} sizes={avif.sizes} className="hidden" />
      <NextImage {...props} />
    </picture>
  );
}
