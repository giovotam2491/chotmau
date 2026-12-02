/* ==========================================================================
   ChốtMẫu v15 — Ported Lucian UX/UI Interactive Behaviors (MIT License)
   CSP compliant (script-src 'self', zero inline scripts/handlers)
   ========================================================================== */

const rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

/* Lucian UX/UI Prompt #219 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#219 */
function initThemeToggles() {
  const buttons = Array.from(document.querySelectorAll('[data-theme-toggle]'));
  if (!buttons.length) return;

  const getTheme = () => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

  const syncButtons = () => {
    const dark = getTheme() === 'dark';
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(dark));
      btn.setAttribute('aria-label', dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối');
      btn.setAttribute('title', dark ? 'Đang bật chế độ Tối — bấm để chuyển Sáng' : 'Đang bật chế độ Sáng — bấm để chuyển Tối');
    });
  };

  const applyTheme = (nextTheme) => {
    document.documentElement.setAttribute('data-theme', nextTheme);
    try {
      localStorage.setItem('chotmau_theme', nextTheme);
    } catch {}
    syncButtons();
  };

  let fallbackTimer = 0;

  buttons.forEach((btn) => {
    if (btn.dataset.boundTheme === '1') return;
    btn.dataset.boundTheme = '1';
    btn.addEventListener('click', () => {
      const nextTheme = getTheme() === 'dark' ? 'light' : 'dark';
      const rect = btn.getBoundingClientRect();
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);
      const maxR = Math.ceil(
        Math.hypot(
          Math.max(cx, window.innerWidth - cx),
          Math.max(cy, window.innerHeight - cy)
        )
      );

      clearTimeout(fallbackTimer);

      if (typeof document.startViewTransition === 'function' && !rmQuery.matches) {
        let applied = false;
        const commitTheme = () => {
          if (applied) return;
          applied = true;
          clearTimeout(fallbackTimer);
          applyTheme(nextTheme);
        };
        // Idempotent 120ms fallback for Android WebView where startViewTransition callback may stall.
        fallbackTimer = setTimeout(commitTheme, 120);
        try {
          const transition = document.startViewTransition(commitTheme);
          transition.ready
            .then(() => {
              document.documentElement.animate(
                {
                  clipPath: [`circle(0px at ${cx}px ${cy}px)`, `circle(${maxR}px at ${cx}px ${cy}px)`],
                },
                {
                  duration: 500,
                  easing: 'cubic-bezier(.65,0,.35,1)',
                  pseudoElement: '::view-transition-new(root)',
                }
              );
            })
            .catch(() => {});
        } catch {
          commitTheme();
        }
      } else {
        applyTheme(nextTheme);
      }
    });
  });

  syncButtons();
}

/* Lucian UX/UI Prompt #002 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#002 */
function initMagneticCta() {
  document.querySelectorAll('.u002').forEach((root) => {
    if (root.dataset.boundMag === '1') return;
    root.dataset.boundMag = '1';
    const btn = root.querySelector('.u002-btn');
    const mag = root.querySelector('.u002-mag');
    const txt = root.querySelector('.u002-txt');
    const orb = root.querySelector('.u002-orb');
    if (!btn || !mag || !txt || !orb) return;

    let resetTimer = 0;
    root.addEventListener('pointermove', (e) => {
      if (rmQuery.matches || e.pointerType === 'touch' || !finePointerQuery.matches) return;
      const r = btn.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const p = Math.max(0, 1 - Math.hypot(dx, dy) / 220);
      mag.style.translate = `${(dx * 0.1 * p).toFixed(1)}px ${(dy * 0.18 * p).toFixed(1)}px`;
      txt.style.translate = `${(dx * 0.04 * p).toFixed(1)}px ${(dy * 0.07 * p).toFixed(1)}px`;
      orb.style.translate = `${(dx * 0.08 * p).toFixed(1)}px ${(dy * 0.12 * p).toFixed(1)}px`;
    });

    root.addEventListener('pointerleave', () => {
      mag.style.translate = '';
      txt.style.translate = '';
      orb.style.translate = '';
    });

    btn.addEventListener('click', () => {
      clearTimeout(resetTimer);
      root.dataset.state = 'idle';
      void btn.offsetWidth;
      root.dataset.state = 'go';
      resetTimer = setTimeout(() => {
        if (root.isConnected) root.dataset.state = 'idle';
      }, rmQuery.matches ? 600 : 1400);
    });
  });

  ['btn-hero-create', 'btn-footer-create'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn || btn.closest('.u002') || btn.dataset.boundMag === '1') return;
    btn.dataset.boundMag = '1';

    btn.addEventListener('pointermove', (e) => {
      if (rmQuery.matches || e.pointerType === 'touch' || !finePointerQuery.matches) return;
      const r = btn.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      btn.style.translate = `${(dx * 0.09).toFixed(1)}px ${(dy * 0.14).toFixed(1)}px`;
    });

    const reset = () => {
      btn.style.translate = '';
    };
    btn.addEventListener('pointerleave', reset);
    btn.addEventListener('pointercancel', reset);
    btn.addEventListener('pointerdown', reset);
  });
}

