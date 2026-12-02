import {
  VIETQR_BANKS,
  apiFetch,
  bankNameByBin,
  bindMoneyPreview,
  buildVietQrUrl,
  closeModal,
  copyText,
  depositStatusMeta,
  escapeHtml,
  formatDateTime,
  formatVnd,
  iconSvg,
  initModalCloseButtons,
  initPasswordToggles,
  openModal,
  renderArtworkPins,
  renderEmptySvgHtml,
  renderPrintNotesHtml,
  renderSpecTableHtml,
  showToast,
  statusMeta,
  uploadDesignFiles,
} from './common.js?v=15';
import {
  animatePricingTerm,
  exit3DFor2DPins,
  initHeroPrepressCanvas,
  initLandingStage,
  notifyProofState,
  syncLandingStage,
} from './landing-stage.js?v=15';

const state = {
  workspace: null,
  projects: [],
  filter: 'all',
  search: '',
  selectedProjectId: null,
  selectedDetail: null,
  activeVersionId: null,
  activePageId: null,
  highlightedPinId: null,
  draftPin: null,
  detailTab: 'notes',
  zoom: 1,
  showPins: true,
  editingProjectId: null,
  lastReadyProject: null,
  billing: null,
  upgradeTerm: '1m',
};

const els = {
  authView: document.getElementById('auth-view'),
  studioView: document.getElementById('studio-view'),
  wsName: document.getElementById('ws-name'),
  wsSub: document.getElementById('ws-sub'),
  planBadge: document.getElementById('btn-plan-badge'),
  resetDemoBtn: document.getElementById('btn-reset-demo'),
  statTotal: document.getElementById('stat-total'),
  statPending: document.getElementById('stat-pending'),
  statChanges: document.getElementById('stat-changes'),
  statApproved: document.getElementById('stat-approved'),
  projectList: document.getElementById('project-list'),
  projectDetail: document.getElementById('project-detail'),
  searchInput: document.getElementById('search-input'),
  filterTabs: document.getElementById('filter-tabs'),
};

initModalCloseButtons();
initPasswordToggles();
bindMoneyPreview('pf-total', 'pf-total-preview');
bindMoneyPreview('pf-deposit', 'pf-deposit-preview');

function isOwner() {
  return state.workspace?.current_member?.role === 'owner';
}

function canViewFinance() {
  const role = state.workspace?.current_member?.role;
  return role === 'owner' || role === 'accountant';
}

const ROLE_LABELS = {
  owner: 'Chủ xưởng',
  accountant: 'Kế toán',
  staff: 'Nhân viên',
};

function getMemberRoleLabel(role) {
  return ROLE_LABELS[role] || 'Nhân viên';
}

function formatMemberLabel(name, role) {
  const roleLabel = getMemberRoleLabel(role);
  const cleanName = String(name || '').trim();
  if (!cleanName) return roleLabel;
  const suffix = `(${roleLabel})`;
  return cleanName.endsWith(suffix) ? cleanName : `${cleanName} ${suffix}`;
}

function stripMemberRoleSuffix(name, role) {
  const cleanName = String(name || '').trim();
  const suffix = `(${getMemberRoleLabel(role)})`;
  if (!cleanName.endsWith(suffix)) return cleanName;
  return cleanName.slice(0, -suffix.length).trim() || cleanName;
}

function switchAuthTab(tab) {
  document.querySelectorAll('[data-auth-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.authTab === tab);
  });
  document.getElementById('form-login').style.display = tab === 'login' ? 'block' : 'none';
  document.getElementById('form-register').style.display = tab === 'register' ? 'block' : 'none';
}

document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
});

function setFilter(nextFilter) {
  state.filter = nextFilter || 'all';
  document.querySelectorAll('.stat-card[data-filter]').forEach((card) => {
    card.classList.toggle('active', card.dataset.filter === state.filter);
  });
  els.filterTabs?.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.filter === state.filter);
  });
  renderProjectList();
}

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

let syncLandingVisuals = () => {};

function isAuthViewVisible() {
  return Boolean(els.authView && window.getComputedStyle(els.authView).display !== 'none');
}

function initHeroProofBoard() {
  const board = document.getElementById('hero-proof-board');
  const popover = document.getElementById('hero-popover-text');
  const popoverBadge = document.getElementById('hero-popover-badge');
  const stampEl = document.getElementById('hero-ink-stamp');
  const wmOverlay = document.getElementById('hero-wm-overlay');
  const toggleWm = document.getElementById('hero-toggle-wm');
  const simSignBtn = document.getElementById('hero-sign-qr-btn');

  if (!board || !popover) return { syncState: () => {} };

  const canvasCtrl = initHeroPrepressCanvas(board, isAuthViewVisible);

  const resetTilt = () => {
    board.style.setProperty('--rx', '0deg');
    board.style.setProperty('--ry', '0deg');
  };

  const resetLight = () => {
    resetTilt();
    board.style.setProperty('--light-opacity', '0');
  };

  const bindPinSafety = (pinEl) => {
    pinEl.addEventListener('pointermove', (e) => {
      e.stopPropagation();
      resetTilt();
    });
    pinEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      resetTilt();
    });
  };

  board.addEventListener('pointermove', (e) => {
    if (!finePointerQuery.matches || reducedMotionQuery.matches) {
      resetLight();
      return;
    }
    if (e.target instanceof Element && e.target.closest('.pin-marker')) {
      resetTilt();
      return;
    }
    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const ry = Math.max(-2.5, Math.min(2.5, (nx - 0.5) * 5));
    const rx = Math.max(-2.5, Math.min(2.5, (0.5 - ny) * 5));
    board.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    board.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    board.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
    board.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
    board.style.setProperty('--light-opacity', '1');
  });

  board.addEventListener('pointerdown', resetTilt);
  board.addEventListener('pointerleave', resetLight);

  const pinNotes = {
    '1': {
      html: '<strong>#1 Chị Lan (Khách):</strong> Sửa số hotline thành 0988 999 888 và đẩy cỡ chữ lớn hơn giúp chị.',
      badgeCls: 'badge badge-changes',
      badgeText: 'Khách yêu cầu sửa',
    },
    '2': {
      html: '<strong>#2 Hùng (Thiết kế):</strong> Đã nâng chữ nổi Mica 3D chân fomex 5cm, sáng đèn hắt nền Alu xanh đậm.',
      badgeCls: 'badge badge-approved',
      badgeText: 'Đã phản hồi',
    },
  };

  const updatePopover = (html, badgeCls, badgeText) => {
    popover.innerHTML = html;
    if (popoverBadge) {
      popoverBadge.className = badgeCls;
      popoverBadge.textContent = badgeText;
    }
  };

  let wmOn = true;
  toggleWm?.addEventListener('click', () => {
    wmOn = !wmOn;
    if (wmOverlay) wmOverlay.style.display = wmOn ? 'grid' : 'none';
    toggleWm.textContent = wmOn ? 'Watermark: Bật' : 'Watermark: Tắt';
    notifyProofState({ wmOn, approved: simulatedApproved });
  });

  const toggleHeroPins = document.getElementById('hero-toggle-pins');
  let heroPinsOn = true;
  const setHeroPinsVisible = (visible) => {
    heroPinsOn = Boolean(visible);
    board.classList.toggle('pins-hidden', !heroPinsOn);
    if (toggleHeroPins) {
      toggleHeroPins.textContent = heroPinsOn ? 'Ẩn ghim' : 'Hiện ghim';
      toggleHeroPins.setAttribute('aria-pressed', heroPinsOn ? 'false' : 'true');
    }
  };
  toggleHeroPins?.addEventListener('click', () => {
    const exited3D = exit3DFor2DPins();
    if (exited3D) {
      setHeroPinsVisible(true);
      return;
    }
    setHeroPinsVisible(!heroPinsOn);
  });

  let simulatedApproved = false;
  simSignBtn?.addEventListener('click', () => {
    simulatedApproved = !simulatedApproved;
    if (stampEl) {
      stampEl.className = simulatedApproved ? 'ink-stamp' : 'ink-stamp pending';
      stampEl.textContent = simulatedApproved ? 'ĐÃ DUYỆT' : 'CHỜ DUYỆT';
      if (!reducedMotionQuery.matches) {
        stampEl.classList.remove('is-stamping');
        void stampEl.offsetWidth;
        stampEl.classList.add('is-stamping');
      }
    }
    simSignBtn.textContent = simulatedApproved ? 'Đưa chờ duyệt' : 'Ký chốt thử';
    if (simulatedApproved) {
      updatePopover(
        '<strong>Đã ký chốt Bản 2:</strong> Khóa cứng bản vẽ trước khi cắt CNC — tự bật VietQR cọc 1.500.000đ về thẳng STK xưởng.',
        'badge badge-approved',
        'Đã khóa in + VietQR'
      );
    } else {
      const def = pinNotes['1'];
      updatePopover(def.html, def.badgeCls, def.badgeText);
    }
    notifyProofState({ wmOn, approved: simulatedApproved });
  });

  board.querySelectorAll('[data-hero-pin]').forEach((btn) => {
    bindPinSafety(btn);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      resetTilt();
      board.querySelectorAll('.pin-marker').forEach((b) => b.classList.remove('highlighted'));
      btn.classList.add('highlighted');
      const note = pinNotes[btn.dataset.heroPin];
      if (note) updatePopover(note.html, note.badgeCls, note.badgeText);
    });
  });

  let customPin = null;
  const triggerCustomPinDrop = (pinEl) => {
    if (reducedMotionQuery.matches) return;
    pinEl.style.animation = 'none';
    void pinEl.offsetWidth;
    pinEl.style.animation = '';
  };

  board.addEventListener('click', (e) => {
    setHeroPinsVisible(true);
    resetTilt();
    let ratioX;
    let ratioY;
    if (
      e.target === board &&
      typeof e.offsetX === 'number' &&
      typeof e.offsetY === 'number' &&
      board.clientWidth > 0 &&
      board.clientHeight > 0
    ) {
      ratioX = e.offsetX / board.clientWidth;
      ratioY = e.offsetY / board.clientHeight;
    } else {
      const rect = board.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      ratioX = (e.clientX - rect.left) / rect.width;
      ratioY = (e.clientY - rect.top) / rect.height;
    }
    const x = Math.min(94, Math.max(6, Math.round(ratioX * 100)));
    const y = Math.min(86, Math.max(14, Math.round(ratioY * 100)));

    board.querySelectorAll('.pin-marker').forEach((b) => b.classList.remove('highlighted'));
    if (!customPin) {
      customPin = document.createElement('button');
      customPin.type = 'button';
      customPin.className = 'pin-marker draft highlighted';
      customPin.textContent = '3';
      customPin.setAttribute('aria-label', 'Ghim thử #3 của bạn');
      bindPinSafety(customPin);
      customPin.addEventListener('click', (ev) => {
        ev.stopPropagation();
        resetTilt();
        board.querySelectorAll('.pin-marker').forEach((b) => b.classList.remove('highlighted'));
        customPin.classList.add('highlighted');
        updatePopover(
          '<strong>#3 Ghim thử của bạn:</strong> Khách ngoài mở link Zalo cũng chạm trực tiếp lên ảnh như vậy để chỉ đúng chỗ cần sửa.',
          'badge badge-pending',
          'Đã đặt ghim thử'
        );
      });
      board.appendChild(customPin);
    } else {
      customPin.classList.add('highlighted');
    }
    customPin.style.left = `${x}%`;
    customPin.style.top = `${y}%`;
    triggerCustomPinDrop(customPin);
    updatePopover(
      '<strong>#3 Ghim thử của bạn:</strong> Khách ngoài mở link Zalo cũng chạm trực tiếp lên ảnh như vậy để chỉ đúng chỗ cần sửa.',
      'badge badge-pending',
      'Đã đặt ghim thử'
    );
  });

  return canvasCtrl;
}

