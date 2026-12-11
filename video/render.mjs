// render.mjs: transforma uma página seek(t) num MP4 com motion blur e a trilha da própria página.
// (renderizador da skill explainer-high-energy, adaptado: playwright-core + Edge instalado, ffmpeg via FFMPEG,
//  e mixagem opcional da narração com a música abaixando sob a voz)
//
//   node video/render.mjs video/promo.html out.mp4 [fps=60] [subframes=4] [workers=4] [--voz narracao.mp3] [--voz-inicio 0.2]
//   node video/render.mjs video/promo.html quadros.png --stills 0.5,1.2,3     (folha de contato para conferir)
//
// --voz sozinho: separa a narração nas pausas e põe cada fala no tempo da sua cena (window.VIDEO.cues).
//   Se o número de falas não bater, ou com --voz-inicio, o arquivo entra inteiro a partir desse tempo.
// Requer ffmpeg: no PATH ou em FFMPEG (ex.: FFMPEG="C:/…/ffmpeg.exe"). Navegador: Edge instalado ou BROWSER_PATH.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const flag = name => { const i = argv.indexOf(name); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const voz = flag('--voz'), vozInicioArg = flag('--voz-inicio');
const [html, out, a3 = '60', a4 = '4', a5 = '4'] = argv;
if (!html || !out) { console.log('uso: node video/render.mjs pagina.html saida.mp4 [fps] [subframes] [workers] [--voz arquivo.mp3] [--voz-inicio s]'); process.exit(1); }
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const run = (args) => new Promise((res, rej) => { const p = spawn(FFMPEG, args, { stdio: 'inherit' }); p.on('close', c => c ? rej(new Error('ffmpeg ' + c)) : res()); });
const runLog = (args) => new Promise((res, rej) => { let log = ''; const p = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] }); p.stderr.on('data', d => log += d); p.on('close', c => c ? rej(new Error('ffmpeg ' + c + '\n' + log)) : res(log)); });

/** Trechos falados da narração (entre pausas ≥ 0,2 s), juntando as pausas mais curtas até sobrar uma fala por deixa. */
async function voiceSegments(file, count) {
  const log = await runLog(['-hide_banner', '-i', file, '-af', 'silencedetect=noise=-38dB:d=0.2', '-f', 'null', '-']);
  const dur = +/Duration: (\d+):(\d+):([\d.]+)/.exec(log).slice(1).reduce((a, v) => a * 60 + +v, 0);
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map(m => +m[1]);
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
  let segs = [], at = 0;
  starts.forEach((s, i) => { if (s - at > 0.08) segs.push([at, s]); at = ends[i] ?? dur; });
  if (dur - at > 0.08) segs.push([at, dur]);
  while (segs.length > count) {
    let k = 0;
    for (let i = 1; i < segs.length - 1; i++) if (segs[i + 1][0] - segs[i][1] < segs[k + 1][0] - segs[k][1]) k = i;
    segs.splice(k, 2, [segs[k][0], segs[k + 1][1]]);
  }
  return segs.length === count ? segs : null;
}

/** Filtro que monta a voz: cada fala na sua deixa (sem sobrepor a anterior) ou o arquivo inteiro a partir de `inicio`. */
async function voiceGraph(file, cues, duration) {
  const segs = vozInicioArg == null && cues?.length ? await voiceSegments(file, cues.length) : null;
  if (!segs) {
    const ms = Math.round(Number(vozInicioArg ?? 0) * 1000);
    if (vozInicioArg == null) console.warn(`AVISO: não deu para separar ${cues?.length ?? 0} falas na narração — entra inteira a partir de 0 s.`);
    return `[2:a]adelay=${ms}|${ms}[vz]`;
  }
  let prevEnd = 0;
  const parts = segs.map(([a, b], i) => {
    const s = Math.max(0, a - 0.05), e = b + 0.12, start = Math.max(cues[i], prevEnd + 0.06);
    prevEnd = start + (e - s);
    console.log(`  fala ${String(i + 1).padStart(2)}: ${s.toFixed(2)}–${e.toFixed(2)} s da narração → entra em ${start.toFixed(2)} s${start > cues[i] + 0.01 ? `  (atrasou ${(start - cues[i]).toFixed(2)} s)` : ''}`);
    return { s, e, ms: Math.round(start * 1000) };
  });
  if (prevEnd > duration) console.warn(`AVISO: a narração passa do fim do vídeo (${prevEnd.toFixed(1)} s > ${duration} s) — fale mais rápido ou encurte as frases.`);
  return `[2:a]asplit=${parts.length}${parts.map((_, i) => `[in${i}]`).join('')};` +
    parts.map((p, i) => `[in${i}]atrim=start=${p.s.toFixed(3)}:end=${p.e.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=out:st=${(p.e - p.s - 0.06).toFixed(3)}:d=0.06,adelay=${p.ms}|${p.ms}[f${i}]`).join(';') + ';' +
    `${parts.map((_, i) => `[f${i}]`).join('')}amix=inputs=${parts.length}:duration=longest:normalize=0[vz]`;
}
const url = pathToFileURL(path.resolve(html)).href + '?render';
mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
const executablePath = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({ executablePath, headless: true, args: ['--allow-file-access-from-files'] });