/* Lucian UX/UI Prompt #412 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#412 */
function initMobileMenu() {
  const topbar = document.getElementById('landing-topbar');
  if (!topbar || topbar.dataset.boundMenu === '1') return;
  const burger = topbar.querySelector('.u412-bg');
  const drawer = topbar.querySelector('.u412-sh');
  if (!burger || !drawer) return;
  topbar.dataset.boundMenu = '1';

  let isOpen = false;
  if (!drawer.id) drawer.id = 'u412-mobile-nav';
  burger.setAttribute('aria-controls', drawer.id);
  drawer.inert = true;

  const setOpen = (next, focusBack = false) => {
    isOpen = Boolean(next);
    topbar.classList.toggle('u412-open', isOpen);
    burger.setAttribute('aria-expanded', String(isOpen));
    burger.setAttribute('aria-label', isOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng');
    drawer.inert = !isOpen;
    if (focusBack) burger.focus({ preventScroll: true });
  };

  burger.addEventListener('click', () => setOpen(!isOpen));

  topbar.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false, true);
    }
  });

  drawer.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => setOpen(false));
  });

  drawer.querySelectorAll('[data-mobile-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-mobile-jump');
      setOpen(false);
      if (targetId) document.getElementById(targetId)?.click();
    });
  });
}

/* Lucian UX/UI Prompt #414 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#414 */
function initAnnouncementPill() {
  const root = document.querySelector('.u414');
  if (!root || root.dataset.boundPill === '1') return;
  const msgs = Array.from(root.querySelectorAll('.u414-m'));
  const box = root.querySelector('.u414-msgs');
  const closeBtn = root.querySelector('.u414-x');
  const sparkBtn = root.querySelector('.u414-sp');
  const bd = root.querySelector('.u414-bd');
  if (!msgs.length || !box || !closeBtn || !sparkBtn || !bd) return;
  root.dataset.boundPill = '1';

  let cur = 0;
  let timer = 0;
  let hover = false;
  let minimized = false;

  const show = (i) => {
    const prev = cur;
    msgs.forEach((m, k) => {
      m.classList.toggle('is-out', k === prev && k !== i);
      m.classList.toggle('is-on', k === i);
      m.tabIndex = k === i ? 0 : -1;
      m.setAttribute('aria-hidden', String(k !== i));
    });
    cur = i;
    setTimeout(() => {
      if (msgs[prev] && prev !== cur) msgs[prev].classList.remove('is-out');
    }, 650);
  };

  const tick = () => {
    clearTimeout(timer);
    if (rmQuery.matches || msgs.length < 2) return;
    timer = setTimeout(() => {
      if (!root.isConnected) return;
      if (!hover && !minimized && !root.contains(document.activeElement)) {
        show((cur + 1) % msgs.length);
      }
      tick();
    }, 3400);
  };

  const fold = (v) => {
    minimized = v;
    root.classList.toggle('is-min', v);
    bd.inert = v;
    sparkBtn.tabIndex = v ? 0 : -1;
    sparkBtn.setAttribute('aria-label', v ? 'Hiện thông báo nổi bật' : 'Thu gọn thông báo');
    sparkBtn.setAttribute('aria-expanded', String(!v));
    (v ? sparkBtn : closeBtn).focus({ preventScroll: true });
  };

  box.addEventListener('pointerenter', () => { hover = true; });
  box.addEventListener('pointerleave', () => { hover = false; });
  closeBtn.addEventListener('click', () => fold(true));
  sparkBtn.addEventListener('click', () => { if (minimized) fold(false); });

  msgs.forEach((m, k) => {
    m.tabIndex = k === 0 ? 0 : -1;
    m.setAttribute('aria-hidden', String(k !== 0));
  });
  sparkBtn.removeAttribute('aria-expanded');
  tick();
}