function initScrollCmykProgress() {
  const bar = document.getElementById('scroll-cmyk-progress');
  if (!bar) return;

  let rafPending = false;
  const update = () => {
    rafPending = false;
    if (!isAuthViewVisible()) {
      bar.style.setProperty('--scroll-progress', '0');
      return;
    }
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    bar.style.setProperty('--scroll-progress', ratio.toFixed(4));
  };

  const scheduleUpdate = () => {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate, { passive: true });
  update();
}

function initLandingRevealAndWorkflow() {
  const nodes = Array.from(document.querySelectorAll('#auth-view [data-enter]'));
  const diagram = document.getElementById('workflow-diagram');
  let io = null;

  const revealNode = (el) => {
    if (!el || el.classList.contains('is-in')) return;
    const delay = Math.max(0, Math.min(135, Number(el.dataset.delay || 0)));
    el.style.setProperty('--enter-delay', `${delay}ms`);
    el.classList.add('is-in');
    io?.unobserve(el);
  };

  const revealAll = () => {
    nodes.forEach(revealNode);
    diagram?.classList.add('is-drawn');
  };

  const revealVisibleAndAbove = () => {
    if (!isAuthViewVisible()) return;
    const thresholdY = (window.innerHeight || document.documentElement.clientHeight || 800) + 48;
    nodes.forEach((el) => {
      if (el.classList.contains('is-in')) return;
      const rect = el.getBoundingClientRect();
      if (rect.top <= thresholdY) {
        revealNode(el);
      }
    });
    if (diagram && !diagram.classList.contains('is-drawn')) {
      const dRect = diagram.getBoundingClientRect();
      if (dRect.top <= thresholdY) {
        diagram.classList.add('is-drawn');
      }
    }
  };

  if (nodes.length) {
    document.documentElement.classList.add('js-ready');
    if (reducedMotionQuery.matches || !('IntersectionObserver' in window)) {
      revealAll();
    } else {
      io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            revealNode(entry.target);
          });
        },
        { threshold: 0.01, rootMargin: '0px 0px 48px 0px' }
      );
      nodes.forEach((el) => io.observe(el));

      revealVisibleAndAbove();
      window.addEventListener('scroll', revealVisibleAndAbove, { passive: true });
      window.addEventListener('resize', revealVisibleAndAbove, { passive: true });
      window.addEventListener('hashchange', () => {
        revealVisibleAndAbove();
        setTimeout(revealVisibleAndAbove, 160);
      });
      document.querySelectorAll('#auth-view a[href^="#"]').forEach((link) => {
        link.addEventListener('click', () => {
          setTimeout(revealVisibleAndAbove, 120);
          setTimeout(revealVisibleAndAbove, 460);
        });
      });
      if (window.location.hash) {
        setTimeout(revealVisibleAndAbove, 80);
      }
      setTimeout(revealVisibleAndAbove, 600);
      setTimeout(revealAll, 2400);
    }
  }

  if (diagram) {
    if (reducedMotionQuery.matches || !('IntersectionObserver' in window)) {
      diagram.classList.add('is-drawn');
    } else {
      const diagramIo = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            diagram.classList.add('is-drawn');
            diagramIo.disconnect();
          }
        },
        { threshold: 0.05, rootMargin: '0px 0px 48px 0px' }
      );
      diagramIo.observe(diagram);
    }

    const stepCards = document.querySelectorAll('.step-card[data-step-index]');
    const setActiveStep = (idx, active) => {
      const node = diagram.querySelector(`.workflow-node[data-step-index="${idx}"]`);
      if (node) node.classList.toggle('is-active', active);
    };
    stepCards.forEach((card) => {
      const idx = card.dataset.stepIndex;
      card.addEventListener('mouseenter', () => setActiveStep(idx, true));
      card.addEventListener('mouseleave', () => setActiveStep(idx, false));
      card.addEventListener('focusin', () => setActiveStep(idx, true));
      card.addEventListener('focusout', () => setActiveStep(idx, false));
    });
  }

  reducedMotionQuery.addEventListener?.('change', () => {
    if (reducedMotionQuery.matches) revealAll();
  });

  return revealVisibleAndAbove;
}

function initLandingInteractions() {
  const heroCtrl = initHeroProofBoard();
  const stageCtrl = initLandingStage({ isAuthViewVisible, showToast });
  let revealVisibleAndAbove = null;

  if (!stageCtrl.hasGsap) {
    initScrollCmykProgress();
    revealVisibleAndAbove = initLandingRevealAndWorkflow();
  }

  syncLandingVisuals = () => {
    heroCtrl?.syncState?.();
    syncLandingStage(isAuthViewVisible());
    revealVisibleAndAbove?.();
  };

  const priceMap = {
    '1m': {
      price: '99.000đ',
      unit: ' / tháng',
      note: 'Thanh toán linh hoạt từng tháng (hoặc chỉ 74k/tháng khi trả 1 năm)',
    },
    '6m': {
      price: '83.000đ',
      unit: ' / tháng (trả 499k / 6 tháng)',
      note: 'Tiết kiệm 16% — tặng đủ tính năng nhân viên & lưu trữ dài hạn',
    },
    '1y': {
      price: '74.000đ',
      unit: ' / tháng (trả 890k / năm)',
      note: 'Tiết kiệm 25% (~2.400đ/ngày) — rẻ hơn rất nhiều so với 1 lần đền in sai',
    },
  };

  document.querySelectorAll('[data-lp-term]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = priceMap[btn.dataset.lpTerm] || priceMap['1m'];
      const priceEl = document.getElementById('lp-pro-price');
      const unitEl = document.getElementById('lp-pro-unit');
      const noteEl = document.getElementById('lp-pro-note');
      if (priceEl) priceEl.textContent = item.price;
      if (unitEl) unitEl.textContent = item.unit;
      if (noteEl) noteEl.textContent = item.note;
      animatePricingTerm(btn, priceEl);
    });
  });

  const jumpToAuth = (tab, focusId) => {
    switchAuthTab(tab);
    document.getElementById('auth-card')?.scrollIntoView({ block: 'center' });
    setTimeout(() => document.getElementById(focusId)?.focus(), 180);
  };

  document.getElementById('btn-hero-create')?.addEventListener('click', () => jumpToAuth('register', 'reg-name'));
  document.getElementById('btn-pricing-free')?.addEventListener('click', () => jumpToAuth('register', 'reg-name'));
  document.getElementById('btn-pricing-pro')?.addEventListener('click', () => jumpToAuth('register', 'reg-name'));
  document.getElementById('btn-footer-create')?.addEventListener('click', () => jumpToAuth('register', 'reg-name'));
  document.getElementById('btn-open-login')?.addEventListener('click', () => jumpToAuth('login', 'login-email'));

  apiFetch('/api/billing/info')
    .then((info) => {
      const rawPhone = info?.billing?.support_phone || info?.support_phone || '';
      const digits = String(rawPhone).replace(/\D+/g, '');
      if (!digits) return;
      const zaloUrl = `https://zalo.me/${digits}`;
      ['btn-zalo-support-hero', 'btn-zalo-support-footer'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.href = zaloUrl;
        el.target = '_blank';
        el.rel = 'noopener noreferrer';
      });
    })
    .catch(() => {});
}

