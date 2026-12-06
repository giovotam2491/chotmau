// ChốtMẫu Landing Stage Controller v15
// - Cobalt/Slate Prepress Canvas with gsap.quickTo reticle
// - GSAP 3 + ScrollTrigger + Flip choreography (gpu-only, zero card tilt)

import { reducedMotionQuery, finePointerQuery, clamp } from './landing-motion';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';


if (gsap && ScrollTrigger && Flip) {
  gsap.registerPlugin(ScrollTrigger, Flip);
}

const proofState = {
  wmOn: true,
  approved: false,
};

let isAuthViewVisibleFn = () => true;
let gsapMM: gsap.MatchMedia | null = null;


function initWorkflowHoverSync(signal: AbortSignal) {
  const diagram = document.getElementById('workflow-diagram');
  if (!diagram) return;


  const setActiveStep = (idx: string | undefined, active: boolean) => {
    const node = diagram.querySelector(`.workflow-node[data-step-index="${idx}"]`);
    if (node) node.classList.toggle('is-active', active);
  };

  document.querySelectorAll<HTMLElement>('.step-card[data-step-index]').forEach((card) => {
    const idx = card.dataset.stepIndex;
    card.addEventListener('mouseenter', () => setActiveStep(idx, true), { signal });
    card.addEventListener('mouseleave', () => setActiveStep(idx, false), { signal });
    card.addEventListener('focusin', () => setActiveStep(idx, true), { signal });
    card.addEventListener('focusout', () => setActiveStep(idx, false), { signal });
  });
}