/* Lucian UX/UI Prompt #419 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#419 */
function initHeroWordReveal() {
  const h1 = document.querySelector('.u419-title[data-l1][data-l2]');
  if (!h1 || h1.dataset.revealed === '1') return;
  h1.dataset.revealed = '1';

  const lines = [h1.getAttribute('data-l1') || '', h1.getAttribute('data-l2') || ''].filter(Boolean);
  if (!lines.length) return;
  h1.setAttribute('aria-label', lines.join(' '));
  h1.innerHTML = '';

  let idx = 0;
  lines.forEach((line, li) => {
    const ln = document.createElement('span');
    ln.className = 'ln';
    ln.setAttribute('aria-hidden', 'true');
    const words = line.trim().split(/\s+/);
    words.forEach((w, wi) => {
      const wrap = document.createElement('span');
      const isHighlight = li === lines.length - 1 && wi >= Math.max(0, words.length - 3);
      wrap.className = 'u419-w' + (isHighlight ? ' gr' : '');
      const inner = document.createElement('span');
      inner.textContent = w;
      inner.style.setProperty('--i', String(idx++));
      wrap.appendChild(inner);
      ln.appendChild(wrap);
      if (wi < words.length - 1) ln.appendChild(document.createTextNode(' '));
    });
    h1.appendChild(ln);
  });
}

/* Lucian UX/UI Prompt #416 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#416 */
function initUniversalSegmentedTabs() {
  const tabResizeObserver = 'ResizeObserver' in window
    ? new ResizeObserver((entries) => {
        entries.forEach((entry) => {
          syncTabThumb(entry.target, false);
        });
      })
    : null;

  function getTabButtons(tl) {
    return Array.from(tl.querySelectorAll(':scope > .tab-btn, :scope > .u416-tab'));
  }

  function getActiveIndex(buttons) {
    const activeIdx = buttons.findIndex((b) => b.classList.contains('active'));
    if (activeIdx >= 0) return activeIdx;
    const ariaIdx = buttons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    return ariaIdx >= 0 ? ariaIdx : 0;
  }

  function syncTabThumb(tl, animate = true) {
    if (!tl || !tl.isConnected) return;
    const th = tl.querySelector(':scope > .u416-th');
    const buttons = getTabButtons(tl);
    if (!th || !buttons.length) return;

    const idx = getActiveIndex(buttons);
    const activeBtn = buttons[idx];
    if (!activeBtn || activeBtn.offsetWidth === 0) return;

    const prevIdx = Number(tl.dataset.u416Idx ?? idx);
    const dir = idx >= prevIdx ? 1 : -1;
    tl.dataset.u416Idx = String(idx);

    const W = tl.clientWidth;
    const isOverflowing = tl.scrollWidth > W + 2;

    if (!animate || rmQuery.matches) {
      th.style.transition = 'none';
    } else {
      th.style.transition = '';
    }

    th.style.setProperty('--tl', dir > 0 ? '.56s' : '.34s');
    th.style.setProperty('--tr', dir > 0 ? '.34s' : '.56s');
    th.style.setProperty('--l', `${activeBtn.offsetLeft}px`);
    th.style.setProperty('--t', `${activeBtn.offsetTop}px`);
    th.style.setProperty('--h', `${activeBtn.offsetHeight}px`);

    if (isOverflowing) {
      th.style.right = 'auto';
      th.style.width = `${activeBtn.offsetWidth}px`;
    } else {
      th.style.width = '';
      th.style.right = '';
      th.style.setProperty('--r', `${Math.max(3, W - activeBtn.offsetLeft - activeBtn.offsetWidth)}px`);
    }

    if (!animate || rmQuery.matches) {
      void th.offsetWidth;
      th.style.transition = '';
    }

    buttons.forEach((b, k) => {
      b.setAttribute('aria-selected', String(k === idx));
    });
  }

  function enhanceTabContainer(tl) {
    if (!tl || tl.dataset.u416Bound === '1') {
      syncTabThumb(tl, true);
      return;
    }
    const buttons = getTabButtons(tl);
    if (!buttons.length) return;

    tl.dataset.u416Bound = '1';
    tl.classList.add('u416-ready');

    let th = tl.querySelector(':scope > .u416-th');
    if (!th) {
      th = document.createElement('span');
      th.className = 'u416-th';
      th.setAttribute('aria-hidden', 'true');
      tl.prepend(th);
    }

    // Hide legacy GSAP flip indicator inside #landing-price-tabs so thumb never doubles
    tl.querySelectorAll('.tab-flip-indicator').forEach((ind) => {
      ind.style.display = 'none';
    });

    tl.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.tab-btn, .u416-tab') : null;
      if (!btn || !tl.contains(btn)) return;
      queueMicrotask(() => syncTabThumb(tl, true));
    });

    tl.addEventListener('keydown', (e) => {
      const btns = getTabButtons(tl).filter((b) => !b.disabled);
      if (btns.length < 2) return;
      const cur = btns.indexOf(document.activeElement);
      if (cur === -1) return;

      const isTablist = tl.getAttribute('role') === 'tablist';
      let nextIdx = null;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = btns.length - 1;
      else if (!isTablist && e.key === 'ArrowRight') nextIdx = (cur + 1) % btns.length;
      else if (!isTablist && e.key === 'ArrowLeft') nextIdx = (cur - 1 + btns.length) % btns.length;

      if (nextIdx === null) return;
      e.preventDefault();
      btns[nextIdx].focus({ preventScroll: true });
      btns[nextIdx].click();
    });

    tabResizeObserver?.observe(tl);
    requestAnimationFrame(() => syncTabThumb(tl, false));
  }

  const scanTabs = (root = document) => {
    root.querySelectorAll('.tabs, .u416-tl').forEach(enhanceTabContainer);
  };

  scanTabs();

  if ('MutationObserver' in window) {
    let flushQueued = false;
    const pendingTabs = new Set();
    const queueFlush = (tl) => {
      if (!tl) return;
      pendingTabs.add(tl);
      if (!flushQueued) {
        flushQueued = true;
        queueMicrotask(() => {
          flushQueued = false;
          pendingTabs.forEach((item) => syncTabThumb(item, true));
          pendingTabs.clear();
        });
      }
    };

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'childList') {
          m.addedNodes.forEach((node) => {
            if (!(node instanceof Element)) return;
            if (node.matches('.tabs, .u416-tl')) enhanceTabContainer(node);
            else if (node.querySelector?.('.tabs, .u416-tl')) scanTabs(node);
          });
          const tl = m.target instanceof Element ? m.target.closest('.tabs, .u416-tl') : null;
          if (tl) queueFlush(tl);
        } else if (m.type === 'attributes' && m.target instanceof Element) {
          if (m.target.classList.contains('u416-th') || m.target.classList.contains('u416-ready')) continue;
          const tl = m.target.closest('.tabs, .u416-tl');
          if (tl) queueFlush(tl);
        }
      }
    });

    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });
  }
}

