// ChốtMẫu Landing Stage Controller v15
// - Cobalt/Slate Prepress Canvas with gsap.quickTo reticle
// - Lazy-loaded Three.js 3D Signboard Proof + CMYK Satellites
// - GSAP 3 + ScrollTrigger + Flip choreography (gpu-only, zero card tilt)

import { reducedMotionQuery, finePointerQuery, clamp } from './landing-motion';
import { disposeStage } from './landing-disposal';
import { mount3DScene } from './landing-render';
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
let showToastFn: (message: string, kind?: string) => void = () => {};
let threePromise: Promise<typeof import('three')> | null = null;
let stage3D: ReturnType<typeof mount3DScene> | null = null;
let is3DOpen = false;
let is3DBusy = false;
let userChose2D = true;
let pendingMountToken = 0;
let gsapMM: gsap.MatchMedia | null = null;


function shouldAutoMount3D() {
  return false;
}

function hasWebGLSupport() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(
      probe.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
        probe.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
        probe.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

function dispose3D() {
  if (!stage3D) return;
  const scene = stage3D;
  stage3D = null;
  disposeStage(scene);
}

function set2DBoardVisibility(visible: boolean) {
  const board2D = document.getElementById('hero-proof-board');
  const wrap3D = document.getElementById('hero-3d-wrap');
  const toggleBtn = document.querySelector<HTMLButtonElement>('#hero-toggle-3d');
  const hintEl = document.getElementById('hero-proof-hint');

  if (visible) {
    if (board2D) {
      board2D.removeAttribute('inert');
      board2D.removeAttribute('aria-hidden');
      board2D.classList.remove('is-hidden-stage');
    }
    if (wrap3D) wrap3D.hidden = true;
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', 'false');
      toggleBtn.textContent = '3D';
    }
    if (hintEl) {
      hintEl.textContent = 'Chạm ghim #1, #2 hoặc bấm lên bảng để ghim thử';
    }
    is3DOpen = false;
  } else {
    if (board2D) {
      board2D.setAttribute('inert', '');
      board2D.setAttribute('aria-hidden', 'true');
      board2D.classList.add('is-hidden-stage');
    }
    if (wrap3D) wrap3D.hidden = false;
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', 'true');
      toggleBtn.textContent = '2D';
    }
    if (hintEl) {
      hintEl.textContent = 'Di chuột soi ánh sáng 3D hoặc bấm "2D" để quay lại ghim phẳng';
    }
    is3DOpen = true;
  }
}

function close3DMode() {
  is3DBusy = false;
  const toggleBtn = document.querySelector<HTMLButtonElement>('#hero-toggle-3d');
  if (toggleBtn) {
    toggleBtn.disabled = false;
    toggleBtn.removeAttribute('aria-busy');
  }
  dispose3D();
  set2DBoardVisibility(true);
}

async function open3DScene({ isAuto = false } = {}) {
  if (is3DBusy || is3DOpen) return false;
  const toggleBtn = document.querySelector<HTMLButtonElement>('#hero-toggle-3d');
  const wrap3D = document.getElementById('hero-3d-wrap');
  const stageEl = document.getElementById('hero-proof-stage');
  if (!toggleBtn || !wrap3D || !stageEl) return false;

  if (!hasWebGLSupport()) {
    if (!isAuto) {
      close3DMode();
      showToastFn('Trình duyệt chưa hỗ trợ WebGL 3D — đang hiển thị bản ghim 2D.', 'error');
    }
    return false;
  }

  const mountToken = ++pendingMountToken;
  is3DBusy = true;
  toggleBtn.disabled = true;
  toggleBtn.setAttribute('aria-busy', 'true');
  toggleBtn.textContent = 'Đang mở 3D...';

  try {
    if (!threePromise) {
      threePromise = import('three');
    }
    const artwork = document.getElementById('hero-sign-face');
    if (!(artwork instanceof HTMLImageElement)) throw new Error('Missing artwork');
    const [THREE] = await Promise.all([threePromise, artwork.decode()]);
    if (
      mountToken !== pendingMountToken ||
      userChose2D ||
      (isAuthViewVisibleFn && !isAuthViewVisibleFn()) ||
      (isAuto && reducedMotionQuery.matches)
    ) {
      if (mountToken === pendingMountToken) {
        set2DBoardVisibility(true);
      }
      return false;
    }
    stage3D = mount3DScene(THREE, wrap3D, stageEl, artwork, {
      proofState, isOpen: () => is3DOpen, isVisible: isAuthViewVisibleFn, close: close3DMode, toast: showToastFn,
    });
    set2DBoardVisibility(false);
    stage3D.handleResize();
    stage3D.syncLoop();
    return true;
  } catch {
    threePromise = null;
    if (mountToken === pendingMountToken) {
      close3DMode();
      if (!isAuto) {
        showToastFn('Trình duyệt chưa hỗ trợ WebGL 3D — đang hiển thị bản ghim 2D.', 'error');
      }
    }
    return false;
  } finally {
    if (mountToken === pendingMountToken) {
      is3DBusy = false;
      toggleBtn.disabled = false;
      toggleBtn.removeAttribute('aria-busy');
      if (!is3DOpen && toggleBtn.getAttribute('aria-pressed') !== 'true') {
        toggleBtn.textContent = '3D';
      }
    }
  }
}