export function initHeroPrepressCanvas(board: HTMLElement | null, isAuthVisible = isAuthViewVisibleFn) {
  const canvas = document.getElementById('hero-prepress-canvas');
  if (!(canvas instanceof HTMLCanvasElement) || !board) return { syncState() {}, dispose() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { syncState() {}, dispose() {} };

  const bindings = new AbortController();
  const observers: {disconnect(): void}[] = [];
  let disposed = false;
  let roRaf = 0;
  let width = 0;
  let height = 0;
  let lastCanvasW = 0;
  let lastCanvasH = 0;
  let rafId = 0;
  let inView = true;
  let phase = 0.25;
  let lastTime = 0;
  const reticle = { x: 0, y: 0, alpha: 0 };

  const qx = gsap ? gsap.quickTo(reticle, 'x', { duration: 0.22, ease: 'power3.out' }) : null;
  const qy = gsap ? gsap.quickTo(reticle, 'y', { duration: 0.22, ease: 'power3.out' }) : null;
  const qa = gsap ? gsap.quickTo(reticle, 'alpha', { duration: 0.18, ease: 'power2.out' }) : null;

  const resize = () => {
    const rect = board.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || board.clientWidth || 320));
    const h = Math.max(1, Math.round(rect.height || board.clientHeight || 236));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pxW = Math.round(w * dpr);
    const pxH = Math.round(h * dpr);
    width = w;
    height = h;
    if (pxW !== lastCanvasW || pxH !== lastCanvasH) {
      lastCanvasW = pxW;
      lastCanvasH = pxH;
      canvas.width = pxW;
      canvas.height = pxH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!reticle.x && !reticle.y) {
      reticle.x = w * 0.5;
      reticle.y = h * 0.5;
    }
  };

  const drawFrame = (sheenPhase: number) => {
    if (!width || !height) resize();
    ctx.clearRect(0, 0, width, height);

    // Cobalt + Slate prepress grid
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.085)';
    ctx.lineWidth = 1;
    const step = 28;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    // Top & left prepress ruler ticks
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.26)';
    ctx.beginPath();
    for (let x = 8; x < width - 8; x += 8) {
      const len = x % 28 === 0 ? 7 : 3.5;
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, len);
    }
    for (let y = 8; y < height - 8; y += 8) {
      const len = y % 28 === 0 ? 7 : 3.5;
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(len, y + 0.5);
    }
    ctx.stroke();

    // 4 Corner registration targets
    const targets = [
      [18, 18],
      [width - 18, 18],
      [18, height - 18],
      [width - 18, height - 18],
    ];
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.34)';
    targets.forEach(([cx, cy]) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx + 8, cy);
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx, cy + 8);
      ctx.stroke();
    });

    // Gentle Cobalt lightfield sweep
    const sweepX = ((sheenPhase % 1) * (width + 240)) - 120;
    const grad = ctx.createLinearGradient(sweepX - 90, 0, sweepX + 90, height);
    grad.addColorStop(0, 'rgba(15, 98, 254, 0)');
    grad.addColorStop(0.5, 'rgba(59, 130, 246, 0.08)');
    grad.addColorStop(1, 'rgba(15, 98, 254, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Coordinate reticle tracking pointer via gsap.quickTo
    if (reticle.alpha > 0.02) {
      const rx = clamp(reticle.x, 8, width - 8);
      const ry = clamp(reticle.y, 8, height - 8);
      ctx.save();
      ctx.globalAlpha = reticle.alpha;
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx, height);
      ctx.moveTo(0, ry);
      ctx.lineTo(width, ry);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#3B82F6';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(rx, ry, 7, 0, Math.PI * 2);
      ctx.stroke();

      const mmX = Math.round((rx / Math.max(1, width)) * 4500);
      const mmY = Math.round((ry / Math.max(1, height)) * 1800);
      const label = `${mmX}×${mmY}mm`;
      ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
      const tx = rx > width - 92 ? rx - 78 : rx + 11;
      const ty = ry < 24 ? ry + 18 : ry - 9;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(tx - 4, ty - 10, 72, 14);
      ctx.fillStyle = '#93C5FD';
      ctx.fillText(label, tx, ty);
      ctx.restore();
    }
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTime = 0;
  };

  const tick = (now: number) => {
    if (!lastTime) lastTime = now;
    const dt = Math.min(64, now - lastTime);
    lastTime = now;
    phase = (phase + dt * 0.00012) % 1;
    drawFrame(phase);
    rafId = requestAnimationFrame(tick);
  };

  const syncState = () => {
    if (disposed) return;
    const isBoardInert = board.hasAttribute('inert');
    const authOk = typeof isAuthVisible === 'function' ? isAuthVisible() : true;
    const canAnimate =
      !reducedMotionQuery.matches &&
      !document.hidden &&
      inView &&
      !isBoardInert &&
      authOk;
    if (!canAnimate) {
      stopLoop();
      if (authOk && !isBoardInert) drawFrame(0.32);
      return;
    }
    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  };

  board.addEventListener('pointermove', (e) => {
    if (reducedMotionQuery.matches || e.pointerType === 'touch' || !finePointerQuery.matches) return;
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = e.clientX - rect.left;
    const ny = e.clientY - rect.top;
    if (qx && qy && qa) {
      qx(nx);
      qy(ny);
      qa(1);
    } else {
      reticle.x = nx;
      reticle.y = ny;
      reticle.alpha = 1;
    }
  }, {signal: bindings.signal});

  board.addEventListener('pointerleave', () => {
    if (qa) qa(0);
    else reticle.alpha = 0;
  }, {signal: bindings.signal});

  if ('MutationObserver' in window) {
    const mo = new MutationObserver(() => syncState());
    observers.push(mo);
    mo.observe(board, { attributes: true, attributeFilter: ['inert'] });
  }

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
        syncState();
      },
      { threshold: 0.01 }
    );
    observers.push(io);
    io.observe(board);
  }

  if ('ResizeObserver' in window) {

    const ro = new ResizeObserver(() => {
      if (roRaf) return;
      roRaf = requestAnimationFrame(() => {
        roRaf = 0;
        if (board.hasAttribute('inert')) return;
        resize();
        if (!rafId) drawFrame(reducedMotionQuery.matches ? 0.32 : phase);
      });
    });
    observers.push(ro);
    ro.observe(board);
  }

  document.addEventListener('visibilitychange', syncState, {signal: bindings.signal});
  reducedMotionQuery.addEventListener?.('change', syncState, {signal: bindings.signal});

  resize();
  drawFrame(0.32);
  syncState();
  return {
    syncState,
    dispose() {
      disposed = true;
      bindings.abort();
      observers.forEach(observer => observer.disconnect());
      stopLoop();
      cancelAnimationFrame(roRaf);
      gsap.killTweensOf(reticle);
    },
  };
}

function teardownGsapLanding() {
  if (gsapMM) {
    gsapMM.revert();
    gsapMM = null;
  }
  document.documentElement.classList.remove('gsap-stage');
}

