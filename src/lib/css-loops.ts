/**
 * Põe as animações CSS infinitas do site (REC piscando, anéis pulsando, lasers, vinil…) no relógio
 * único (frame-clock.ts).
 *
 * Soltas, elas fazem o navegador redesenhar a tela 60–165× por segundo enquanto a página estiver aberta —
 * inclusive as de seções FORA da tela (o content-visibility não as pausa): era o maior gasto de CPU e
 * bateria do site. Aqui cada uma só avança quando está visível, e no ritmo que precisa.
 *
 * Não é preciso fazer nada nos componentes: qualquer `animation: … infinite` nova entra sozinha.
 * Um elemento com data-loop="off" fica parado no quadro atual (ex.: o vinil em pausa).
 */
import { ON_SCREEN, SLACK_MS, onFrame } from "./frame-clock";

/** Quadros por segundo por nome do @keyframes. As demais usam DEFAULT_FPS. */
const FPS: Record<string, number> = { rec: 4, eq: 8, "pulse-glow": 8, spin: 20 };
const DEFAULT_FPS = 30;

type Loop = { animation: CSSAnimation; fps: number; last: number; time: number };

export function governCssLoops() {
  if (typeof CSSAnimation === "undefined" || !document.getAnimations) return;

  const loops = new WeakMap<Element, Loop[]>();
  const adopted = new WeakSet<Animation>();
  const visible = new Set<Element>();
  let fps = 0;
  let stopClock: (() => void) | undefined;

  const isHeld = (el: Element) => el.getAttribute("data-loop") === "off";
  /** false = o CSS já removeu a animação (troca de classe, elemento desmontado…). */
  const isAlive = ({ animation }: Loop) => animation.playState !== "idle";

  const step = (now: number) => {
    // Primeiro lê tudo, depois escreve tudo: intercalado, cada leitura obrigaria o navegador a recalcular o estilo.
    const moving: Loop[] = [];
    let ended = false;
    for (const el of visible) {
      if (isHeld(el)) continue;
      for (const loop of loops.get(el) ?? []) {
        const dt = now - loop.last;
        if (dt < 1000 / loop.fps - SLACK_MS) continue;
        loop.last = now;
        loop.time += Math.min(dt, 250);
        if (isAlive(loop)) moving.push(loop);
        else ended = true;
      }
    }
    for (const { animation, time } of moving) animation.currentTime = time;
    if (ended) retune();
  };

  /** O relógio anda no ritmo da animação visível mais rápida; sem nenhuma visível, para. */
  const retune = () => {
    let next = 0;
    for (const el of visible) {
      if (isHeld(el)) continue;
      for (const loop of loops.get(el) ?? []) if (isAlive(loop)) next = Math.max(next, loop.fps);
    }
    if (next === fps) return;
    fps = next;
    stopClock?.();
    stopClock = fps ? onFrame(step, fps) : undefined;
  };

  const onChange: IntersectionObserverCallback = (entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visible.add(target);
      else visible.delete(target);
    }
    retune();
  };
  const inPage = new IntersectionObserver(onChange, ON_SCREEN);
  const fixed = new IntersectionObserver(onChange); // header, player, luzes do Experience Mode
  const onHold = new MutationObserver(retune);

  const adopt = (animation: Animation) => {
    if (adopted.has(animation) || !(animation instanceof CSSAnimation) || animation.timeline !== document.timeline) return;
    const effect = animation.effect as KeyframeEffect | null;
    const el = effect?.target;
    if (!el || effect.getComputedTiming().iterations !== Infinity) return;

    adopted.add(animation);
    animation.pause();
    const name = animation.animationName.split("_").at(-1) ?? ""; // tira o prefixo do CSS Module
    const loop = { animation, fps: FPS[name] ?? DEFAULT_FPS, last: performance.now(), time: Number(animation.currentTime ?? 0) };
    loops.set(el, [...(loops.get(el) ?? []).filter(isAlive), loop]);
    (el.closest("main, footer") ? inPage : fixed).observe(el);
    if (el.hasAttribute("data-loop")) onHold.observe(el, { attributes: true, attributeFilter: ["data-loop"] });
    retune(); // o elemento já podia estar visível (a animação voltou)
  };

  // As que nascem depois (troca de cenário, menu, player…).
  const onStart = (e: AnimationEvent) => {
    if (e.animationName === "bb-reveal" || !(e.target instanceof Element)) return;
    e.target.getAnimations({ subtree: true }).forEach(adopt);
  };
  document.addEventListener("animationstart", onStart);

  // As que já estavam rodando quando a página carregou.
  const scan = () => document.getAnimations().forEach(adopt);
  const idle = window.requestIdleCallback?.(scan, { timeout: 2000 });
  const timer = idle === undefined ? window.setTimeout(scan, 500) : 0;

  return () => {
    if (idle !== undefined) window.cancelIdleCallback(idle);
    window.clearTimeout(timer);
    document.removeEventListener("animationstart", onStart);
    inPage.disconnect();
    fixed.disconnect();
    onHold.disconnect();
    stopClock?.();
    for (const animation of document.getAnimations()) if (adopted.has(animation)) animation.play();
  };
}
