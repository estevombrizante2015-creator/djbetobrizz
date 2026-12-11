/**
 * Gera o cartão digital (cartao/cartao.html) em PDF com links clicáveis e em PNG 1080×1920
 * (usa o Microsoft Edge instalado, via playwright-core; fontes e imagens são locais).
 *
 * O PDF é montado em duas camadas para abrir igual em qualquer leitor (ver o fim do CSS do cartão):
 *   1. "arte": tudo menos o preenchimento das letras, fotografado em 2× e achatado num JPEG opaco;
 *   2. "texto": só as letras, em cores sólidas, impressas por cima da arte — com os links.
 * Assim o PDF não leva gradientes com transparência, máscaras, sombras nem fontes Type 3.
 *
 * Uso: npm run cartao
 * Saída: cartao/cartao-digital-betobrizz.pdf e cartao/cartao-digital-betobrizz.png
 */
import { chromium } from "playwright-core";
import sharp from "sharp";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const DIR = path.join(ROOT, "cartao");
const OUT = path.join(DIR, "cartao-digital-betobrizz");
const W = 1080;
const H = 1920;
/** Resolução da camada de arte (fotos, ícones, brilhos): 2× dá folga para zoom no celular. */
const ART_SCALE = 2;

const executablePath =
  process.env.BROWSER_PATH ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

const browser = await chromium.launch({ executablePath, headless: true });
/** Fonte ou imagem que não carregou, ou erro na página: o cartão sairia diferente — reprova o build. */
const loadErrors = [];

async function open(scale, pass) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
  page.on("requestfailed", (r) => loadErrors.push(`não carregou: ${r.url()}`));
  page.on("pageerror", (e) => loadErrors.push(`erro na página: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && loadErrors.push(`console: ${m.text()}`));
  await page.goto(pathToFileURL(path.join(DIR, "cartao.html")).href, { waitUntil: "networkidle" });
  if (pass) await page.evaluate((p) => (document.documentElement.dataset.pass = p), pass);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
  return page;
}

// Tudo é gerado numa pasta temporária e só vai para cartao/ se passar na trava do fim.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cartao-"));
const pngPath = path.join(tmp, "cartao.png");
const artPath = path.join(tmp, "arte.jpg");
const pdfPath = path.join(tmp, "cartao.pdf");

// PNG para status/stories: o cartão inteiro, como no navegador.
const full = await open(1);
await full.screenshot({ path: pngPath });
await full.close();

// 1. Arte em 2×, sem as letras. JPEG baseline 4:4:4 (sem progressivo, que leitores antigos não abrem).
const art = await open(ART_SCALE, "arte");
const artPng = await art.screenshot({ type: "png" });
await art.close();
await sharp(artPng).flatten({ background: "#050505" }).jpeg({ quality: 88, chromaSubsampling: "4:4:4" }).toFile(artPath);

// 2. Texto por cima da arte, impresso em PDF.
const text = await open(1, "texto");
await text.evaluate(
  (url) => document.documentElement.style.setProperty("--arte", `url("${url}")`),
  pathToFileURL(artPath).href,
);
await text.waitForFunction(
  () =>
    new Promise((resolve) => {
      const src = getComputedStyle(document.querySelector(".card")).backgroundImage.match(/url\("(.+)"\)/)?.[1];
      if (!src) return resolve(false);
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = src;
    }),
);
const hrefs = await text.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.href));
await text.pdf({ path: pdfPath, width: `${W}px`, height: `${H}px`, printBackground: true, pageRanges: "1" });
await text.close();
await browser.close();

/**
 * Trava contra regressão: recursos de PDF que leitores comuns desenham errado. O pdf.js antes da 5.7
 * (Firefox antigo, extensões do VS Code) pinta "hotpink" no lugar de ShadingType 1, e o Windows.Data.Pdf
 * descarta ShadingType 1 e FunctionType 4 — era o fundo rosa. Os dicionários do PDF do Chrome não são
 * comprimidos, então dá para procurar direto nos bytes.
 */
const pdf = fs.readFileSync(pdfPath, "latin1");
const forbidden = [
  [/\/Type\s*\/ObjStm/, "objetos comprimidos (a trava não consegue mais ler o PDF — revisar o build)"],
  [/\/ShadingType\s/, "degradê (algum texto ficou com gradiente ou fundo na camada de texto)"],
  [/\/FunctionType\s+4/, "função PostScript de degradê"],
  [/\/Pattern/, "padrão de preenchimento (pattern)"],
  [/\/SMask\s+(?!\/None\b)/, "máscara de transparência (imagem com alpha ou cor com transparência)"],
  [/\/Mask\s/, "máscara de imagem"],
  [/\/S\s*\/Transparency/, "grupo de transparência (opacity ou cor com alpha em algum texto)"],
  [/\/(?:ca|CA)\s+(?:0|0?\.\d+)(?![\d.])/, "opacidade menor que 1"],
  [/\/BM\s*\/(?!Normal\b)/, "modo de mistura (mix-blend-mode)"],
  [/\/Subtype\s*\/Type3/, "fonte Type 3 (fonte variável no lugar da estática)"],
];
const problems = forbidden.filter(([re]) => re.test(pdf)).map(([, why]) => why);

// Cada <a href> do cartão precisa virar exatamente um link no PDF (link com visibility: hidden some do PDF).
const uris = [...pdf.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1].replace(/\\([()\\])/g, "$1"));
const lost = hrefs.filter((href) => !uris.includes(href));
if (lost.length) problems.push(`links que não entraram no PDF: ${lost.join(", ")}`);
if (uris.length !== hrefs.length) problems.push(`${uris.length} links no PDF para ${hrefs.length} no cartão`);
problems.push(...new Set(loadErrors)); // as 3 passadas carregam a mesma página: sem repetir o aviso

if (problems.length) {
  console.error(`ERRO: cartão reprovado — os arquivos anteriores em cartao/ foram mantidos.\n- ${problems.join("\n- ")}`);
  process.exitCode = 1;
} else {
  fs.copyFileSync(pngPath, `${OUT}.png`);
  fs.copyFileSync(pdfPath, `${OUT}.pdf`);
  console.log(`ok ${path.relative(ROOT, OUT)}.pdf / .png (${hrefs.length} links)`);
}
fs.rmSync(tmp, { recursive: true, force: true });