function handleToggle3DClick() {
  if (is3DBusy) return;
  if (is3DOpen) {
    userChose2D = true;
    pendingMountToken += 1;
    close3DMode();
    return;
  }
  userChose2D = false;
  open3DScene({ isAuto: false });
}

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

export function exit3DFor2DPins() {
  userChose2D = true;
  pendingMountToken += 1;
  if (is3DOpen || stage3D || is3DBusy) {
    close3DMode();
    return true;
  }
  return false;
}

export function initLandingStage({ isAuthViewVisible, showToast }: { isAuthViewVisible?: () => boolean; showToast?: typeof showToastFn } = {}) {
  if (typeof isAuthViewVisible === 'function') {
    isAuthViewVisibleFn = isAuthViewVisible;
  }
  if (typeof showToast === 'function') {
    showToastFn = showToast;
  }

  const toggleBtn = document.querySelector<HTMLButtonElement>('#hero-toggle-3d');
  if (toggleBtn && !toggleBtn.dataset.bound3d) {
    toggleBtn.dataset.bound3d = '1';
    toggleBtn.addEventListener('click', handleToggle3DClick);
  }

  const bindings = new AbortController();
  initWorkflowHoverSync(bindings.signal);

  const hasGsap = Boolean(gsap && ScrollTrigger && Flip);
  if (hasGsap && isAuthViewVisibleFn()) {
    setupGsapLanding();
  }

  if (shouldAutoMount3D()) {
    open3DScene({ isAuto: true });
  }

  return {
    hasGsap,
    dispose() {
      bindings.abort();
      toggleBtn?.removeEventListener('click', handleToggle3DClick);
      if (toggleBtn) delete toggleBtn.dataset.bound3d;
      syncLandingStage(false);
      isAuthViewVisibleFn = () => false;
      showToastFn = () => {};
    },
  };
}

export function syncLandingStage(authVisible: boolean) {
  if (!authVisible) {
    pendingMountToken += 1;
    if (is3DOpen || stage3D || is3DBusy) {
      close3DMode();
    }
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
  if (shouldAutoMount3D()) {
    open3DScene({ isAuto: true });
  }
  stage3D?.syncLoop?.();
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

  if (!stage3D) return;
  stage3D.wmMesh.visible = proofState.wmOn;
  stage3D.stampGroup.visible = proofState.approved;

  if (proofState.approved && !prevApproved && !reducedMotionQuery.matches && gsap) {
    stage3D.stampTween?.kill();
    stage3D.stampTween = gsap.fromTo(
      stage3D.stampGroup.scale,
      { x: 1.35, y: 1.35, z: 1.35 },
      { x: 1, y: 1, z: 1, duration: 0.24, ease: 'back.out(1.7)' }
    );
  }

  if (reducedMotionQuery.matches || !stage3D.renderer.xr?.isPresenting) {
    stage3D.renderOnce();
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