initLandingInteractions();

async function bootstrap() {
  const { workspace } = await apiFetch('/api/auth/me');
  state.workspace = workspace;
  if (!workspace) {
    els.authView.style.display = 'block';
    els.studioView.style.display = 'none';
    syncLandingVisuals();
    return;
  }

  els.authView.style.display = 'none';
  els.studioView.style.display = 'block';
  syncLandingVisuals();
  await enterStudio();
}

async function enterStudio() {
  const prjRes = await apiFetch('/api/projects');
  state.projects = prjRes.projects;
  renderWorkspace();
  renderStats();
  renderProjectList();

  if (state.projects.length > 0) {
    const keepId = state.projects.some((p) => p.id === state.selectedProjectId)
      ? state.selectedProjectId
      : state.projects[0].id;
    await selectProject(keepId);
  } else {
    state.selectedProjectId = null;
    state.selectedDetail = null;
    renderDetail();
  }
}

function renderWorkspace() {
  const ws = state.workspace;
  if (!ws) return;
  const mem = ws.current_member;
  const memberLabel = formatMemberLabel(mem?.name || ws.name, mem?.role);

  els.wsName.textContent = ws.name;
  els.wsSub.textContent = `${memberLabel}${ws.phone ? ` • ${ws.phone}` : ''}`;

  els.resetDemoBtn.style.display = ws.is_demo ? 'inline-flex' : 'none';
  const guideEl = document.getElementById('demo-guide-banner');
  if (guideEl) {
    const dismissed = localStorage.getItem('chotmau_hide_demo_guide') === '1';
    guideEl.style.display = ws.is_demo && !dismissed ? 'flex' : 'none';
  }

  if (ws.is_demo) {
    els.planBadge.className = 'badge badge-approved badge-btn';
    els.planBadge.textContent = 'Xưởng Demo (Mở)';
  } else if (ws.plan === 'pro') {
    els.planBadge.className = 'badge badge-approved badge-btn';
    els.planBadge.textContent = ws.days_remaining
      ? `Gói Pro • Còn ${ws.days_remaining} ngày`
      : 'Gói Pro (Không giới hạn)';
  } else {
    els.planBadge.className = `${ws.plan_expired ? 'badge badge-changes' : 'badge badge-pending'} badge-btn`;
    els.planBadge.textContent = ws.plan_expired
      ? `Pro hết hạn (${ws.project_count}/${ws.plan_limit} đơn)`
      : `Gói Free: ${ws.project_count}/${ws.plan_limit} đơn`;
  }

  const expBanner = document.getElementById('expiring-pro-banner');
  const expText = document.getElementById('expiring-pro-text');
  if (expBanner && expText) {
    if (!ws.is_demo && ws.plan === 'pro' && typeof ws.days_remaining === 'number' && ws.days_remaining <= 7) {
      expText.textContent =
        ws.days_remaining <= 1
          ? 'Gói Pro của xưởng sắp hết hạn trong hôm nay. Gia hạn ngay để không bị gián đoạn tạo đơn mới.'
          : `Gói Pro của xưởng còn ${ws.days_remaining} ngày sử dụng. Gia hạn sớm để tiếp tục không giới hạn đơn.`;
      expBanner.style.display = 'flex';
    } else {
      expBanner.style.display = 'none';
    }
  }
}

function renderStats() {
  const all = state.projects;
  const active = all.filter((p) => p.status !== 'cancelled');
  const pendingCount = active.filter((p) => p.status === 'pending_review').length;
  const changesCount = active.filter((p) => p.status === 'changes_requested').length;
  const approvedCount = active.filter((p) => p.status === 'approved').length;
  const completedCount = active.filter((p) => p.status === 'completed').length;
  const cancelledCount = all.filter((p) => p.status === 'cancelled').length;

  els.statTotal.textContent = String(active.length);
  els.statPending.textContent = String(pendingCount);
  els.statChanges.textContent = String(changesCount);
  els.statApproved.textContent = String(approvedCount + completedCount);

  const countMap = {
    all: all.length,
    pending_review: pendingCount,
    changes_requested: changesCount,
    approved: approvedCount,
    completed: completedCount,
    cancelled: cancelledCount,
  };
  const labelMap = {
    all: 'Tất cả',
    pending_review: 'Chờ duyệt',
    changes_requested: 'Cần sửa',
    approved: 'Đã duyệt',
    completed: 'Hoàn tất',
    cancelled: 'Đã hủy',
  };
  els.filterTabs?.querySelectorAll('.tab-btn').forEach((btn) => {
    const key = btn.dataset.filter;
    if (key in countMap) {
      btn.textContent = `${labelMap[key]} (${countMap[key]})`;
    }
  });
}

