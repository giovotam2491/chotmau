import { Artwork } from '../ui/review-artwork.jsx';
import { renderEmpty, renderSpecTable, renderPrintNotes, icon } from '../ui/proof.jsx';
import { paint } from './paint.jsx';
import {
  VIETQR_BANKS,
  apiFetch,
  bankNameByBin,
  bindMoneyPreview,
  buildVietQrUrl,
  closeModal,
  copyText,
  depositStatusMeta,
  formatDateTime,
  formatVnd,
  initModalCloseButtons,
  initPasswordToggles,
  openModal,
  showToast,
  statusMeta,
  uploadDesignFiles,
} from '/js/common.js?v=15';
import {
  exit3DFor2DPins,
  initHeroPrepressCanvas,
  initLandingStage,
  notifyProofState,
  syncLandingStage,
} from '/js/landing-stage.js?v=15';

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

let els;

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

export function setFilter(nextFilter) {
  state.filter = nextFilter || 'all';
  publishSummary();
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
    1: {
      html: (
        <>
          <strong>#1 Chị Lan (Khách):</strong> Sửa số hotline thành 0988 999 888 và đẩy cỡ chữ lớn hơn giúp
          chị.
        </>
      ),
      badgeCls: 'badge badge-changes',
      badgeText: 'Khách yêu cầu sửa',
    },
    2: {
      html: (
        <>
          <strong>#2 Hùng (Thiết kế):</strong> Đã nâng chữ nổi Mica 3D chân fomex 5cm, sáng đèn hắt nền Alu
          xanh đậm.
        </>
      ),
      badgeCls: 'badge badge-approved',
      badgeText: 'Đã phản hồi',
    },
  };

  const updatePopover = (html, badgeCls, badgeText) => {
    paint(popover, html);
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
        <>
          <strong>Đã ký chốt Bản 2:</strong> Khóa cứng bản vẽ trước khi cắt CNC — tự bật VietQR cọc 1.500.000đ
          về thẳng STK xưởng.
        </>,
        'badge badge-approved',
        'Đã khóa in + VietQR',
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
          <>
            <strong>#3 Ghim thử của bạn:</strong> Khách ngoài mở link Zalo cũng chạm trực tiếp lên ảnh như vậy
            để chỉ đúng chỗ cần sửa.
          </>,
          'badge badge-pending',
          'Đã đặt ghim thử',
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
      <>
        <strong>#3 Ghim thử của bạn:</strong> Khách ngoài mở link Zalo cũng chạm trực tiếp lên ảnh như vậy để
        chỉ đúng chỗ cần sửa.
      </>,
      'badge badge-pending',
      'Đã đặt ghim thử',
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
        { threshold: 0.01, rootMargin: '0px 0px 48px 0px' },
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
        { threshold: 0.05, rootMargin: '0px 0px 48px 0px' },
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

let renderOrders;
async function enterStudio() {
  if (!renderOrders) {
    const { mountOrders } = await import('/dist/studio-orders.js');
    renderOrders ??= mountOrders(document.getElementById('studio-orders-root'));
  }
  const prjRes = await apiFetch('/api/projects');
  state.projects = prjRes.projects;
  publishSummary();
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

const listeners = new Set();
let summary = {
  name: 'Đang tải...',
  member: 'Phiếu duyệt mẫu & lệnh sản xuất',
  plan: 'Gói Free',
  badge: 'badge-pending',
  demo: false,
  guide: false,
  expiry: '',
  total: 0,
  pending: 0,
  changes: 0,
  approved: 0,
  filter: 'all',
};
export const getSummary = () => summary;
export function subscribeSummary(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publishSummary() {
  const ws = state.workspace;
  if (!ws) return;
  const member = ws.current_member;
  const projects = state.projects;
  const count = (status) => projects.filter((p) => p.status === status).length;
  const pro = ws.plan === 'pro';
  let plan = ws.plan_expired
    ? `Pro hết hạn (${ws.project_count}/${ws.plan_limit} đơn)`
    : `Gói Free: ${ws.project_count}/${ws.plan_limit} đơn`;
  if (pro) plan = ws.days_remaining ? `Gói Pro • Còn ${ws.days_remaining} ngày` : 'Gói Pro (Không giới hạn)';
  if (ws.is_demo) plan = 'Xưởng Demo (Mở)';
  let expiry = '';
  if (!ws.is_demo && pro && typeof ws.days_remaining === 'number' && ws.days_remaining <= 7) {
    expiry =
      ws.days_remaining <= 1
        ? 'Gói Pro của xưởng sắp hết hạn trong hôm nay. Gia hạn ngay để không bị gián đoạn tạo đơn mới.'
        : `Gói Pro của xưởng còn ${ws.days_remaining} ngày sử dụng. Gia hạn sớm để tiếp tục không giới hạn đơn.`;
  }
  summary = {
    name: ws.name,
    member: formatMemberLabel(member?.name || ws.name, member?.role) + (ws.phone ? ' • ' + ws.phone : ''),
    plan,
    badge: ws.is_demo || pro ? 'badge-approved' : ws.plan_expired ? 'badge-changes' : 'badge-pending',
    demo: Boolean(ws.is_demo),
    guide: Boolean(ws.is_demo) && localStorage.getItem('chotmau_hide_demo_guide') !== '1',
    expiry,
    total: projects.length - count('cancelled'),
    pending: count('pending_review'),
    changes: count('changes_requested'),
    approved: count('approved') + count('completed'),
    filter: state.filter,
  };
  listeners.forEach((listener) => listener());
}

function renderProjectList() {
  renderOrders?.({
    projects: state.projects,
    selected: state.selectedProjectId,
    filter: state.filter,
    search: state.search,
    finance: canViewFinance(),
    statusMeta,
    depositStatusMeta,
    formatVnd,
    onFilter: setFilter,
    onSearch(value) {
      state.search = value;
      renderProjectList();
    },
    async onSelect(id) {
      try {
        await selectProject(id);
        if (window.innerWidth <= 960 && state.selectedProjectId === id) {
          els.projectDetail.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
  });
}

async function selectProject(projectId, keepVersion = false) {
  state.selectedProjectId = projectId;
  state.highlightedPinId = null;
  state.draftPin = null;
  if (!keepVersion) state.detailTab = 'notes';
  renderProjectList();

  const { project } = await apiFetch(`/api/projects/${encodeURIComponent(projectId)}`);
  if (state.selectedProjectId !== projectId) return;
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

function renderSummaryStrip(project) {
  const showMoney = canViewFinance();
  const items = [
    { label: 'Kích thước', val: project.spec_size || 'Chưa ghi' },
    { label: 'Chất liệu', val: project.spec_material || 'Chưa ghi' },
    { label: 'Số lượng', val: project.spec_quantity || '1' },
    showMoney
      ? {
          label: 'Tổng / Cọc',
          val: `${formatVnd(project.total_amount)} / ${formatVnd(project.deposit_amount)}`,
        }
      : { label: 'Chế độ xem', val: 'Thợ kỹ thuật (ẩn giá)' },
  ];
  if (project.due_date) {
    items.push({ label: 'Hẹn giao', val: project.due_date });
  }
  return (
    <div className="summary-strip no-print">
      {items.map((i) => (
        <div key={i.label} className="summary-strip-item">
          <span>{i.label}</span>
          <strong>{i.val}</strong>
        </div>
      ))}
    </div>
  );
}

function renderDetail() {
  const project = state.selectedDetail;
  if (!project) {
    paint(
      els.projectDetail,
      renderEmpty(
        'Chọn một đơn duyệt mẫu',
        'Chọn đơn ở danh sách bên trái hoặc bấm "+ Tạo phiếu duyệt mới" ở góc trên để gửi link cho khách.',
      ),
    );
    return;
  }

  const meta = statusMeta(project.status);
  const financeVisible = canViewFinance();
  const depMeta = financeVisible ? depositStatusMeta(project.deposit_amount, project.deposit_status) : null;
  const isClosed =
    project.status === 'approved' || project.status === 'completed' || project.status === 'cancelled';
  const canConfirmDeposit =
    financeVisible &&
    (project.status === 'approved' || project.status === 'completed') &&
    project.deposit_amount > 0 &&
    project.deposit_status !== 'confirmed';
  const canUnconfirmDeposit =
    financeVisible && project.deposit_amount > 0 && project.deposit_status === 'confirmed';
  const canCompleteOrder = financeVisible && project.status === 'approved';
  const shareUrl = getShareUrl(project);
  const activeVersion =
    project.versions.find((v) => v.id === state.activeVersionId) ||
    project.versions[project.versions.length - 1];
  const approvedVersion =
    project.status === 'approved' || project.status === 'completed'
      ? project.versions.find((v) => v.id === project.approved_version_id) ||
        project.versions[project.versions.length - 1]
      : activeVersion;
  const pages = activeVersion?.pages || [];
  const activePage = pages.find((pg) => pg.id === state.activePageId) || pages[0];
  state.activePageId = activePage?.id || null;

  function handleCancelStudioPin() {
    state.draftPin = null;
    renderDetail();
  }

  async function handleStudioPinForm(e) {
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
  }

  function handleCopyZalo() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    const verNum = activeVersion?.version_number || 1;
    copyText(buildZaloShareText(project, verNum), 'Đã copy tin nhắn + link gửi Zalo!');
  }

  function handlePrintOrder() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    window.print();
  }

  function handleEditProject() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    openProjectFormModal(project);
  }

  async function handleDuplicateProject() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    try {
      const { project: cloned } = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/duplicate`,
        {
          method: 'POST',
        },
      );
      showToast('Đã nhân bản đơn tái bản!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(cloned.id);
    } catch (err) {
      showToast(err.message, 'error');
      if (err.code === 'PLAN_LIMIT_REACHED') openUpgradeModal();
    }
  }

  async function handleRotateLink() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/rotate-token`, { method: 'POST' });
      showToast('Đã thu hồi link cũ và tạo link mới!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function handleOpenCancel() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    document.getElementById('cancel-project-name').textContent = project.title;
    document.getElementById('form-cancel-project').reset();
    openModal('modal-cancel-project');
  }

  function handleOpenNewVersion() {
    document.getElementById('form-new-version').reset();
    paint(document.getElementById('nv-pages-preview'), '');
    openModal('modal-new-version');
  }

  async function handleConfirmDeposit() {
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/confirm-deposit`, { method: 'POST' });
      showToast('Đã xác nhận nhận tiền đặt cọc!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleUnconfirmDeposit() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/unconfirm-deposit`, { method: 'POST' });
      showToast('Đã hoàn tác trạng thái nhận cọc', 'default');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleCompleteProject() {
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
  }

  function handleDeleteProject() {
    document.getElementById('detail-more-menu')?.classList.remove('open');
    document.getElementById('del-project-name').textContent = project.title;
    openModal('modal-confirm-delete');
  }

  function handleDetailTab(e) {
    const btn = e.currentTarget;
    state.detailTab = btn.dataset.detailTab;
    renderDetail();
  }

  function handleVerId(e) {
    const btn = e.currentTarget;
    const prevIdx = Math.max(
      0,
      pages.findIndex((pg) => pg.id === state.activePageId),
    );
    state.activeVersionId = btn.dataset.verId;
    const ver = project.versions.find((v) => v.id === state.activeVersionId);
    const nextPages = ver?.pages || [];
    state.activePageId = nextPages[prevIdx]?.id || nextPages[0]?.id || null;
    state.highlightedPinId = null;
    state.draftPin = null;
    renderDetail();
  }

  async function handleReplyForm(e) {
    const form = e.currentTarget;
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
  }

  async function handleToggleAnn(e) {
    const btn = e.currentTarget;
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
  }

  function activateAnn(e) {
    if (e.target.closest('button, input, form')) return;
    const card = e.currentTarget;
    state.showPins = true;
    if (card.dataset.annPage) state.activePageId = card.dataset.annPage;
    state.highlightedPinId = card.dataset.selectAnn;
    renderDetail();
  }

  function handleAnnKey(e) {
    if (e.target !== e.currentTarget || !['Enter', ' '].includes(e.key)) return;
    e.preventDefault();
    activateAnn(e);
  }

  function toggleMenu(e) {
    e.stopPropagation();
    const menu = document.getElementById('detail-more-menu');
    e.currentTarget.setAttribute('aria-expanded', String(menu.classList.toggle('open')));
  }

  const versionPillsHtml = project.versions.map((v) => {
    const isActive = v.id === activeVersion?.id ? ' active' : '';
    const lockIcon = v.is_locked ? icon('lock') : '';
    const pgCount = v.pages?.length > 1 ? ` (${v.pages.length}tr)` : '';
    return (
      <button
        key={v.id}
        type="button"
        className={`version-pill${isActive}`}
        onClick={handleVerId}
        data-ver-id={v.id}
      >
        V{v.version_number}
        {pgCount}
        {lockIcon}
      </button>
    );
  });

  const approvedDone = project.status === 'approved' || project.status === 'completed';
  const completedDone = project.status === 'completed';
  const depDone = project.deposit_status === 'confirmed';
  const changesWarn = project.status === 'changes_requested';
  const cancelled = project.status === 'cancelled';
  const stepperHtml = cancelled ? (
    ''
  ) : (
    <div className="stepper no-print" aria-label="Tiến trình đơn hàng">
      <span className="step-node done">
        <span className="step-node-dot">1</span>Lên mẫu
      </span>
      <span className={`step-line ${changesWarn || approvedDone ? 'done' : ''}`}></span>
      <span className={`step-node ${approvedDone ? 'done' : changesWarn ? 'warn' : 'current'}`}>
        <span className="step-node-dot">2</span>
        {changesWarn ? 'Khách yêu cầu sửa' : 'Khách duyệt mẫu'}
      </span>
      <span className={`step-line ${approvedDone ? 'done' : ''}`}></span>
      <span className={`step-node ${approvedDone ? 'done' : ''}`}>
        <span className="step-node-dot">3</span>Ký chốt bản in
      </span>
      {financeVisible && project.deposit_amount > 0 ? (
        <>
          <span className={`step-line ${depDone ? 'done' : ''}`}></span>
          <span className={`step-node ${depDone ? 'done' : approvedDone ? 'current' : ''}`}>
            <span className="step-node-dot">4</span>
            {depDone
              ? 'Đã nhận cọc SX'
              : project.deposit_status === 'reported_paid'
                ? 'Chờ xác nhận cọc'
                : 'Thu cọc VietQR'}
          </span>
        </>
      ) : (
        ''
      )}
      <span className={`step-line ${completedDone ? 'done' : ''}`}></span>
      <span className={`step-node ${completedDone ? 'done' : approvedDone ? 'current' : ''}`}>
        <span className="step-node-dot">{financeVisible && project.deposit_amount > 0 ? '5' : '4'}</span>
        {completedDone ? 'Đã giao & tất toán' : 'Sản xuất / Giao hàng'}
      </span>
    </div>
  );

  const pageLabelMap = new Map(pages.map((pg) => [pg.id, pg.label]));
  const allAnns = activeVersion?.annotations || [];
  const visibleAnns =
    pages.length > 1 && activePage
      ? allAnns.filter((a) => !a.page_id || a.page_id === activePage.id)
      : allAnns;

  const annsHtml =
    visibleAnns.length === 0
      ? renderEmpty(
          'Chưa có ghim góp ý trên mặt này',
          'Chạm vào vị trí bất kỳ trên ảnh nếu xưởng muốn gắn lưu ý gửi khách.',
        )
      : visibleAnns.map((ann) => {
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
          const toggleBtn = !isClosed ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleToggleAnn}
              data-toggle-ann={ann.id}
              data-next-status={resolved ? 'open' : 'resolved'}
            >
              {resolved ? 'Mở lại' : 'Đã sửa xong'}
            </button>
          ) : (
            ''
          );
          const pgName = pageLabelMap.get(ann.page_id);
          const repliesHtml =
            (ann.replies || []).length > 0 ? (
              <div className="ann-replies">
                {ann.replies.map((r) => (
                  <div key={r.id} className="ann-reply-item">
                    <strong>{r.author_name}:</strong> {r.content}
                  </div>
                ))}
              </div>
            ) : (
              ''
            );
          const replyFormHtml =
            project.status !== 'cancelled' ? (
              <form className="ann-reply-form" onSubmit={handleReplyForm} data-reply-form={ann.id}>
                <input
                  className="input"
                  aria-label={`Trả lời ghim #${ann.pin_number}`}
                  placeholder={`Trả lời khách ngay tại ghim #${ann.pin_number}...`}
                  required
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  Gửi
                </button>
              </form>
            ) : (
              ''
            );
          return (
            <div
              key={ann.id}
              className={cls}
              tabIndex="0"
              role="button"
              aria-label={`Chọn ghim #${ann.pin_number} của ${ann.author_name}`}
              onClick={activateAnn}
              onKeyDown={handleAnnKey}
              data-select-ann={ann.id}
              data-ann-page={ann.page_id || ''}
            >
              <div className="ann-head">
                <div className="actions-row">
                  <span className={pinCls}>{ann.pin_number}</span>
                  <strong className="text-sm">{ann.author_name}</strong>
                </div>
                {toggleBtn}
              </div>
              <div className="text-sm" style={{ marginBottom: '4px' }}>
                {ann.content}
              </div>
              <div className="text-xs text-muted">
                {pgName ? `${pgName} • ` : ''}
                {formatDateTime(ann.created_at)} {resolved ? '• Đã xử lý' : ''}
              </div>
              {repliesHtml}
              {replyFormHtml}
            </div>
          );
        });

  const approvalBanner = project.approval ? (
    <div className="cert-box" style={{ marginTop: '12px' }}>
      <div className="row-between">
        <div>
          <strong className="text-success">LỆNH SẢN XUẤT ĐÃ CHỐT DUYỆT</strong>
          <span className="cert-code" style={{ marginLeft: '8px' }}>
            {project.approval.verification_code}
          </span>
        </div>
        <span className="ink-stamp">ĐÃ DUYỆT IN</span>
      </div>
      <div className="text-sm" style={{ marginTop: '6px' }}>
        Người duyệt: <strong>{project.approval.approver_name}</strong>
        {project.approval.approver_phone ? `(${project.approval.approver_phone})` : ''}• Lúc:{' '}
        {formatDateTime(project.approval.approved_at)}
      </div>
      {project.approval.note ? (
        <div className="text-sm" style={{ marginTop: '4px' }}>
          Ghi chú chốt: "{project.approval.note}"
        </div>
      ) : (
        ''
      )}
      {project.approval.signature_data ? (
        <div style={{ marginTop: '8px' }}>
          <img className="sig-preview" src={project.approval.signature_data} alt="Chữ ký khách hàng" />
        </div>
      ) : (
        ''
      )}
    </div>
  ) : (
    ''
  );

  const draftFormHtml =
    state.draftPin && activeVersion && !activeVersion.is_locked && !isClosed ? (
      <form
        onSubmit={handleStudioPinForm}
        id="studio-pin-form"
        className="callout callout-info"
        style={{ marginBottom: '12px' }}
      >
        <label
          htmlFor="studio-pin-text"
          className="text-xs text-primary"
          style={{ display: 'block', fontWeight: '700', marginBottom: '6px' }}
        >
          Thêm ghim lưu ý gửi khách tại điểm đã chọn
        </label>
        <textarea
          className="textarea"
          id="studio-pin-text"
          required
          placeholder="Nhập lưu ý gửi khách..."
          style={{ minHeight: '60px', marginBottom: '8px' }}
        ></textarea>
        <div className="actions-end">
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleCancelStudioPin}
            id="btn-cancel-studio-pin"
          >
            Hủy
          </button>
          <button type="submit" className="btn btn-primary btn-sm">
            Gắn ghim
          </button>
        </div>
      </form>
    ) : (
      ''
    );

  const logsHtml = (project.logs || []).slice(0, 12).map((l) => (
    <div key={l.id} className="log-item">
      <strong>{l.actor}:</strong> {l.detail}
      <div className="text-xs text-muted">{formatDateTime(l.created_at)}</div>
    </div>
  ));

  const rightPanelContent =
    state.detailTab === 'specs' ? (
      renderSpecTable(project, { includeInternal: true, hideFinance: !financeVisible })
    ) : state.detailTab === 'logs' ? (
      <div className="log-list">
        {logsHtml.length ? logsHtml : <div className="empty-state">Chưa có nhật ký nào.</div>}
      </div>
    ) : (
      <>
        {draftFormHtml}
        <div className="ann-list">{annsHtml}</div>
      </>
    );

  const artworkProps = {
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
  };

  paint(
    els.projectDetail,
    <>
      <div className="panel-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <div className="actions-row">
            <span className="panel-title">{project.title}</span>
            <span className={`badge ${meta.cls}`}>{meta.label}</span>
            <span className="badge badge-locked">{project.category}</span>
            {project.has_pin ? <span className="badge badge-locked">Khóa PIN 4 số</span> : ''}
            {depMeta ? <span className={`badge ${depMeta.cls}`}>{depMeta.label}</span> : ''}
            {financeVisible && project.hide_price ? (
              <span className="badge badge-locked">Ẩn giá link khách</span>
            ) : (
              ''
            )}
          </div>
          <div className="text-sm text-muted" style={{ marginTop: '3px' }}>
            Xưởng: <strong>{project.workspace?.name || state.workspace?.name || ''}</strong> • Khách:{' '}
            <strong>{project.client_name}</strong>
            {project.client_phone ? `• ${project.client_phone}` : ''}
          </div>
        </div>
        <div className="actions-row no-print">
          {approvedDone ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handlePrintOrder}
              id="btn-print-order"
            >
              {icon('printer')} In Lệnh SX (A4)
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleCopyZalo}
              id="btn-copy-zalo"
            >
              {icon('copy')} Copy link Zalo
            </button>
          )}
          {!isClosed ? (
            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={handleOpenNewVersion}
              id="btn-open-new-version"
            >
              {icon('plus')} Up bản sửa
            </button>
          ) : (
            ''
          )}
          {canConfirmDeposit ? (
            <button
              type="button"
              className="btn btn-accent btn-sm"
              onClick={handleConfirmDeposit}
              id="btn-confirm-deposit"
            >
              {icon('check')} Đã nhận cọc
            </button>
          ) : (
            ''
          )}
          {canCompleteOrder ? (
            <button
              type="button"
              className="btn btn-success btn-sm"
              onClick={handleCompleteProject}
              id="btn-complete-project"
            >
              {icon('check')} Đã giao & Tất toán
            </button>
          ) : (
            ''
          )}
          <a className="btn btn-sm" href={shareUrl} target="_blank" rel="noopener">
            {icon('external')} Xem link khách
          </a>
          <div className="dropdown" id="detail-more-dropdown">
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleMenu}
              id="btn-detail-more"
              aria-expanded="false"
              aria-haspopup="menu"
            >
              Thao tác {icon('chevronDown')}
            </button>
            <div className="dropdown-menu" id="detail-more-menu" role="menu">
              {approvedDone ? (
                <button type="button" className="dropdown-item" onClick={handleCopyZalo} id="btn-copy-zalo">
                  {icon('copy')} Copy link Zalo
                </button>
              ) : (
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={handlePrintOrder}
                  id="btn-print-order"
                >
                  {icon('printer')} In Lệnh SX (A4)
                </button>
              )}
              {!isClosed ? (
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={handleEditProject}
                  id="btn-edit-project"
                >
                  {icon('edit')} Sửa thông tin đơn
                </button>
              ) : (
                ''
              )}
              <button
                type="button"
                className="dropdown-item"
                onClick={handleDuplicateProject}
                id="btn-duplicate-project"
              >
                {icon('plus')} Tái bản thành đơn mới
              </button>
              <button type="button" className="dropdown-item" onClick={handleRotateLink} id="btn-rotate-link">
                {icon('lock')} Đổi link bảo mật mới
              </button>
              {canUnconfirmDeposit ? (
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={handleUnconfirmDeposit}
                  id="btn-unconfirm-deposit"
                >
                  Hoàn tác xác nhận cọc
                </button>
              ) : (
                ''
              )}
              {!isClosed && isOwner() ? (
                <button
                  type="button"
                  className="dropdown-item danger"
                  onClick={handleOpenCancel}
                  id="btn-open-cancel"
                >
                  Hủy đơn (giữ lịch sử)
                </button>
              ) : (
                ''
              )}
              {isOwner() ? (
                <button
                  type="button"
                  className="dropdown-item danger"
                  onClick={handleDeleteProject}
                  id="btn-delete-project"
                >
                  Xóa vĩnh viễn đơn
                </button>
              ) : (
                ''
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="version-bar no-print">
        <div className="version-pills">{versionPillsHtml}</div>
        <div className="text-xs text-muted">
          {activeVersion?.is_locked ? 'Bản này đã khóa' : 'Đang mở duyệt'} • Bấm{' '}
          <strong>Copy link Zalo</strong> để gửi cho khách
        </div>
      </div>

      <div className="panel-body">
        {stepperHtml}
        {renderSummaryStrip(project)}
        <div className="detail-split">
          <div className="no-print">
            {activeVersion && !activeVersion.is_locked && !isClosed ? (
              <div className="canvas-hint no-print">
                <span>Chạm vào vị trí bất kỳ trên ảnh nếu xưởng muốn gắn lưu ý gửi khách</span>
              </div>
            ) : (
              <div className="callout callout-warn no-print text-xs" style={{ marginBottom: '10px' }}>
                Phiên bản này đã khóa (chỉ xem).
              </div>
            )}
            <div id="studio-artwork-stage">{<Artwork {...artworkProps} />}</div>
            {activeVersion?.note ? (
              <div className="text-sm text-muted" style={{ marginTop: '10px' }}>
                <strong>Ghi chú bản V{activeVersion.version_number}:</strong> {activeVersion.note}
              </div>
            ) : (
              ''
            )}
            {approvalBanner}
          </div>
          <div className="no-print">
            <div
              className="tabs"
              role="tablist"
              aria-label="Thông tin chi tiết đơn"
              style={{ marginBottom: '12px' }}
            >
              <button
                type="button"
                className={`tab-btn ${state.detailTab === 'notes' ? 'active' : ''}`}
                onClick={handleDetailTab}
                data-detail-tab="notes"
              >
                Góp ý ({allAnns.length})
              </button>
              <button
                type="button"
                className={`tab-btn ${state.detailTab === 'specs' ? 'active' : ''}`}
                onClick={handleDetailTab}
                data-detail-tab="specs"
              >
                Quy cách
              </button>
              <button
                type="button"
                className={`tab-btn ${state.detailTab === 'logs' ? 'active' : ''}`}
                onClick={handleDetailTab}
                data-detail-tab="logs"
              >
                Nhật ký
              </button>
            </div>
            {rightPanelContent}
          </div>
        </div>
        {renderPrintNotes(project, approvedVersion, {
          includeInternal: true,
          hideFinance: !financeVisible,
          workspaceName: project.workspace?.name || state.workspace?.name || '',
          workspacePhone: project.workspace?.phone || state.workspace?.phone || '',
        })}
      </div>
    </>,
  );
}