function setupGsapLanding() {
  teardownGsapLanding();
  if (!gsap || !ScrollTrigger || !Flip) return;
  if (isAuthViewVisibleFn && !isAuthViewVisibleFn()) return;

  gsapMM = gsap.matchMedia();
  gsapMM.add(
    {
      reduceMotion: '(prefers-reduced-motion: reduce)',
      allowMotion: '(prefers-reduced-motion: no-preference)',
    },
    (context) => {
      const { reduceMotion } = context.conditions || {};
      const diagram = document.getElementById('workflow-diagram');

      if (reduceMotion) {
        document.documentElement.classList.remove('gsap-stage');
        gsap.set('#auth-view [data-enter], #auth-view .bento-card, #auth-view .u424', {
          autoAlpha: 1,
          y: 0,
          clearProps: 'transform,opacity,visibility',
        });
        diagram?.classList.add('is-drawn');
        return undefined;
      }

      document.documentElement.classList.add('gsap-stage');

      // 1. Hero entrance timeline (settles within 480ms, guaranteed clearProps)
      const heroItems = gsap.utils.toArray<Element>('#auth-view .landing-hero > div:first-child [data-enter]');
      const sampleTicket = document.querySelector('#auth-view .sample-ticket');
      if (heroItems.length || sampleTicket) {
        const heroTl = gsap.timeline({
          defaults: { ease: 'power3.out' },
          onComplete: () => {
            gsap.set([...heroItems, sampleTicket].filter(Boolean), {
              clearProps: 'transform,opacity,visibility',
            });
          },
        });
        if (heroItems.length) {
          heroTl.fromTo(
            heroItems,
            { autoAlpha: 0, y: 12 },
            { autoAlpha: 1, y: 0, duration: 0.34, stagger: 0.045 },
            0
          );
        }
        if (sampleTicket) {
          heroTl.fromTo(
            sampleTicket,
            { autoAlpha: 0, y: 14 },
            { autoAlpha: 1, y: 0, duration: 0.40 },
            0.06
          );
        }
      }

      // 2. Scroll CMYK progress bar
      const progressBar = document.getElementById('scroll-cmyk-progress');
      const authView = document.getElementById('auth-view');
      if (progressBar && authView) {
        gsap.fromTo(
          progressBar,
          { scaleX: 0, transformOrigin: 'left center' },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: authView,
              start: 'top top',
              end: 'bottom bottom',
              scrub: true,
            },
          }
        );
      }

      // 3. Workflow SVG draw + sequential node highlight
      if (diagram) {
        const drawLines = diagram.querySelectorAll('.flow-draw-line');
        const nodes = diagram.querySelectorAll('.workflow-node[data-step-index]');
        const wfTl = gsap.timeline({
          scrollTrigger: {
            trigger: diagram,
            start: 'top 86%',
            once: true,
          },
          onComplete: () => diagram.classList.add('is-drawn'),
        });
        if (drawLines.length) {
          wfTl.to(drawLines, {
            strokeDashoffset: 0,
            duration: 0.40,
            stagger: 0.12,
            ease: 'power2.out',
          });
        }
        if (nodes.length) {
          wfTl.fromTo(
            nodes,
            { y: 8, autoAlpha: 0.65 },
            {
              y: 0,
              autoAlpha: 1,
              duration: 0.26,
              stagger: 0.09,
              ease: 'power2.out',
              clearProps: 'transform,opacity,visibility',
            },
            0.05
          );
        }
      }

      // 4. Batched scroll reveals (once: true, never leave scrolled/jumped sections hidden)
      const batchTargets = gsap.utils.toArray<Element>(
        '#auth-view .section-head[data-enter], #auth-view .bento-card, #auth-view .compare-card, #auth-view .step-card, #auth-view .security-item, #auth-view .pricing-card, #auth-view .u424'
      );
      if (batchTargets.length) {
        const revealedSet = new WeakSet();
        const revealBatch = (batch: Element[]) => {
          const fresh = batch.filter((el) => !revealedSet.has(el));
          if (!fresh.length) return;
          fresh.forEach((el) => revealedSet.add(el));
          gsap.to(fresh, {
            autoAlpha: 1,
            y: 0,
            duration: 0.32,
            stagger: 0.04,
            ease: 'power2.out',
            overwrite: 'auto',
            onComplete: () => {
              gsap.set(fresh, { clearProps: 'transform,opacity,visibility' });
            },
          });
        };
        const revealVisibleOrPassed = () => {
          const vh = window.innerHeight || 800;
          const due = batchTargets.filter((el) => {
            if (revealedSet.has(el)) return false;
            const rect = el.getBoundingClientRect();
            return rect.height > 0 && rect.top <= vh * 0.98;
          });
          if (due.length) revealBatch(due);
        };
        gsap.set(batchTargets, { autoAlpha: 0, y: 12 });
        ScrollTrigger.batch(batchTargets, {
          start: 'top 96%',
          once: true,
          onEnter: revealBatch,
          onEnterBack: revealBatch,
        });
        const onScrollCatchup = () => revealVisibleOrPassed();
        window.addEventListener('scroll', onScrollCatchup, { passive: true });
        window.addEventListener('hashchange', onScrollCatchup, { passive: true });
        revealVisibleOrPassed();
        context.add(() => {
          window.removeEventListener('scroll', onScrollCatchup);
          window.removeEventListener('hashchange', onScrollCatchup);
        });
      }

      return () => {
        document.documentElement.classList.remove('gsap-stage');
      };
    }
  );

  ScrollTrigger.refresh();
}