function renderProjectList() {
  const q = state.search.trim().toLowerCase();
  const filtered = state.projects.filter((p) => {
    if (state.filter !== 'all' && p.status !== state.filter) return false;
    if (
      q
      && !p.title.toLowerCase().includes(q)
      && !p.client_name.toLowerCase().includes(q)
      && !(p.spec_material || '').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    els.projectList.innerHTML = '<div class="empty-state">Chưa có đơn nào khớp bộ lọc.</div>';
    return;
  }

  els.projectList.innerHTML = filtered
    .map((p) => {
      const meta = statusMeta(p.status);
      const depMeta = depositStatusMeta(p.deposit_amount, p.deposit_status);
      const active = p.id === state.selectedProjectId ? ' active' : '';
      return `
        <button type="button" class="project-item${active}" data-project-id="${escapeHtml(p.id)}">
          <img class="project-thumb" src="${escapeHtml(p.latest_image_url || '')}" alt="Ảnh xem trước ${escapeHtml(p.title)}" />
          <div style="min-width:0; flex:1;">
            <div class="project-item-title">${escapeHtml(p.title)}</div>
            <div class="project-item-meta">
              <span>${escapeHtml(p.client_name)}</span>
              <span>• V${p.latest_version_number || 1}</span>
              ${p.due_date ? `<span>• Hẹn ${escapeHtml(p.due_date)}</span>` : ''}
              ${canViewFinance() && p.total_amount > 0 ? `<span class="mono">• ${escapeHtml(formatVnd(p.total_amount))}</span>` : ''}
              ${p.has_pin ? '<span>• PIN</span>' : ''}
              ${p.open_pin_count > 0 ? `<span>• ${p.open_pin_count} góp ý</span>` : ''}
            </div>
            <div class="actions-row" style="margin-top:6px;">
              <span class="badge ${meta.cls}">${meta.label}</span>
              ${canViewFinance() && depMeta ? `<span class="badge ${depMeta.cls}">${depMeta.label}</span>` : ''}
            </div>
          </div>
        </button>
      `;
    })
    .join('');

  els.projectList.querySelectorAll('[data-project-id]').forEach((el) => {
    el.addEventListener('click', async () => {
      await selectProject(el.dataset.projectId);
      if (window.innerWidth <= 960) {
        els.projectDetail.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

async function selectProject(projectId, keepVersion = false) {
  state.selectedProjectId = projectId;
  state.highlightedPinId = null;
  state.draftPin = null;
  if (!keepVersion) state.detailTab = 'notes';
  renderProjectList();

  const { project } = await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`);
  state.selectedDetail = project;
  if (!keepVersion || !project.versions.some((v) => v.id === state.activeVersionId)) {
    const latest = project.versions[project.versions.length - 1];
    state.activeVersionId = latest?.id || null;
    state.activePageId = latest?.pages?.[0]?.id || null;
  } else {
    const activeVer = project.versions.find((v) => v.id === state.activeVersionId);
    if (!activeVer?.pages?.some((pg) => pg.id === state.activePageId)) {
      state.activePageId = activeVer?.pages?.[0]?.id || null;
    }
  }
  renderDetail();
}

function getShareUrl(project) {
  return `${window.location.origin}/p/${project.share_token}`;
}

function buildZaloShareText(project, verNum = 1) {
  const shareUrl = getShareUrl(project);
  const pinHint = project.has_pin
    ? '\n(Link có khóa PIN 4 số riêng tư — anh/chị nhập mã PIN em gửi kèm nhé!)'
    : '';
  return `Dạ chào anh/chị (${project.client_name}), bên em gửi mẫu "${project.title}" (Bản ${verNum}) để anh/chị xem duyệt trước khi làm ạ:\n${shareUrl}${pinHint}\n\nAnh/chị chạm trực tiếp lên ảnh để ghi chú chỗ cần sửa, hoặc bấm "Chốt Duyệt In" giúp em nhé!`;
}

function renderSummaryStripHtml(project) {
  const showMoney = canViewFinance();
  const items = [
    { label: 'Kích thước', val: project.spec_size || 'Chưa ghi' },
    { label: 'Chất liệu', val: project.spec_material || 'Chưa ghi' },
    { label: 'Số lượng', val: project.spec_quantity || '1' },
    showMoney
      ? { label: 'Tổng / Cọc', val: `${formatVnd(project.total_amount)} / ${formatVnd(project.deposit_amount)}` }
      : { label: 'Chế độ xem', val: 'Thợ kỹ thuật (ẩn giá)' },
  ];
  if (project.due_date) {
    items.push({ label: 'Hẹn giao', val: project.due_date });
  }
  return `
    <div class="summary-strip no-print">
      ${items
        .map(
          (i) => `
          <div class="summary-strip-item">
            <span>${escapeHtml(i.label)}</span>
            <strong>${escapeHtml(i.val)}</strong>
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

function renderDetail() {
  const project = state.selectedDetail;
  if (!project) {
    els.projectDetail.innerHTML = renderEmptySvgHtml(
      'Chọn một đơn duyệt mẫu',
      'Chọn đơn ở danh sách bên trái hoặc bấm "+ Tạo phiếu duyệt mới" ở góc trên để gửi link cho khách.'
    );
    return;
  }

  const meta = statusMeta(project.status);
  const financeVisible = canViewFinance();
  const depMeta = financeVisible ? depositStatusMeta(project.deposit_amount, project.deposit_status) : null;
  const isClosed = project.status === 'approved' || project.status === 'completed' || project.status === 'cancelled';
  const canConfirmDeposit = financeVisible && (project.status === 'approved' || project.status === 'completed') && project.deposit_amount > 0 && project.deposit_status !== 'confirmed';
  const canUnconfirmDeposit = financeVisible && project.deposit_amount > 0 && project.deposit_status === 'confirmed';
  const canCompleteOrder = financeVisible && project.status === 'approved';
  const shareUrl = getShareUrl(project);
  const activeVersion =
    project.versions.find((v) => v.id === state.activeVersionId) ||
    project.versions[project.versions.length - 1];
  const approvedVersion =
    project.status === 'approved' || project.status === 'completed'
      ? project.versions.find((v) => v.id === project.approved_version_id) || project.versions[project.versions.length - 1]
      : activeVersion;
  const pages = activeVersion?.pages || [];
  const activePage = pages.find((pg) => pg.id === state.activePageId) || pages[0];
  state.activePageId = activePage?.id || null;

  const versionPillsHtml = project.versions
    .map((v) => {
      const isActive = v.id === activeVersion?.id ? ' active' : '';
      const lockIcon = v.is_locked ? ` ${iconSvg('lock')}` : '';
      const pgCount = v.pages?.length > 1 ? ` (${v.pages.length}tr)` : '';
      return `<button type="button" class="version-pill${isActive}" data-ver-id="${escapeHtml(v.id)}">V${v.version_number}${pgCount}${lockIcon}</button>`;
    })
    .join('');

  const approvedDone = project.status === 'approved' || project.status === 'completed';
  const completedDone = project.status === 'completed';
  const depDone = project.deposit_status === 'confirmed';
  const changesWarn = project.status === 'changes_requested';
  const cancelled = project.status === 'cancelled';
  const stepperHtml = cancelled
    ? ''
    : `
      <div class="stepper no-print" aria-label="Tiến trình đơn hàng">
        <span class="step-node done"><span class="step-node-dot">1</span>Lên mẫu</span>
        <span class="step-line ${changesWarn || approvedDone ? 'done' : ''}"></span>
        <span class="step-node ${approvedDone ? 'done' : changesWarn ? 'warn' : 'current'}"><span class="step-node-dot">2</span>${changesWarn ? 'Khách yêu cầu sửa' : 'Khách duyệt mẫu'}</span>
        <span class="step-line ${approvedDone ? 'done' : ''}"></span>
        <span class="step-node ${approvedDone ? 'done' : ''}"><span class="step-node-dot">3</span>Ký chốt bản in</span>
        ${financeVisible && project.deposit_amount > 0 ? `
          <span class="step-line ${depDone ? 'done' : ''}"></span>
          <span class="step-node ${depDone ? 'done' : approvedDone ? 'current' : ''}"><span class="step-node-dot">4</span>${depDone ? 'Đã nhận cọc SX' : project.deposit_status === 'reported_paid' ? 'Chờ xác nhận cọc' : 'Thu cọc VietQR'}</span>
        ` : ''}
        <span class="step-line ${completedDone ? 'done' : ''}"></span>
        <span class="step-node ${completedDone ? 'done' : approvedDone ? 'current' : ''}"><span class="step-node-dot">${financeVisible && project.deposit_amount > 0 ? '5' : '4'}</span>${completedDone ? 'Đã giao & tất toán' : 'Sản xuất / Giao hàng'}</span>
      </div>
    `;

  const pageLabelMap = new Map(pages.map((pg) => [pg.id, pg.label]));
  const allAnns = activeVersion?.annotations || [];
  const visibleAnns = pages.length > 1 && activePage
    ? allAnns.filter((a) => !a.page_id || a.page_id === activePage.id)
    : allAnns;

  const annsHtml =
    visibleAnns.length === 0
      ? renderEmptySvgHtml('Chưa có ghim góp ý trên mặt này', 'Chạm vào vị trí bất kỳ trên ảnh nếu xưởng muốn gắn lưu ý gửi khách.')
      : visibleAnns
          .map((ann) => {
            const resolved = ann.status === 'resolved';
            const cls = [
              'ann-card',
              resolved ? 'resolved' : '',
              state.highlightedPinId === ann.id ? 'highlighted' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const pinCls = [
              'ann-pin-num',
              ann.author_role === 'studio' ? 'studio' : '',
              resolved ? 'resolved' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const toggleBtn = !isClosed
              ? `<button type="button" class="btn btn-sm" data-toggle-ann="${escapeHtml(ann.id)}" data-next-status="${resolved ? 'open' : 'resolved'}">${resolved ? 'Mở lại' : 'Đã sửa xong'}</button>`
              : '';
            const pgName = pageLabelMap.get(ann.page_id);
            const repliesHtml = (ann.replies || []).length > 0
              ? `<div class="ann-replies">${ann.replies
                  .map(
                    (r) =>
                      `<div class="ann-reply-item"><strong>${escapeHtml(r.author_name)}:</strong> ${escapeHtml(r.content)}</div>`
                  )
                  .join('')}</div>`
              : '';
            const replyFormHtml = project.status !== 'cancelled'
              ? `<form class="ann-reply-form" data-reply-form="${escapeHtml(ann.id)}">
                  <input class="input" aria-label="Trả lời ghim #${ann.pin_number}" placeholder="Trả lời khách ngay tại ghim #${ann.pin_number}..." required />
                  <button type="submit" class="btn btn-primary btn-sm">Gửi</button>
                </form>`
              : '';
            return `
              <div class="${cls}" tabindex="0" role="button" aria-label="Chọn ghim #${ann.pin_number} của ${escapeHtml(ann.author_name)}" data-select-ann="${escapeHtml(ann.id)}" data-ann-page="${escapeHtml(ann.page_id || '')}">
                <div class="ann-head">
                  <div class="actions-row">
                    <span class="${pinCls}">${ann.pin_number}</span>
                    <strong class="text-sm">${escapeHtml(ann.author_name)}</strong>
                  </div>
                  ${toggleBtn}
                </div>
                <div class="text-sm" style="margin-bottom:4px;">${escapeHtml(ann.content)}</div>
                <div class="text-xs text-muted">
                  ${pgName ? `${escapeHtml(pgName)} • ` : ''}${formatDateTime(ann.created_at)} ${resolved ? '• Đã xử lý' : ''}
                </div>
                ${repliesHtml}
                ${replyFormHtml}
              </div>
            `;
          })
          .join('');

  const approvalBanner = project.approval
    ? `
      <div class="cert-box" style="margin-top:12px;">
        <div class="row-between">
          <div>
            <strong class="text-success">LỆNH SẢN XUẤT ĐÃ CHỐT DUYỆT</strong>
            <span class="cert-code" style="margin-left:8px;">${escapeHtml(project.approval.verification_code)}</span>
          </div>
          <span class="ink-stamp">ĐÃ DUYỆT IN</span>
        </div>
        <div class="text-sm" style="margin-top:6px;">
          Người duyệt: <strong>${escapeHtml(project.approval.approver_name)}</strong>
          ${project.approval.approver_phone ? `(${escapeHtml(project.approval.approver_phone)})` : ''}
          • Lúc: ${formatDateTime(project.approval.approved_at)}
        </div>
        ${project.approval.note ? `<div class="text-sm" style="margin-top:4px;">Ghi chú chốt: "${escapeHtml(project.approval.note)}"</div>` : ''}
        ${project.approval.signature_data ? `<div style="margin-top:8px;"><img class="sig-preview" src="${escapeHtml(project.approval.signature_data)}" alt="Chữ ký khách hàng" /></div>` : ''}
      </div>
    `
    : '';

  const draftFormHtml =
    state.draftPin && activeVersion && !activeVersion.is_locked && !isClosed
      ? `
        <form id="studio-pin-form" class="callout callout-info" style="margin-bottom:12px;">
          <label for="studio-pin-text" class="text-xs text-primary" style="display:block; font-weight:700; margin-bottom:6px;">
            Thêm ghim lưu ý gửi khách tại điểm đã chọn
          </label>
          <textarea class="textarea" id="studio-pin-text" required placeholder="Nhập lưu ý gửi khách..." style="min-height:60px; margin-bottom:8px;"></textarea>
          <div class="actions-end">
            <button type="button" class="btn btn-sm" id="btn-cancel-studio-pin">Hủy</button>
            <button type="submit" class="btn btn-primary btn-sm">Gắn ghim</button>
          </div>
        </form>
      `
      : '';

  const logsHtml = (project.logs || [])
    .slice(0, 12)
    .map(
      (l) => `
      <div class="log-item">
        <strong>${escapeHtml(l.actor)}:</strong> ${escapeHtml(l.detail)}
        <div class="text-xs text-muted">${formatDateTime(l.created_at)}</div>
      </div>
    `
    )
    .join('');

  const rightPanelContent = state.detailTab === 'specs'
    ? renderSpecTableHtml(project, { includeInternal: true, hideFinance: !financeVisible })
    : state.detailTab === 'logs'
      ? `<div class="log-list">${logsHtml || '<div class="empty-state">Chưa có nhật ký nào.</div>'}</div>`
      : `${draftFormHtml}<div class="ann-list">${annsHtml}</div>`;

  els.projectDetail.innerHTML = `
    <div class="panel-header" style="flex-wrap:wrap;">
      <div>
        <div class="actions-row">
          <span class="panel-title">${escapeHtml(project.title)}</span>
          <span class="badge ${meta.cls}">${meta.label}</span>
          <span class="badge badge-locked">${escapeHtml(project.category)}</span>
          ${project.has_pin ? '<span class="badge badge-locked">Khóa PIN 4 số</span>' : ''}
          ${depMeta ? `<span class="badge ${depMeta.cls}">${depMeta.label}</span>` : ''}
          ${financeVisible && project.hide_price ? '<span class="badge badge-locked">Ẩn giá link khách</span>' : ''}
        </div>
        <div class="text-sm text-muted" style="margin-top:3px;">
          Xưởng: <strong>${escapeHtml(project.workspace?.name || state.workspace?.name || '')}</strong> • Khách: <strong>${escapeHtml(project.client_name)}</strong>
          ${project.client_phone ? `• ${escapeHtml(project.client_phone)}` : ''}
        </div>
      </div>
      <div class="actions-row no-print">
        ${
          approvedDone
            ? `<button type="button" class="btn btn-primary btn-sm" id="btn-print-order">${iconSvg('printer')} In Lệnh SX (A4)</button>`
            : `<button type="button" class="btn btn-primary btn-sm" id="btn-copy-zalo">${iconSvg('copy')} Copy link Zalo</button>`
        }
        ${!isClosed ? `<button type="button" class="btn btn-success btn-sm" id="btn-open-new-version">${iconSvg('plus')} Up bản sửa</button>` : ''}
        ${canConfirmDeposit ? `<button type="button" class="btn btn-accent btn-sm" id="btn-confirm-deposit">${iconSvg('check')} Đã nhận cọc</button>` : ''}
        ${canCompleteOrder ? `<button type="button" class="btn btn-success btn-sm" id="btn-complete-project">${iconSvg('check')} Đã giao & Tất toán</button>` : ''}
        <a class="btn btn-sm" href="${escapeHtml(shareUrl)}" target="_blank" rel="noopener">${iconSvg('external')} Xem link khách</a>
        <div class="dropdown" id="detail-more-dropdown">
          <button type="button" class="btn btn-sm" id="btn-detail-more" aria-expanded="false" aria-haspopup="menu">Thao tác ${iconSvg('chevronDown')}</button>
          <div class="dropdown-menu" id="detail-more-menu" role="menu">
            ${approvedDone ? `<button type="button" class="dropdown-item" id="btn-copy-zalo">${iconSvg('copy')} Copy link Zalo</button>` : `<button type="button" class="dropdown-item" id="btn-print-order">${iconSvg('printer')} In Lệnh SX (A4)</button>`}
            ${!isClosed ? `<button type="button" class="dropdown-item" id="btn-edit-project">${iconSvg('edit')} Sửa thông tin đơn</button>` : ''}
            <button type="button" class="dropdown-item" id="btn-duplicate-project">${iconSvg('plus')} Tái bản thành đơn mới</button>
            <button type="button" class="dropdown-item" id="btn-rotate-link">${iconSvg('lock')} Đổi link bảo mật mới</button>
            ${canUnconfirmDeposit ? '<button type="button" class="dropdown-item" id="btn-unconfirm-deposit">Hoàn tác xác nhận cọc</button>' : ''}
            ${!isClosed && isOwner() ? '<button type="button" class="dropdown-item danger" id="btn-open-cancel">Hủy đơn (giữ lịch sử)</button>' : ''}
            ${isOwner() ? '<button type="button" class="dropdown-item danger" id="btn-delete-project">Xóa vĩnh viễn đơn</button>' : ''}
          </div>
        </div>
      </div>
    </div>

    <div class="version-bar no-print">
      <div class="version-pills">${versionPillsHtml}</div>
      <div class="text-xs text-muted">
        ${activeVersion?.is_locked ? 'Bản này đã khóa' : 'Đang mở duyệt'} • Bấm <strong>Copy link Zalo</strong> để gửi cho khách
      </div>
    </div>

    <div class="panel-body">
      ${stepperHtml}
      ${renderSummaryStripHtml(project)}
      <div class="detail-split">
        <div class="no-print">
          ${
            activeVersion && !activeVersion.is_locked && !isClosed
              ? '<div class="canvas-hint no-print"><span>Chạm vào vị trí bất kỳ trên ảnh nếu xưởng muốn gắn lưu ý gửi khách</span></div>'
              : '<div class="callout callout-warn no-print text-xs" style="margin-bottom:10px;">Phiên bản này đã khóa (chỉ xem).</div>'
          }
          <div id="studio-artwork-stage"></div>
          ${activeVersion?.note ? `<div class="text-sm text-muted" style="margin-top:10px;"><strong>Ghi chú bản V${activeVersion.version_number}:</strong> ${escapeHtml(activeVersion.note)}</div>` : ''}
          ${approvalBanner}
        </div>
        <div class="no-print">
          <div class="tabs" role="tablist" aria-label="Thông tin chi tiết đơn" style="margin-bottom:12px;">
            <button type="button" class="tab-btn ${state.detailTab === 'notes' ? 'active' : ''}" data-detail-tab="notes">Góp ý (${allAnns.length})</button>
            <button type="button" class="tab-btn ${state.detailTab === 'specs' ? 'active' : ''}" data-detail-tab="specs">Quy cách</button>
            <button type="button" class="tab-btn ${state.detailTab === 'logs' ? 'active' : ''}" data-detail-tab="logs">Nhật ký</button>
          </div>
          ${rightPanelContent}
        </div>
      </div>
      ${renderPrintNotesHtml(project, approvedVersion, {
        includeInternal: true,
        hideFinance: !financeVisible,
        workspaceName: project.workspace?.name || state.workspace?.name || '',
        workspacePhone: project.workspace?.phone || state.workspace?.phone || '',
      })}
    </div>
  `;

  const stageEl = document.getElementById('studio-artwork-stage');
  renderArtworkPins({
    stageEl,
    version: activeVersion,
    activePageId: state.activePageId,
    onSelectPage: (pgId) => {
      state.activePageId = pgId;
      state.highlightedPinId = null;
      state.draftPin = null;
      renderDetail();
    },
    zoom: state.zoom,
    onChangeZoom: (z) => {
      state.zoom = z;
      renderDetail();
    },
    showPins: state.showPins,
    onTogglePins: () => {
      state.showPins = !state.showPins;
      renderDetail();
    },
    watermarkText: '',
    highlightedPinId: state.highlightedPinId,
    draftPin: state.draftPin,
    onSelectPin: (pinId) => {
      state.showPins = true;
      state.highlightedPinId = pinId;
      state.detailTab = 'notes';
      renderDetail();
    },
    onClickStage:
      activeVersion && !activeVersion.is_locked && !isClosed
        ? (coords) => {
            state.showPins = true;
            state.draftPin = coords;
            state.detailTab = 'notes';
            renderDetail();
            document.getElementById('studio-pin-text')?.focus();
          }
        : null,
  });

  // Dropdown wiring
  const moreBtn = document.getElementById('btn-detail-more');
  const moreMenu = document.getElementById('detail-more-menu');
  moreBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = moreMenu?.classList.toggle('open');
    moreBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
  });

  els.projectDetail.querySelectorAll('[data-detail-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.detailTab = btn.dataset.detailTab;
      renderDetail();
    });
  });

  els.projectDetail.querySelectorAll('[data-ver-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prevIdx = Math.max(0, pages.findIndex((pg) => pg.id === state.activePageId));
      state.activeVersionId = btn.dataset.verId;
      const ver = project.versions.find((v) => v.id === state.activeVersionId);
      const nextPages = ver?.pages || [];
      state.activePageId = nextPages[prevIdx]?.id || nextPages[0]?.id || null;
      state.highlightedPinId = null;
      state.draftPin = null;
      renderDetail();
    });
  });

  els.projectDetail.querySelectorAll('[data-select-ann]').forEach((card) => {
    const activateAnn = (e) => {
      if (e.target.closest('button, input, form')) return;
      state.showPins = true;
      if (card.dataset.annPage) state.activePageId = card.dataset.annPage;
      state.highlightedPinId = card.dataset.selectAnn;
      renderDetail();
    };
    card.addEventListener('click', activateAnn);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateAnn(e);
      }
    });
  });

  els.projectDetail.querySelectorAll('[data-reply-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = form.querySelector('input');
      const content = input?.value.trim();
      if (!content) return;
      try {
        await apiFetch(`/api/annotations/${encodeURIComponent(form.dataset.replyForm)}/replies`, {
          method: 'POST',
          body: JSON.stringify({ content }),
        });
        showToast('Đã gửi trả lời vào ghim!', 'success');
        await selectProject(project.id, true);
        await refreshWorkspaceAndList();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  els.projectDetail.querySelectorAll('[data-toggle-ann]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/annotations/${encodeURIComponent(btn.dataset.toggleAnn)}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: btn.dataset.nextStatus }),
        });
        await selectProject(project.id, true);
        await refreshWorkspaceAndList();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('btn-cancel-studio-pin')?.addEventListener('click', () => {
    state.draftPin = null;
    renderDetail();
  });

  document.getElementById('studio-pin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const content = document.getElementById('studio-pin-text').value;
    try {
      await apiFetch(`/api/versions/${encodeURIComponent(activeVersion.id)}/annotations`, {
        method: 'POST',
        body: JSON.stringify({
          pageId: state.draftPin.pageId || state.activePageId,
          xPercent: state.draftPin.xPercent,
          yPercent: state.draftPin.yPercent,
          authorName: state.workspace?.current_member?.name || state.workspace?.name || 'Kỹ thuật xưởng',
          content,
        }),
      });
      state.draftPin = null;
      showToast('Đã gắn ghim lưu ý', 'success');
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-copy-zalo')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
    const verNum = activeVersion?.version_number || 1;
    copyText(buildZaloShareText(project, verNum), 'Đã copy tin nhắn + link gửi Zalo!');
  });

  document.getElementById('btn-print-order')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
    window.print();
  });

  document.getElementById('btn-edit-project')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
    openProjectFormModal(project);
  });

  document.getElementById('btn-duplicate-project')?.addEventListener('click', async () => {
    moreMenu?.classList.remove('open');
    try {
      const { project: cloned } = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/duplicate`, {
        method: 'POST',
      });
      showToast('Đã nhân bản đơn tái bản!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(cloned.id);
    } catch (err) {
      showToast(err.message, 'error');
      if (err.code === 'PLAN_LIMIT_REACHED') openUpgradeModal();
    }
  });

  document.getElementById('btn-rotate-link')?.addEventListener('click', async () => {
    moreMenu?.classList.remove('open');
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/rotate-token`, { method: 'POST' });
      showToast('Đã thu hồi link cũ và tạo link mới!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-open-cancel')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
    document.getElementById('cancel-project-name').textContent = project.title;
    document.getElementById('form-cancel-project').reset();
    openModal('modal-cancel-project');
  });

  document.getElementById('btn-open-new-version')?.addEventListener('click', () => {
    document.getElementById('form-new-version').reset();
    document.getElementById('nv-pages-preview').innerHTML = '';
    openModal('modal-new-version');
  });

  document.getElementById('btn-confirm-deposit')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/confirm-deposit`, { method: 'POST' });
      showToast('Đã xác nhận nhận tiền đặt cọc!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-unconfirm-deposit')?.addEventListener('click', async () => {
    moreMenu?.classList.remove('open');
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/unconfirm-deposit`, { method: 'POST' });
      showToast('Đã hoàn tác trạng thái nhận cọc', 'default');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-complete-project')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/complete`, {
        method: 'POST',
        body: JSON.stringify({ settlePayment: true }),
      });
      showToast('Đã xác nhận hoàn tất giao hàng & tất toán đơn!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('btn-delete-project')?.addEventListener('click', () => {
    moreMenu?.classList.remove('open');
    document.getElementById('del-project-name').textContent = project.title;
    openModal('modal-confirm-delete');
  });
}

document.addEventListener('click', () => {
  const menu = document.getElementById('detail-more-menu');
  const btn = document.getElementById('btn-detail-more');
  if (menu?.classList.contains('open')) {
    menu.classList.remove('open');
    btn?.setAttribute('aria-expanded', 'false');
  }
});

function renderFileSelectionLabels(inputEl, containerEl) {
  if (!inputEl || !containerEl) return;
  const files = Array.from(inputEl.files || []);
  if (files.length <= 1) {
    containerEl.innerHTML = '';
    return;
  }
  containerEl.innerHTML = files
    .map((f, idx) => {
      const def = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || `Mặt ${idx + 1}`;
      return `
        <div class="page-label-row">
          <span class="text-xs text-muted" style="font-weight:700;">#${idx + 1}</span>
          <input class="input" data-custom-page-label="${idx}" value="${escapeHtml(def)}" aria-label="Tên mặt hoặc trang ${idx + 1}" placeholder="Tên mặt / trang ${idx + 1}" />
        </div>
      `;
    })
    .join('');
}

function getCustomPageLabels(containerEl) {
  return Array.from(containerEl?.querySelectorAll('[data-custom-page-label]') || []).map((el) => el.value.trim());
}

function syncBankDepositWarning() {
  const warn = document.getElementById('pf-bank-warn');
  const dep = Number(document.getElementById('pf-deposit')?.value || 0);
  const ws = state.workspace;
  const hasBank = Boolean(ws?.bank_bin && ws?.bank_account);
  if (warn) {
    warn.style.display = dep > 0 && !hasBank ? 'block' : 'none';
  }
}

function openProjectFormModal(existing = null) {
  const form = document.getElementById('form-project');
  form.reset();
  state.editingProjectId = existing?.id || null;
  document.getElementById('pf-pages-preview').innerHTML = '';

  document.getElementById('pf-modal-title').textContent = existing
    ? 'Sửa Thông Tin & Quy Cách Đơn'
    : 'Tạo Phiếu Duyệt Mẫu Mới';
  document.getElementById('btn-submit-pf').textContent = existing
    ? 'Lưu thay đổi'
    : 'Tạo & Lấy Link Gửi Khách';

  document.getElementById('pf-v1-wrap').style.display = existing ? 'none' : 'block';
  document.getElementById('pf-file').required = !existing;
  document.getElementById('pf-clear-pin-wrap').style.display = existing?.has_pin && isOwner() ? 'block' : 'none';
  document.getElementById('pf-clear-pin').checked = false;

  const financeWrap = document.getElementById('pf-finance-wrap');
  if (financeWrap) {
    financeWrap.style.display = canViewFinance() ? 'block' : 'none';
  }
  const ownerEditLock = Boolean(existing && !isOwner());
  document.getElementById('pf-total').disabled = !canViewFinance() || ownerEditLock;
  document.getElementById('pf-deposit').disabled = !canViewFinance() || ownerEditLock;
  document.getElementById('pf-pin').disabled = ownerEditLock;

  const moreSpecs = document.getElementById('pf-more-specs');
  if (moreSpecs) {
    moreSpecs.open = Boolean(existing);
  }

  if (existing) {
    document.getElementById('pf-title').value = existing.title || '';
    document.getElementById('pf-client').value = existing.client_name || '';
    document.getElementById('pf-phone').value = existing.client_phone || '';
    document.getElementById('pf-category').value = existing.category || 'In ấn';
    document.getElementById('pf-due').value = existing.due_date || '';
    document.getElementById('pf-size').value = existing.spec_size || '';
    document.getElementById('pf-qty').value = existing.spec_quantity || '';
    document.getElementById('pf-material').value = existing.spec_material || '';
    document.getElementById('pf-finishing').value = existing.spec_finishing || '';
    document.getElementById('pf-install-addr').value = existing.install_address || '';
    document.getElementById('pf-internal-note').value = existing.internal_note || '';
    document.getElementById('pf-total').value = existing.total_amount || 0;
    document.getElementById('pf-deposit').value = existing.deposit_amount || 0;
    document.getElementById('pf-hide-price').checked = Boolean(existing.hide_price);
    document.getElementById('pf-watermark').checked = Boolean(existing.watermark_enabled);
  } else {
    document.getElementById('pf-hide-price').checked = false;
    document.getElementById('pf-watermark').checked = true;
  }

  document.getElementById('pf-total').dispatchEvent(new Event('input'));
  document.getElementById('pf-deposit').dispatchEvent(new Event('input'));
  syncBankDepositWarning();
  openModal('modal-project-form');
}

async function refreshWorkspaceAndList() {
  const [wsRes, prjRes] = await Promise.all([
    apiFetch('/api/workspace'),
    apiFetch('/api/projects'),
  ]);
  state.workspace = wsRes.workspace;
  state.projects = prjRes.projects;
  renderWorkspace();
  renderStats();
  renderProjectList();
}

async function loadMembersList() {
  if (!isOwner()) return;
  const listEl = document.getElementById('members-list');
  try {
    const { members } = await apiFetch('/api/members');
    listEl.innerHTML = members
      .map((m) => {
        const isSelf = m.id === state.workspace?.current_member?.id;
        const roleTag = getMemberRoleLabel(m.role);
        const displayName = stripMemberRoleSuffix(m.name, m.role);
        const statusBtn = isSelf || m.role === 'owner'
          ? '<span class="badge badge-approved">Đang đăng nhập</span>'
          : `<div class="actions-row">
              <button type="button" class="btn btn-sm" data-toggle-member="${escapeHtml(m.id)}" data-next-active="${m.is_active ? '0' : '1'}">${m.is_active ? 'Khóa tài khoản' : 'Mở khóa'}</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-member="${escapeHtml(m.id)}">Xóa</button>
            </div>`;
        return `
          <div class="copy-row" style="margin-bottom:0;">
            <div>
              <strong class="text-sm">${escapeHtml(displayName)}</strong>
              <span class="badge badge-locked" style="margin-left:5px;">${roleTag}</span>
              <div class="text-xs text-muted">${escapeHtml(m.email)}${m.is_active ? '' : ' • Đã khóa'}</div>
            </div>
            ${statusBtn}
          </div>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-toggle-member]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/members/${encodeURIComponent(btn.dataset.toggleMember)}`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: btn.dataset.nextActive === '1' }),
          });
          showToast('Đã cập nhật trạng thái nhân viên', 'success');
          await loadMembersList();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
    listEl.querySelectorAll('[data-delete-member]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/members/${encodeURIComponent(btn.dataset.deleteMember)}`, {
            method: 'DELETE',
          });
          showToast('Đã xóa tài khoản nhân viên', 'success');
          await loadMembersList();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  } catch (err) {
    listEl.innerHTML = `<div class="text-xs text-danger">${escapeHtml(err.message)}</div>`;
  }
}

function renderUpgradePaymentBox() {
  const ws = state.workspace;
  const cfg = state.billing || {};
  if (!ws) return;
  const termMap = {
    '1m': { label: '1 tháng', amount: cfg.price_1m || 99000 },
    '6m': { label: '6 tháng', amount: cfg.price_6m || 499000 },
    '1y': { label: '1 năm', amount: cfg.price_1y || 890000 },
  };
  const chosen = termMap[state.upgradeTerm] || termMap['1m'];
  const transferCode = `CHOTMAU ${(ws.slug || ws.id).toUpperCase()} ${state.upgradeTerm.toUpperCase()}`;

  document.querySelectorAll('[data-upg-term]').forEach((b) => {
    b.classList.toggle('active', b.dataset.upgTerm === state.upgradeTerm);
    const t = termMap[b.dataset.upgTerm];
    if (t) b.textContent = `${t.label} (${Math.round(t.amount / 1000)}k)`;
  });

  const upgQr = document.getElementById('upg-qr-img');
  const bankText = document.getElementById('upg-bank-text');
  const hasBillingBank = Boolean(cfg.billing_bank_bin && cfg.billing_bank_account);

  if (upgQr && bankText) {
    if (hasBillingBank) {
      upgQr.src = buildVietQrUrl({
        bankBin: cfg.billing_bank_bin,
        accountNo: cfg.billing_bank_account,
        accountName: cfg.billing_bank_owner || 'CHOTMAU',
        amount: chosen.amount,
        info: transferCode,
      });
      upgQr.style.display = 'block';
      upgQr.onerror = () => { upgQr.style.display = 'none'; };
      bankText.innerHTML = `
        <div><strong>Gói ${chosen.label} — ${formatVnd(chosen.amount)}</strong></div>
        <div>Ngân hàng: <strong>${escapeHtml(bankNameByBin(cfg.billing_bank_bin))}</strong></div>
        <div>STK: <strong>${escapeHtml(cfg.billing_bank_account)}</strong>${cfg.billing_bank_owner ? ` • ${escapeHtml(cfg.billing_bank_owner)}` : ''}</div>
        <div>Nội dung CK: <code id="upgrade-code" class="mono">${escapeHtml(transferCode)}</code></div>
      `;
    } else {
      upgQr.style.display = 'none';
      const hotline = cfg.support_phone || '0909 123 456';
      bankText.innerHTML = `
        <div><strong>Gói ${chosen.label} — ${formatVnd(chosen.amount)}</strong></div>
        <div style="margin-top:4px;">Bấm <strong>Gửi yêu cầu kích hoạt Pro</strong> hoặc nhắn Zalo <a href="tel:${escapeHtml(hotline.replace(/\s+/g, ''))}" class="text-primary" style="font-weight:700;">${escapeHtml(hotline)}</a> để nhận STK & kích hoạt ngay trong 15 phút.</div>
        <div style="margin-top:4px;">Mã xưởng: <code id="upgrade-code" class="mono">${escapeHtml(transferCode)}</code></div>
      `;
    }
  }
}

async function openUpgradeModal() {
  if (!isOwner()) {
    showToast('Chỉ chủ xưởng mới có quyền nâng cấp gói', 'error');
    return;
  }
  const ws = state.workspace;
  if (!ws) return;
  if (!state.billing) {
    try {
      const { billing } = await apiFetch('/api/billing/info');
      state.billing = billing;
    } catch {
      // fallback defaults
    }
  }
  renderUpgradePaymentBox();
  document.getElementById('upg-phone').value = ws.phone || '';
  const pendingEl = document.getElementById('upg-pending-msg');
  if (ws.pending_upgrade) {
    pendingEl.style.display = 'block';
    pendingEl.textContent = `Đã ghi nhận yêu cầu nâng cấp (${formatDateTime(ws.pending_upgrade.created_at)}). Bộ phận hỗ trợ sẽ kích hoạt qua Zalo sớm nhất.`;
  } else {
    pendingEl.style.display = 'none';
  }
  openModal('modal-upgrade');
}

document.querySelectorAll('[data-upg-term]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.upgradeTerm = btn.dataset.upgTerm;
    renderUpgradePaymentBox();
  });
});

// Auth listeners
async function handleDemoLogin(btn) {
  const labelEl = btn?.querySelector('.u002-label') || btn;
  const prevText = labelEl ? labelEl.textContent : '';
  if (btn) {
    btn.disabled = true;
    if (labelEl) labelEl.textContent = 'Đang mở Xưởng Demo...';
  }
  try {
    await apiFetch('/api/auth/demo', { method: 'POST' });
    await bootstrap();
    showToast('Đã vào Xưởng Demo!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      if (labelEl) labelEl.textContent = prevText;
    }
  }
}

document.getElementById('btn-demo-login')?.addEventListener('click', (e) => handleDemoLogin(e.currentTarget));
document.getElementById('btn-login-demo-quick')?.addEventListener('click', (e) => handleDemoLogin(e.currentTarget));

els.resetDemoBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/demo/reset', { method: 'POST' });
    showToast('Đã khôi phục dữ liệu Xưởng Demo ban đầu!', 'success');
    await enterStudio();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-login');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang đăng nhập...';
  }
  try {
    const identifier = document.getElementById('login-email').value.trim();
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier,
        email: identifier,
        password: document.getElementById('login-password').value,
      }),
    });
    await bootstrap();
    showToast('Đăng nhập thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Đăng nhập vào Xưởng';
    }
  }
});