function closeDetailMenu() {
  const menu = document.getElementById('detail-more-menu');
  const btn = document.getElementById('btn-detail-more');
  if (menu?.classList.contains('open')) {
    menu.classList.remove('open');
    btn?.setAttribute('aria-expanded', 'false');
  }
}

function renderFileSelectionLabels(inputEl, containerEl) {
  if (!inputEl || !containerEl) return;
  const files = Array.from(inputEl.files || []);
  if (files.length <= 1) {
    paint(containerEl, '');
    return;
  }
  paint(
    containerEl,
    files.map((f, idx) => {
      const def = f.name.replace(/\.[^.]+$/, '').slice(0, 40) || `Mặt ${idx + 1}`;
      return (
        <div key={idx + f.name} className="page-label-row">
          <span className="text-xs text-muted" style={{ fontWeight: '700' }}>
            #{idx + 1}
          </span>
          <input
            className="input"
            data-custom-page-label={idx}
            defaultValue={def}
            aria-label={`Tên mặt hoặc trang ${idx + 1}`}
            placeholder={`Tên mặt / trang ${idx + 1}`}
          />
        </div>
      );
    }),
  );
}

function getCustomPageLabels(containerEl) {
  return Array.from(containerEl?.querySelectorAll('[data-custom-page-label]') || []).map((el) =>
    el.value.trim(),
  );
}

