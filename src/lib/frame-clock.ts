/**
 * Relógio único dos efeitos contínuos (equalizadores, partículas, lasers, luzes piscando…).
 *
 * Um efeito com requestAnimationFrame próprio obriga o navegador a refazer a tela na velocidade do
 * monitor (60, 120, 165× por segundo), mesmo que só mude 30×. Aqui o navegador só acorda quando algum
 * efeito tem o que desenhar:
 * - throttling: cada efeito diz quantos quadros por segundo precisa;
 * - back-pressure: se o aparelho está atrasando, os efeitos espaçam os quadros em vez de disputar com o
 *   toque e a rolagem — nada é desligado, e o ritmo volta quando sobra folga;
 * - um minuto sem ninguém mexer: metade do ritmo. Aba escondida: zero.
 */
type Effect = (now: number, dt: number) => void;
type Job = { run: Effect; gap: number; last: number };

const IDLE_AFTER_MS = 60_000;
/** Acorda um pouco antes da hora e deixa o requestAnimationFrame alinhar com a tela. */
const LEAD_MS = 5;
/** Diferença entre o horário do timer e o do quadro que ainda conta como "na hora". */
export const SLACK_MS = LEAD_MS + 2;
/** Atraso (ms) a partir do qual o aparelho está sem folga. */
const LATE_MS = 25;

/**
 * Opções do IntersectionObserver de um efeito da página: aparecendo só atrás do header fixo (ou só
 * encostado na borda) conta como fora da tela — é onde a âncora "#sobre" deixa o rodapé do hero.
 */
export const ON_SCREEN: IntersectionObserverInit = { rootMargin: "-96px 0px -1px" };

const jobs = new Set<Job>();
let timer = 0;
let raf = 0;
let due = 0;
let lastInput = 0;
/** 0 = folgado … 10 = não está dando conta. Sobe 1 a cada quadro atrasado, desce devagar. */
let strain = 0;
/** Aviso do próprio navegador (Compute Pressure): 1 normal, 2 CPU alta, 3 no limite. */
let pressure = 1;

/** Por quanto multiplicar o intervalo entre os quadros agora. */
function slowdown() {
  const load = Math.max(pressure, strain > 8 ? 3 : strain > 5 ? 2 : strain > 2.5 ? 1.5 : 1);
  return performance.now() - lastInput > IDLE_AFTER_MS ? load * 2 : load;
}

function schedule() {
  if (timer || raf || !jobs.size || document.hidden) return;
  const slow = slowdown();
  due = Infinity;
  for (const job of jobs) due = Math.min(due, job.last + job.gap * slow);
  const wait = due - performance.now() - LEAD_MS;
  if (wait <= 0) raf = requestAnimationFrame(tick);
  else
    timer = window.setTimeout(() => {
      timer = 0;
      raf = requestAnimationFrame(tick);
    }, wait);
}

function unschedule() {
  window.clearTimeout(timer);
  cancelAnimationFrame(raf);
  timer = raf = 0;
}

function tick(now: number) {
  raf = 0;
  strain = Math.min(10, Math.max(0, strain + (now - due > LATE_MS ? 1 : -0.1)));
  const slow = slowdown();
  for (const job of jobs) {
    const dt = now - job.last;
    if (dt < job.gap * slow - SLACK_MS) continue;
    job.last = now;
    job.run(now, Math.min(dt, 100));
  }
  schedule();
}

type PressureRecord = { state: "nominal" | "fair" | "serious" | "critical" };
type PressureObserverCtor = new (onChange: (records: PressureRecord[]) => void) => {
  observe(source: "cpu", options: { sampleInterval: number }): Promise<void>;
};

let ready = false;
function setup() {
  if (ready) return;
  ready = true;
  lastInput = performance.now();

  const touched = () => {
    lastInput = performance.now();
  };
  for (const type of ["scroll", "pointermove", "pointerdown", "touchstart", "keydown"]) {
    window.addEventListener(type, touched, { passive: true, capture: true });
  }

  document.addEventListener("visibilitychange", () => {
    unschedule();
    if (document.hidden) return;
    const now = performance.now();
    for (const job of jobs) job.last = now;
    schedule();
  });

  const Observer = (window as unknown as { PressureObserver?: PressureObserverCtor }).PressureObserver;
  if (Observer) {
    const observer = new Observer((records) => {
      const state = records.at(-1)?.state;
      pressure = state === "critical" ? 3 : state === "serious" ? 2 : 1;
    });
    // Sem suporte neste aparelho: segue só pelo atraso dos quadros.
    Promise.resolve(observer.observe("cpu", { sampleInterval: 2000 })).catch(() => undefined);
  }
}

/** Roda `run` até `fps` vezes por segundo, enquanto a aba estiver visível. Devolve a função que para. */
export function onFrame(run: Effect, fps = 30) {
  setup();
  const gap = 1000 / fps;
  const job: Job = { run, gap, last: performance.now() - gap };
  jobs.add(job);
  unschedule(); // o próximo despertar já marcado pode ser tarde demais para este efeito
  schedule();
  return () => {
    jobs.delete(job);
    if (!jobs.size) unschedule();
  };
}