document.getElementById('form-register').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-register');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang tạo xưởng...';
  }
  try {
    await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('reg-name').value,
        phone: document.getElementById('reg-phone').value,
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-password').value,
      }),
    });
    await bootstrap();
    showToast('Tạo tài khoản xưởng thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Tạo không gian Xưởng riêng';
    }
  }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  state.workspace = null;
  state.projects = [];
  state.selectedProjectId = null;
  state.selectedDetail = null;
  await bootstrap();
});

// Studio filter & search listeners
els.searchInput.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderProjectList();
});

els.filterTabs.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setFilter(btn.dataset.filter));
});

document.querySelectorAll('.stat-card[data-filter]').forEach((card) => {
  card.addEventListener('click', () => setFilter(card.dataset.filter));
});

els.planBadge.addEventListener('click', () => {
  if (!state.workspace?.is_demo) openUpgradeModal();
});

document.getElementById('btn-renew-pro-banner')?.addEventListener('click', () => {
  if (!state.workspace?.is_demo) openUpgradeModal();
});

document.getElementById('btn-new-project').addEventListener('click', () => {
  const ws = state.workspace;
  if (ws && !ws.is_demo && ws.plan !== 'pro' && ws.plan_limit && ws.project_count >= ws.plan_limit) {
    showToast(`Gói Dùng Thử đã đạt ${ws.project_count}/${ws.plan_limit} đơn. Mời nâng cấp Gói Pro.`, 'error');
    openUpgradeModal();
    return;
  }
  openProjectFormModal(null);
});