export function syncBankDepositWarning() {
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
  paint(document.getElementById('pf-pages-preview'), '');

  document.getElementById('pf-modal-title').textContent = existing
    ? 'Sửa Thông Tin & Quy Cách Đơn'
    : 'Tạo Phiếu Duyệt Mẫu Mới';
  document.getElementById('btn-submit-pf').textContent = existing
    ? 'Lưu thay đổi'
    : 'Tạo & Lấy Link Gửi Khách';

  document.getElementById('pf-v1-wrap').style.display = existing ? 'none' : 'block';
  document.getElementById('pf-file').required = !existing;
  document.getElementById('pf-clear-pin-wrap').style.display =
    existing?.has_pin && isOwner() ? 'block' : 'none';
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
  const [wsRes, prjRes] = await Promise.all([apiFetch('/api/workspace'), apiFetch('/api/projects')]);
  state.workspace = wsRes.workspace;
  state.projects = prjRes.projects;
  publishSummary();
  renderProjectList();
}

async function loadMembersList() {
  if (!isOwner()) return;
  const listEl = document.getElementById('members-list');
  try {
    async function toggleMember(event) {
      const btn = event.currentTarget;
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
    }
    async function deleteMember(event) {
      const btn = event.currentTarget;
      try {
        await apiFetch(`/api/members/${encodeURIComponent(btn.dataset.deleteMember)}`, {
          method: 'DELETE',
        });
        showToast('Đã xóa tài khoản nhân viên', 'success');
        await loadMembersList();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
    const { members } = await apiFetch('/api/members');
    paint(
      listEl,
      members.map((m) => {
        const isSelf = m.id === state.workspace?.current_member?.id;
        const roleTag = getMemberRoleLabel(m.role);
        const displayName = stripMemberRoleSuffix(m.name, m.role);
        const statusBtn =
          isSelf || m.role === 'owner' ? (
            <span className="badge badge-approved">Đang đăng nhập</span>
          ) : (
            <div className="actions-row">
              <button
                type="button"
                className="btn btn-sm"
                onClick={toggleMember}
                data-toggle-member={m.id}
                data-next-active={m.is_active ? '0' : '1'}
              >
                {m.is_active ? 'Khóa tài khoản' : 'Mở khóa'}
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={deleteMember}
                data-delete-member={m.id}
              >
                Xóa
              </button>
            </div>
          );
        return (
          <div key={m.id} className="copy-row" style={{ marginBottom: '0' }}>
            <div>
              <strong className="text-sm">{displayName}</strong>
              <span className="badge badge-locked" style={{ marginLeft: '5px' }}>
                {roleTag}
              </span>
              <div className="text-xs text-muted">
                {m.email}
                {m.is_active ? '' : ' • Đã khóa'}
              </div>
            </div>
            {statusBtn}
          </div>
        );
      }),
    );
  } catch (err) {
    paint(listEl, <div className="text-xs text-danger">{err.message}</div>);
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
      upgQr.onerror = () => {
        upgQr.style.display = 'none';
      };
      paint(
        bankText,
        <>
          <div>
            <strong>
              Gói {chosen.label} — {formatVnd(chosen.amount)}
            </strong>
          </div>
          <div>
            Ngân hàng: <strong>{bankNameByBin(cfg.billing_bank_bin)}</strong>
          </div>
          <div>
            STK: <strong>{cfg.billing_bank_account}</strong>
            {cfg.billing_bank_owner ? ` • ${cfg.billing_bank_owner}` : ''}
          </div>
          <div>
            Nội dung CK:{' '}
            <code id="upgrade-code" className="mono">
              {transferCode}
            </code>
          </div>
        </>,
      );
    } else {
      upgQr.style.display = 'none';
      const hotline = cfg.support_phone || '0909 123 456';
      paint(
        bankText,
        <>
          <div>
            <strong>
              Gói {chosen.label} — {formatVnd(chosen.amount)}
            </strong>
          </div>
          <div style={{ marginTop: '4px' }}>
            Bấm <strong>Gửi yêu cầu kích hoạt Pro</strong> hoặc nhắn Zalo{' '}
            <a
              href={`tel:${hotline.replace(/\s+/g, '')}`}
              className="text-primary"
              style={{ fontWeight: '700' }}
            >
              {hotline}
            </a>{' '}
            để nhận STK & kích hoạt ngay trong 15 phút.
          </div>
          <div style={{ marginTop: '4px' }}>
            Mã xưởng:{' '}
            <code id="upgrade-code" className="mono">
              {transferCode}
            </code>
          </div>
        </>,
      );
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

export function selectUpgradeTerm(term) {
  state.upgradeTerm = term;
  renderUpgradePaymentBox();
}

export async function enterDemo() {
  try {
    await apiFetch('/api/auth/demo', { method: 'POST' });
    await bootstrap();
    showToast('Đã vào Xưởng Demo!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function resetDemo() {
  try {
    await apiFetch('/api/auth/demo/reset', { method: 'POST' });
    showToast('Đã khôi phục dữ liệu Xưởng Demo ban đầu!', 'success');
    await enterStudio();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function login(details) {
  const identifier = String(details.get('identifier') || '').trim();
  try {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, email: identifier, password: details.get('password') }),
    });
    await bootstrap();
    showToast('Đăng nhập thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function register(details) {
  try {
    await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(details)),
    });
    await bootstrap();
    showToast('Tạo tài khoản xưởng thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function logout() {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  state.workspace = null;
  state.projects = [];
  state.selectedProjectId = null;
  state.selectedDetail = null;
  await bootstrap();
}

export function showPlan() {
  if (!state.workspace?.is_demo) openUpgradeModal();
}

export function newProject() {
  const ws = state.workspace;
  if (ws && !ws.is_demo && ws.plan !== 'pro' && ws.plan_limit && ws.project_count >= ws.plan_limit) {
    showToast(`Gói Dùng Thử đã đạt ${ws.project_count}/${ws.plan_limit} đơn. Mời nâng cấp Gói Pro.`, 'error');
    openUpgradeModal();
    return;
  }
  openProjectFormModal(null);
}

export async function showSettings() {
  const bankSelect = document.getElementById('ws-input-bank-bin');
  paint(
    bankSelect,
    <>
      <option value="">-- Chưa thiết lập ngân hàng --</option>
      {VIETQR_BANKS.map((b) => (
        <option key={b.bin} value={b.bin}>
          {b.name}
        </option>
      ))}
    </>,
  );

  const ownerAccess = isOwner();
  document.getElementById('owner-settings-wrap').style.display = ownerAccess ? 'block' : 'none';
  document.getElementById('staff-notice-box').style.display = ownerAccess ? 'none' : 'block';
  if (!ownerAccess) {
    document.getElementById('staff-notice-role').textContent = getMemberRoleLabel(
      state.workspace?.current_member?.role,
    );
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
    document.getElementById('account-security-box').style.display = state.workspace.is_demo
      ? 'none'
      : 'block';
    document.getElementById('form-delete-account').style.display = ownerAccess ? 'block' : 'none';
  }
  openModal('modal-settings');
  if (ownerAccess) await loadMembersList();
}

export async function addMember(e) {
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
}

export function hideDemoGuide() {
  localStorage.setItem('chotmau_hide_demo_guide', '1');
  publishSummary();
}

export function chooseProjectFiles(e) {
  const input = e.currentTarget;
  renderFileSelectionLabels(input, document.getElementById('pf-pages-preview'));
  const titleEl = document.getElementById('pf-title');
  if (!state.editingProjectId && titleEl && !titleEl.value.trim() && input.files?.length) {
    const guessed = input.files[0].name
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (guessed) titleEl.value = guessed.slice(0, 80);
  }
}
export function chooseVersionFiles() {
  renderFileSelectionLabels(document.getElementById('nv-file'), document.getElementById('nv-pages-preview'));
}

export function copyReadyLink() {
  if (!state.lastReadyProject) return;
  copyText(buildZaloShareText(state.lastReadyProject, 1), 'Đã copy tin nhắn + link gửi Zalo cho khách!');
}

export async function saveProject(e) {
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
}

export async function saveVersion(e) {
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
    paint(document.getElementById('nv-pages-preview'), '');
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
}

export async function cancelProject(e) {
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
}

export async function saveSettings(e) {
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
    publishSummary();
    closeModal('modal-settings');
    showToast('Đã cập nhật thông tin xưởng', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

export async function changePassword(e) {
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
}

export async function deleteAccount(e) {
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
}

export async function requestUpgrade(e) {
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
}

export async function deleteProject() {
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
}

async function refreshIfChanged() {
  if (!state.workspace || document.hidden) return;
  if (document.querySelector('.modal-backdrop.open')) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName))
    return;
  try {
    const prevKey = state.projects
      .map((p) => `${p.id}:${p.updated_at}:${p.status}:${p.deposit_status}`)
      .join('|');
    const { projects } = await apiFetch('/api/projects');
    const nextKey = projects.map((p) => `${p.id}:${p.updated_at}:${p.status}:${p.deposit_status}`).join('|');
    if (prevKey !== nextKey) {
      state.projects = projects;
      publishSummary();
      renderProjectList();
      if (state.selectedProjectId && projects.some((p) => p.id === state.selectedProjectId)) {
        await selectProject(state.selectedProjectId, true);
      }
      showToast('Có cập nhật mới từ khách hàng hoặc xưởng!', 'default');
    }
  } catch {
    // ignore background polling transient errors
  }
}

export function initializeStudio() {
  els = {
    authView: document.getElementById('auth-view'),
    studioView: document.getElementById('studio-view'),
    projectDetail: document.getElementById('project-detail'),
  };

  initModalCloseButtons();
  initPasswordToggles();
  bindMoneyPreview('pf-total', 'pf-total-preview');
  bindMoneyPreview('pf-deposit', 'pf-deposit-preview');
  initLandingInteractions();
  document.addEventListener('click', closeDetailMenu);
  bootstrap().catch((err) => showToast(err.message, 'error'));
  setInterval(refreshIfChanged, 30000);
}