/* Lucian UX/UI Prompt #424 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#424 */
function initFaqAccordion() {
  document.querySelectorAll('.u424, [data-u424]').forEach((root) => {
    if (root.dataset.u424Bound === '1') return;
    const items = Array.from(root.querySelectorAll('.u424-it'));
    if (!items.length) return;
    root.dataset.u424Bound = '1';

    const qs = items.map((it) => it.querySelector('.u424-q')).filter(Boolean);
    const uid = 'u424-' + Math.random().toString(36).slice(2, 7);

    items.forEach((it, i) => {
      const a = it.querySelector('.u424-a');
      const q = qs[i];
      if (!a || !q) return;
      if (!q.id) q.id = `${uid}-q${i}`;
      if (!a.id) a.id = `${uid}-a${i}`;
      q.setAttribute('aria-controls', a.id);
      a.setAttribute('aria-labelledby', q.id);
      const isOpen = it.classList.contains('open');
      q.setAttribute('aria-expanded', String(isOpen));
      a.inert = !isOpen;
    });

    const toggle = (i) => {
      items.forEach((it, k) => {
        const a = it.querySelector('.u424-a');
        const q = qs[k];
        if (!a || !q) return;
        const nextOpen = k === i && !it.classList.contains('open');
        it.classList.toggle('open', nextOpen);
        q.setAttribute('aria-expanded', String(nextOpen));
        a.inert = !nextOpen;
      });
    };

    qs.forEach((q, i) => {
      q.addEventListener('click', () => toggle(i));
      q.addEventListener('keydown', (e) => {
        const n = qs.length;
        const to =
          e.key === 'ArrowDown' ? i + 1 :
          e.key === 'ArrowUp' ? i - 1 :
          e.key === 'Home' ? 0 :
          e.key === 'End' ? n - 1 : null;
        if (to === null) return;
        e.preventDefault();
        qs[(to + n) % n].focus();
      });
    });
  });
}

/* Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#432 */
function initUploadDropzones() {
  const EXT_COLORS = {
    pdf: '#DC2626',
    png: '#0F62FE',
    jpg: '#0284C7',
    jpeg: '#0284C7',
    webp: '#059669',
    svg: '#D97706',
  };

  document.querySelectorAll('.u432').forEach((root) => {
    if (root.dataset.u432Bound === '1') return;
    const dz = root.querySelector('.u432-dz');
    const fileInput = root.querySelector('input[type="file"]');
    if (!dz || !fileInput) return;
    root.dataset.u432Bound = '1';

    const ring = root.querySelector('.u432-ring .pg');
    const nm = root.querySelector('.u432-nm');
    const tag = root.querySelector('.u432-doc .tg');
    const tagT = root.querySelector('.u432-doc text');
    let animTimer = 0;

    const showSelection = (files) => {
      clearTimeout(animTimer);
      if (!files || !files.length) {
        root.classList.remove('is-up', 'is-done', 'is-drag');
        if (nm) nm.textContent = '';
        return;
      }
      const first = files[0];
      const ext = (/\.([a-z0-9]+)$/i.exec(first.name) || [, 'FILE'])[1].toLowerCase();
      if (tag) tag.style.setProperty('--c', EXT_COLORS[ext] || '#475569');
      if (tagT) tagT.textContent = ext.slice(0, 4).toUpperCase();
      if (nm) {
        nm.textContent = files.length > 1
          ? `${files.length} file đã chọn (${first.name}...)`
          : first.name;
      }
      root.classList.remove('is-done', 'is-drag');
      root.classList.add('is-up');
      if (ring) ring.style.strokeDashoffset = '289';
      animTimer = setTimeout(() => {
        if (!root.isConnected) return;
        if (ring) ring.style.strokeDashoffset = '0';
        root.classList.add('is-done');
      }, rmQuery.matches ? 20 : 220);
    };

    // Never clear fileInput.value or stopPropagation so studio.js handles files normally
    fileInput.addEventListener('change', () => showSelection(fileInput.files));
    fileInput.form?.addEventListener('reset', () => requestAnimationFrame(() => showSelection(fileInput.files)));

    dz.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === dz) {
        e.preventDefault();
        fileInput.click();
      }
    });

    let dragDepth = 0;
    dz.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragDepth += 1;
      root.classList.add('is-drag');
    });
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    dz.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) root.classList.remove('is-drag');
    });
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      root.classList.remove('is-drag');
      const dropped = e.dataTransfer?.files;
      if (!dropped || !dropped.length) return;
      try {
        const dt = new DataTransfer();
        Array.from(dropped).forEach((f) => dt.items.add(f));
        fileInput.files = dt.files;
      } catch {
        // Fallback if browser blocks programmatic FileList assignment
      }
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
}

/* Lucian UX/UI Prompt #433 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#433 */
function initSwitchFeedback() {
  document.querySelectorAll('.u433-sw-row').forEach((row) => {
    if (row.dataset.u433Bound === '1') return;
    row.dataset.u433Bound = '1';
    const input = row.querySelector('input');
    row.addEventListener('pointerdown', (e) => {
      if (e.button === 0) row.classList.add('is-press');
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => {
      row.addEventListener(ev, () => row.classList.remove('is-press'));
    });
    input?.addEventListener('keydown', (e) => {
      if (e.key === ' ') row.classList.add('is-press');
    });
    input?.addEventListener('keyup', () => row.classList.remove('is-press'));
  });
}

/* Lucian UX/UI Prompt #436 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#436 */
function initDeleteModalIcon() {
  ['btn-confirm-delete', 'btn-adm-confirm-ok'].forEach((btnId) => {
    const btn = document.getElementById(btnId);
    if (!btn || btn.dataset.boundDelAnim === '1') return;
    btn.dataset.boundDelAnim = '1';
    btn.addEventListener('click', () => {
      const modal = btn.closest('.modal');
      if (!modal) return;
      modal.classList.remove('is-del');
      void modal.offsetWidth;
      modal.classList.add('is-del');
    });
  });
}

export function initLucianV15() {
  initThemeToggles();
  initMagneticCta();
  initMobileMenu();
  initAnnouncementPill();
  initHeroWordReveal();
  initUniversalSegmentedTabs();
  initFaqAccordion();
  initUploadDropzones();
  initSwitchFeedback();
  initDeleteModalIcon();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLucianV15, { once: true });
} else {
  initLucianV15();
}