document.getElementById('btn-settings').addEventListener('click', async () => {
  const bankSelect = document.getElementById('ws-input-bank-bin');
  bankSelect.innerHTML =
    '<option value="">-- Chưa thiết lập ngân hàng --</option>' +
    VIETQR_BANKS.map((b) => `<option value="${escapeHtml(b.bin)}">${escapeHtml(b.name)}</option>`).join('');

  const ownerAccess = isOwner();
  document.getElementById('owner-settings-wrap').style.display = ownerAccess ? 'block' : 'none';
  document.getElementById('staff-notice-box').style.display = ownerAccess ? 'none' : 'block';
  if (!ownerAccess) {
    document.getElementById('staff-notice-role').textContent = getMemberRoleLabel(state.workspace?.current_member?.role);
  }

  if (state.workspace) {
    document.getElementById('ws-input-name').value = state.workspace.name;
    document.getElementById('ws-input-phone').value = state.workspace.phone || '';
    document.getElementById('ws-input-tagline').value = state.workspace.tagline || '';
    bankSelect.value = state.workspace.bank_bin || '';
    document.getElementById('ws-input-bank-account').value = state.workspace.bank_account || '';
    document.getElementById('ws-input-bank-owner').value = state.workspace.bank_owner || '';
    const tgChatInput = document.getElementById('ws-input-tg-chat');
    if (tgChatInput) tgChatInput.value = state.workspace.telegram_chat_id || '';
    document.getElementById('account-security-box').style.display = state.workspace.is_demo ? 'none' : 'block';
    document.getElementById('form-delete-account').style.display = ownerAccess ? 'block' : 'none';
  }
  openModal('modal-settings');
  if (ownerAccess) await loadMembersList();
});