// Lê o tamanho primeiro e abre cada página exatamente nesse tamanho.
const probe = await browser.newPage();
probe.on('pageerror', e => console.error('ERRO NA PÁGINA:', e.message));
await probe.goto(url);
await probe.waitForFunction(() => window.VIDEO && typeof window.seek === 'function', null, { timeout: 60000 });
const V = await probe.evaluate(() => window.VIDEO);
await probe.close();

async function openPage() {
  const page = await browser.newPage({ viewport: { width: V.w, height: V.h }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.error('ERRO NA PÁGINA:', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.VIDEO && typeof window.seek === 'function', null, { timeout: 60000 });
  // carrega todas as fontes declaradas, até as das cenas escondidas em t=0
  const bad = await page.evaluate(async () => {
    await Promise.all([...document.fonts].map(f => f.load().catch(() => {})));
    await document.fonts.ready;
    return [...document.fonts].filter(f => f.status !== 'loaded').map(f => f.family);
  });
  if (bad.length) console.warn('AVISO: fontes não carregaram (usando substituta):', [...new Set(bad)].join(', '));
  return page;
}
const shot = async (page, t) => { await page.evaluate(t => window.seek(t), t); return page.screenshot({ type: 'jpeg', quality: 95 }); };

if (a3 === '--stills') {
  const page = await openPage();
  const times = a4.split(',').map(Number), dir = out + '.frames';
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < times.length; i++) writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, await shot(page, times[i]));
  await browser.close();
  const cols = Math.min(3, times.length), rows = Math.ceil(times.length / cols);
  await run(['-v', 'error', '-y', '-framerate', '1', '-i', `${dir}/%03d.jpg`, '-vf', `scale=${Math.min(960, V.w)}:-1,tile=${cols}x${rows}:padding=6:color=gray`, '-frames:v', '1', out]);
  rmSync(dir, { recursive: true });
  console.log('stills ->', out); process.exit(0);
}

const fps = +a3, sub = Math.max(1, +a4), workers = Math.max(1, +a5), N = Math.round(V.duration * fps);
const base = out.replace(/\.mp4$/, ''), silent = base + '_silent.mp4';
const vf = sub > 1 ? ['-vf', `tmix=frames=${sub},select='eq(mod(n\\,${sub})\\,${sub - 1})',setpts=N/(${fps}*TB)`] : [];
const t0 = Date.now(); let doneFrames = 0;
const per = Math.ceil(N / workers), segs = [];
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  const a = w * per, b = Math.min(N, a + per); if (a >= b) return;
  const seg = `${base}_seg${w}.mp4`; segs[w] = seg;
  const page = await openPage();
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps * sub), '-i', '-', ...vf,
    '-r', String(fps), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-preset', 'slow', seg], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise(r => ff.on('close', r));
  for (let f = a; f < b; f++) {
    for (let s = 0; s < sub; s++) {             // obturador de 180°: subquadros espalhados por meio quadro
      const buf = await shot(page, (f + (sub > 1 ? (s / sub) * 0.5 : 0)) / fps);
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    }
    if (++doneFrames % 30 === 0) process.stdout.write(`\r${doneFrames}/${N} quadros  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
  ff.stdin.end(); await closed; await page.close();
}));
const list = base + '_segs.txt';
writeFileSync(list, segs.filter(Boolean).map(s => `file '${path.resolve(s).replace(/\\/g, '/')}'`).join('\n'));
await run(['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
segs.filter(Boolean).forEach(s => rmSync(s)); rmSync(list);
console.log(`\nvídeo -> ${silent}  (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

const page = await openPage();
const hasAudio = await page.evaluate(() => typeof window.buildAudio === 'function');
if (hasAudio) {
  const b64 = await page.evaluate(async (dur) => {
    const sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil(sr * dur), sr);
    await window.buildAudio(ctx);
    const b = await ctx.startRendering(), L = b.getChannelData(0), R = b.getChannelData(b.numberOfChannels > 1 ? 1 : 0);
    const i16 = new Int16Array(L.length * 2);
    for (let i = 0; i < L.length; i++) { i16[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; i16[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
    const u8 = new Uint8Array(i16.buffer); let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }, V.duration);
  const pcm = base + '.pcm'; writeFileSync(pcm, Buffer.from(b64, 'base64'));
  const music = ['-f', 's16le', '-ar', '48000', '-ac', '2', '-i', pcm];
  // Com narração: a música abaixa sozinha quando a voz entra (sidechain) e as duas são somadas.
  const mix = voz
    ? ['-i', voz, '-filter_complex',
      `[1:a]aformat=sample_rates=48000:channel_layouts=stereo[m];` +
      `${await voiceGraph(voz, V.cues, V.duration)};` +
      `[vz]aformat=sample_rates=48000:channel_layouts=stereo,apad,asplit=2[v1][v2];` +
      `[m][v1]sidechaincompress=threshold=0.035:ratio=8:attack=15:release=380[md];` +
      `[md][v2]amix=inputs=2:duration=first:normalize=0:weights='0.75 1.3',loudnorm=I=-16:TP=-1.5:LRA=11[a]`,
      '-map', '0:v', '-map', '[a]']
    : ['-af', 'loudnorm=I=-16:TP=-1.5:LRA=11'];
  await run(['-v', 'error', '-y', '-i', silent, ...music, ...mix, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);
  rmSync(pcm); console.log(`com áudio${voz ? ' + narração' : ''} ->`, out);
}
await browser.close();