export function initLandingStage({ isAuthViewVisible }: { isAuthViewVisible?: () => boolean } = {}) {
  if (isAuthViewVisible) isAuthViewVisibleFn = isAuthViewVisible;
  const bindings = new AbortController();
  initWorkflowHoverSync(bindings.signal);

  const hasGsap = Boolean(gsap && ScrollTrigger && Flip);
  if (hasGsap && isAuthViewVisibleFn()) {
    setupGsapLanding();
  }


  return {
    hasGsap,
    dispose() {
      bindings.abort();
      syncLandingStage(false);
      isAuthViewVisibleFn = () => false;
    },
  };
}

export function syncLandingStage(authVisible: boolean) {
  if (!authVisible) {
    teardownGsapLanding();
    return;
  }

  if (gsap && ScrollTrigger && Flip) {
    if (!gsapMM) {
      setupGsapLanding();
    } else {
      ScrollTrigger.refresh();
    }
  }
}

export function notifyProofState({ wmOn, approved }: Partial<typeof proofState> = {}) {
  const prevApproved = proofState.approved;
  if (typeof wmOn === 'boolean') proofState.wmOn = wmOn;
  if (typeof approved === 'boolean') proofState.approved = approved;

  const miniQr = document.getElementById('hero-mini-qr');
  if (miniQr) {
    miniQr.hidden = !proofState.approved;
    if (proofState.approved && !prevApproved && gsap && !reducedMotionQuery.matches) {
      gsap.fromTo(
        miniQr,
        { y: 8, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity,visibility' }
      );
    }
  }


}

export function animatePriceSwap(activeBtn: HTMLElement | null, priceEl: HTMLElement | null) {
  const tabsWrap = document.getElementById('landing-price-tabs');
  const useLucianThumb = Boolean(tabsWrap?.classList.contains('u416-ready'));
  const indicator = !useLucianThumb ? (tabsWrap?.querySelector('.tab-flip-indicator') || null) : null;
  const buttons = tabsWrap ? Array.from(tabsWrap.querySelectorAll('[data-lp-term]')) : [];

  if (indicator && activeBtn && gsap && Flip && !reducedMotionQuery.matches) {
    const state = Flip.getState(indicator);
    buttons.forEach((b) => b.classList.toggle('active', b === activeBtn));
    activeBtn.appendChild(indicator);
    Flip.from(state, {
      duration: 0.22,
      ease: 'power3.out',
      onComplete: () => { gsap.set(indicator, { clearProps: 'transform' }); },
    });
  } else if (activeBtn) {
    buttons.forEach((b) => b.classList.toggle('active', b === activeBtn));
    if (indicator && indicator.parentElement !== activeBtn) {
      activeBtn.appendChild(indicator);
    }
  }

  if (priceEl) {
    if (gsap && !reducedMotionQuery.matches) {
      gsap.fromTo(
        priceEl,
        { y: 6, autoAlpha: 0 },
        {
          y: 0,
          autoAlpha: 1,
          duration: 0.2,
          ease: 'power2.out',
          overwrite: true,
          clearProps: 'transform,opacity,visibility',
        }
      );
    } else if (!reducedMotionQuery.matches) {
      priceEl.classList.remove('is-swapping');
      void priceEl.offsetWidth;
      priceEl.classList.add('is-swapping');
    }
  }
}

export const animatePricingTerm = animatePriceSwap;