document.getElementById('form-add-member').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/members', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('mem-name').value,
        email: document.getElementById('mem-email').value,
        password: document.getElementById('mem-pass').value,
        role: document.getElementById('mem-role')?.value || 'staff',
      }),
    });
    document.getElementById('form-add-member').reset();
    showToast('Đã tạo tài khoản nhân viên!', 'success');
    await loadMembersList();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btn-hide-demo-guide')?.addEventListener('click', () => {
  localStorage.setItem('chotmau_hide_demo_guide', '1');
  const guideEl = document.getElementById('demo-guide-banner');
  if (guideEl) guideEl.style.display = 'none';
});

document.getElementById('pf-deposit')?.addEventListener('input', syncBankDepositWarning);
document.getElementById('pf-file')?.addEventListener('change', (e) => {
  const input = e.currentTarget;
  renderFileSelectionLabels(input, document.getElementById('pf-pages-preview'));
  const titleEl = document.getElementById('pf-title');
  if (!state.editingProjectId && titleEl && !titleEl.value.trim() && input.files?.length) {
    const guessed = input.files[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    if (guessed) titleEl.value = guessed.slice(0, 80);
  }
});
document.getElementById('nv-file')?.addEventListener('change', () => {
  renderFileSelectionLabels(document.getElementById('nv-file'), document.getElementById('nv-pages-preview'));
});

document.getElementById('btn-ready-copy-zalo')?.addEventListener('click', () => {
  if (!state.lastReadyProject) return;
  copyText(buildZaloShareText(state.lastReadyProject, 1), 'Đã copy tin nhắn + link gửi Zalo cho khách!');
});

document.getElementById('form-project').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-pf');
  btn.disabled = true;
  const editing = Boolean(state.editingProjectId);
  btn.textContent = editing ? 'Đang lưu...' : 'Đang xử lý file...';

  try {
    const payload = {
      title: document.getElementById('pf-title').value,
      clientName: document.getElementById('pf-client').value,
      clientPhone: document.getElementById('pf-phone').value,
      category: document.getElementById('pf-category').value,
      dueDate: document.getElementById('pf-due').value,
      specSize: document.getElementById('pf-size').value,
      specQuantity: document.getElementById('pf-qty').value,
      specMaterial: document.getElementById('pf-material').value,
      specFinishing: document.getElementById('pf-finishing').value,
      installAddress: document.getElementById('pf-install-addr').value,
      internalNote: document.getElementById('pf-internal-note').value,
      hidePrice: document.getElementById('pf-hide-price').checked,
      watermarkEnabled: document.getElementById('pf-watermark').checked,
    };

    if (!editing || isOwner()) {
      payload.totalAmount = Number(document.getElementById('pf-total').value || 0);
      payload.depositAmount = Number(document.getElementById('pf-deposit').value || 0);
      payload.accessPin = document.getElementById('pf-pin').value.trim();
      payload.clearPin = document.getElementById('pf-clear-pin').checked;
    }

    let targetId = state.editingProjectId;
    let createdProject = null;
    if (editing) {
      await apiFetch(`/api/projects/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Đã cập nhật thông tin đơn hàng!', 'success');
    } else {
      const files = document.getElementById('pf-file').files;
      const customLabels = getCustomPageLabels(document.getElementById('pf-pages-preview'));
      const uploaded = await uploadDesignFiles(files, (msg) => {
        btn.textContent = msg;
      });
      if (customLabels.length === uploaded.length) {
        uploaded.forEach((pg, i) => {
          if (customLabels[i]) pg.label = customLabels[i];
        });
      }
      payload.pages = uploaded;
      payload.note = document.getElementById('pf-note').value;
      const { project } = await apiFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      targetId = project.id;
      createdProject = project;
      showToast('Đã tạo phiếu duyệt mẫu thành công!', 'success');
    }

    closeModal('modal-project-form');
    await refreshWorkspaceAndList();
    await selectProject(targetId, editing);

    if (createdProject) {
      state.lastReadyProject = createdProject;
      const url = getShareUrl(createdProject);
      document.getElementById('ready-project-title').textContent = createdProject.title;
      document.getElementById('ready-share-url').textContent = url;
      document.getElementById('ready-open-link').href = url;
      openModal('modal-share-ready');
    }
  } catch (err) {
    showToast(err.message, 'error');
    if (err.code === 'PLAN_LIMIT_REACHED') {
      closeModal('modal-project-form');
      openUpgradeModal();
    }
  } finally {
    btn.disabled = false;
    btn.textContent = editing ? 'Lưu thay đổi' : 'Tạo & Lấy Link Gửi Khách';
  }
});

document.getElementById('form-new-version').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedProjectId) return;
  const btn = document.getElementById('btn-submit-nv');
  btn.disabled = true;
  btn.textContent = 'Đang xử lý file...';
  try {
    const files = document.getElementById('nv-file').files;
    const customLabels = getCustomPageLabels(document.getElementById('nv-pages-preview'));
    const pages = await uploadDesignFiles(files, (msg) => {
      btn.textContent = msg;
    });
    if (customLabels.length === pages.length) {
      pages.forEach((pg, i) => {
        if (customLabels[i]) pg.label = customLabels[i];
      });
    }
    await apiFetch(`/api/projects/${encodeURIComponent(state.selectedProjectId)}/versions`, {
      method: 'POST',
      body: JSON.stringify({
        pages,
        note: document.getElementById('nv-note').value,
      }),
    });
    document.getElementById('nv-pages-preview').innerHTML = '';
    closeModal('modal-new-version');
    showToast('Đã tải bản sửa mới và khóa bản cũ!', 'success');
    await refreshWorkspaceAndList();
    await selectProject(state.selectedProjectId);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Tải lên phiên bản mới';
  }
});

document.getElementById('form-cancel-project').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.selectedProjectId) return;
  try {
    await apiFetch(`/api/projects/${encodeURIComponent(state.selectedProjectId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: document.getElementById('cancel-reason').value }),
    });
    closeModal('modal-cancel-project');
    showToast('Đã hủy đơn hàng', 'success');
    await refreshWorkspaceAndList();
    await selectProject(state.selectedProjectId, true);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('form-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const { workspace } = await apiFetch('/api/workspace', {
      method: 'PUT',
      body: JSON.stringify({
        name: document.getElementById('ws-input-name').value,
        phone: document.getElementById('ws-input-phone').value,
        tagline: document.getElementById('ws-input-tagline').value,
        bank_bin: document.getElementById('ws-input-bank-bin').value,
        bank_account: document.getElementById('ws-input-bank-account').value,
        bank_owner: document.getElementById('ws-input-bank-owner').value,
        telegram_chat_id: document.getElementById('ws-input-tg-chat')?.value || '',
      }),
    });
    state.workspace = workspace;
    renderWorkspace();
    closeModal('modal-settings');
    showToast('Đã cập nhật thông tin xưởng', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('form-change-password').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('cp-current').value,
        newPassword: document.getElementById('cp-next').value,
      }),
    });
    document.getElementById('form-change-password').reset();
    showToast('Đã đổi mật khẩu cá nhân (không ảnh hưởng máy thợ khác)!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('form-delete-account').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiFetch('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: document.getElementById('del-acc-pass').value }),
    });
    closeModal('modal-settings');
    state.workspace = null;
    state.projects = [];
    state.selectedProjectId = null;
    state.selectedDetail = null;
    showToast('Đã xóa toàn bộ tài khoản & dữ liệu xưởng', 'success');
    await bootstrap();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('form-upgrade').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const rawNote = document.getElementById('upg-note').value.trim();
    const termTag = `[Gói ${state.upgradeTerm}]`;
    const res = await apiFetch('/api/billing/request-upgrade', {
      method: 'POST',
      body: JSON.stringify({
        contactPhone: document.getElementById('upg-phone').value,
        term: state.upgradeTerm,
        note: rawNote ? `${termTag} ${rawNote}` : termTag,
      }),
    });
    state.workspace = res.workspace;
    showToast('Đã gửi yêu cầu kích hoạt Pro!', 'success');
    await openUpgradeModal();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btn-confirm-delete').addEventListener('click', async () => {
  if (!state.selectedProjectId) return;
  try {
    await apiFetch(`/api/projects/${encodeURIComponent(state.selectedProjectId)}`, {
      method: 'DELETE',
    });
    closeModal('modal-confirm-delete');
    state.selectedProjectId = null;
    state.selectedDetail = null;
    showToast('Đã xóa đơn', 'success');
    await refreshWorkspaceAndList();
    if (state.projects.length > 0) {
      await selectProject(state.projects[0].id);
    } else {
      renderDetail();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
});

bootstrap().catch((err) => showToast(err.message, 'error'));

setInterval(async () => {
  if (!state.workspace || document.hidden) return;
  if (document.querySelector('.modal-backdrop.open')) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
  try {
    const prevKey = state.projects.map((p) => `${p.id}:${p.updated_at}:${p.status}:${p.deposit_status}`).join('|');
    const { projects } = await apiFetch('/api/projects');
    const nextKey = projects.map((p) => `${p.id}:${p.updated_at}:${p.status}:${p.deposit_status}`).join('|');
    if (prevKey !== nextKey) {
      state.projects = projects;
      renderStats();
      renderProjectList();
      if (state.selectedProjectId && projects.some((p) => p.id === state.selectedProjectId)) {
        await selectProject(state.selectedProjectId, true);
      }
      showToast('Có cập nhật mới từ khách hàng hoặc xưởng!', 'default');
    }
  } catch {
    // ignore background polling transient errors
  }
}, 30000);
