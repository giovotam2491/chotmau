import { proofWatermark } from '../ui/review-model';
import { ReviewPreview } from '../ui/review-preview.tsx';
import type { DraftPin, ReviewProject } from '../ui/review-model';
import type { BillingConfig, Member, PayosOrder, StudioWorkspace } from './models';
import { lazy, Suspense, useSyncExternalStore, useRef, useEffect, useLayoutEffect, useState } from 'react';
import { openModal, closeModal } from './dialogs';
import { SegmentedTabs } from '../ui/interactions';
import { Artwork } from '../ui/review-artwork';
import { renderEmpty, renderSpecTable, renderPrintNotes, resolveComparisonPair, VersionCompareBox, icon } from '../ui/proof';
import {
  apiFetch,
  bankNameByBin,
  buildVietQrUrl,
  copyText,
  depositStatusMeta,
  formatDateTime,
  formatVnd,
  showToast,
  statusMeta,
  uploadDesignFiles,
} from '../ui/common.js';
import {
  initLandingStage,
  syncLandingStage,
} from '../ui/landing-stage';

type OrderProps = React.ComponentProps<typeof import('./orders').default>;
type OrderSummary = OrderProps['projects'][number] & { updated_at: string };
interface StudioProject extends ReviewProject {
  logs: {id: string; actor: string; detail: string; created_at: string}[];
}
interface StudioState {
  workspace: StudioWorkspace | null;
  projects: OrderSummary[];
  filter: string;
  search: string;
  selectedProjectId: string | null;
  selectedDetail: StudioProject | null;
  activeVersionId: string | null;
  activePageId: string | null;
  highlightedPinId: string | null;
  draftPin: DraftPin | null;
  detailTab: string;
  zoom: number;
  showPins: boolean;
  compareVersions: boolean;
  editingProjectId: string | null;
  lastReadyProject: StudioProject | null;
  billing: BillingConfig | null;
  upgradeTerm: string;
}

const state: StudioState = {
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
  compareVersions: false,
  editingProjectId: null,
  lastReadyProject: null,
  billing: null,
  upgradeTerm: '1m',
};



function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isOwner() {
  return state.workspace?.current_member?.role === 'owner';
}

function canViewFinance() {
  const role = state.workspace?.current_member?.role;
  return role === 'owner' || role === 'accountant';
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Chủ xưởng',
  accountant: 'Kế toán',
  staff: 'Nhân viên',
};

function getMemberRoleLabel(role?: string) {
  return ROLE_LABELS[role || 'staff'] || 'Nhân viên';
}

function formatMemberLabel(name: string, role?: string) {
  const roleLabel = getMemberRoleLabel(role);
  const cleanName = String(name || '').trim();
  if (!cleanName) return roleLabel;
  const suffix = `(${roleLabel})`;
  return cleanName.endsWith(suffix) ? cleanName : `${cleanName} ${suffix}`;
}

function stripMemberRoleSuffix(name: string, role?: string) {
  const cleanName = String(name || '').trim();
  const suffix = `(${getMemberRoleLabel(role)})`;
  if (!cleanName.endsWith(suffix)) return cleanName;
  return cleanName.slice(0, -suffix.length).trim() || cleanName;
}

export function setFilter(nextFilter: string) {
  state.filter = nextFilter || 'all';
  publishSummary();
  renderProjectList();
}

export function useWorkspaceVisible() {
  return useSyncExternalStore(subscribeSummary, () => Boolean(state.workspace));
}

export function useLandingStage() {
  const studioVisible = useWorkspaceVisible();
  useEffect(() => {
    const stage = initLandingStage({isAuthViewVisible: () => !state.workspace});
    return () => stage.dispose?.();
  }, []);
  useEffect(() => { syncLandingStage(!studioVisible); }, [studioVisible]);
}

async function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const rawOrder = params.get('payos_order');
  if (rawOrder !== null) {
    params.delete('payos_order');
    const nextQuery = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (nextQuery ? `?${nextQuery}` : '') + window.location.hash);
  }
  let { workspace } = await apiFetch<{workspace: StudioWorkspace | null}>('/api/auth/me');
  if (rawOrder && /^\d+$/.test(rawOrder) && workspace && !workspace.is_demo && workspace.current_member?.role === 'owner') {
    const orderCode = Number(rawOrder);
    if (Number.isSafeInteger(orderCode) && orderCode > 0) {
      try {
        const rec = await apiFetch<{ status: string }>('/api/billing/payos/reconcile', {
          method: 'POST',
          body: JSON.stringify({ orderCode }),
        });
        if (rec.status === 'PAID') {
          const refreshed = await apiFetch<{ workspace: StudioWorkspace | null }>('/api/auth/me');
          workspace = refreshed.workspace;
          showToast('Đã thanh toán và kích hoạt Gói Pro thành công!', 'success');
        } else if (['CANCELLED', 'EXPIRED', 'FAILED'].includes(rec.status)) {
          showToast('Giao dịch thanh toán chưa hoàn tất hoặc đã hủy.', 'error');
        }
      } catch (err) {
        showToast(errorMessage(err), 'error');
      }
    }
  }
  state.workspace = workspace;
  listeners.forEach(listener => listener());
  if (workspace) await enterStudio();
}

async function enterStudio() {
  const prjRes = await apiFetch<{projects: OrderSummary[]}>('/api/projects');
  state.projects = prjRes.projects;
  publishSummary();
  renderProjectList();

  if (state.projects.length > 0) {
    const keepId = state.projects.find((p) => p.id === state.selectedProjectId)?.id ?? state.projects[0].id;
    await selectProject(keepId);
  } else {
    state.selectedProjectId = null;
    state.selectedDetail = null;
    renderDetail();
  }
}

const listeners = new Set<() => void>();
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
export function subscribeSummary(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publishSummary() {
  const ws = state.workspace;
  if (!ws) return;
  const member = ws.current_member;
  const projects = state.projects;
  const count = (status: string) => projects.filter((p) => p.status === status).length;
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

let orderSnapshot: OrderProps | null = null;
const Orders = lazy(() => import('./orders'));
export function StudioOrders() {
  const props = useSyncExternalStore(subscribeSummary, () => orderSnapshot);
  const fallback = <div className="empty-state">Đang tải danh sách đơn...</div>;
  return props ? <Suspense fallback={fallback}><Orders {...props} /></Suspense> : fallback;
}
function renderProjectList() {
  orderSnapshot = {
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
          document.getElementById("project-detail")?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } catch (error) {
        showToast(errorMessage(error), 'error');
      }
    },
  };
  listeners.forEach(listener => listener());
}

async function selectProject(projectId: string, keepVersion = false) {
  state.selectedProjectId = projectId;
  state.highlightedPinId = null;
  state.draftPin = null;
  if (!keepVersion) {
    state.detailTab = 'notes';
    state.compareVersions = false;
  }
  renderProjectList();

  const { project } = await apiFetch<{project: StudioProject}>(`/api/projects/${encodeURIComponent(projectId)}`);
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

function getShareUrl(project: StudioProject) {
  return `${window.location.origin}/p/${project.share_token}`;
}

function buildZaloShareText(project: StudioProject, verNum = 1) {
  const shareUrl = getShareUrl(project);
  const pinHint = project.has_pin
    ? '\n(Link có khóa PIN 4 số riêng tư — anh/chị nhập mã PIN em gửi kèm nhé!)'
    : '';
  return `Dạ chào anh/chị (${project.client_name}), bên em gửi mẫu "${project.title}" (Bản ${verNum}) để anh/chị xem duyệt trước khi làm ạ:\n${shareUrl}${pinHint}\n\nAnh/chị chạm trực tiếp lên ảnh để ghi chú chỗ cần sửa, hoặc bấm "Chốt Duyệt In" giúp em nhé!`;
}

function renderSummaryStrip(project: StudioProject) {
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

let detailRevision = 0;
function renderDetail() {
  detailRevision++;
  listeners.forEach(listener => listener());
}
export function StudioDetail() {
  useSyncExternalStore(subscribeSummary, () => detailRevision);
  const [menuOpen, setMenuOpen] = useState(false);
  const pinInput = useRef<HTMLTextAreaElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const selectedProjectId = state.selectedDetail?.id || null;
  useEffect(() => {
    if (state.draftPin) pinInput.current?.focus();
  }, [state.draftPin]);
  useEffect(() => {
    setMenuOpen(false);
  }, [selectedProjectId]);
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (event.target instanceof Node && dropdownRef.current?.contains(event.target)) return;
      setMenuOpen(false);
    };
    document.addEventListener('click', handlePointerDown);
    return () => document.removeEventListener('click', handlePointerDown);
  }, [menuOpen]);
  useLayoutEffect(() => {
    if (!menuOpen) return;
    const updateMenuPosition = () => {
      const btn = moreBtnRef.current;
      const menu = moreMenuRef.current;
      if (!btn || !menu) return;
      const rect = btn.getBoundingClientRect();
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = window.innerHeight;
      if (rect.bottom <= 0 || rect.top >= vh) {
        setMenuOpen(false);
        return;
      }
      const margin = 12;
      const gap = 6;
      const menuWidth = menu.offsetWidth || 216;
      const menuHeight = menu.offsetHeight || 220;

      const preferRightAlign = rect.left > vw / 2 && rect.right - menuWidth >= margin;
      const rawLeft = preferRightAlign ? rect.right - menuWidth : rect.left;
      const maxLeft = Math.max(margin, vw - menuWidth - margin);
      const left = Math.min(Math.max(rawLeft, margin), maxLeft);

      const spaceBelow = vh - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      const flipUp = menuHeight + gap > spaceBelow && spaceAbove > spaceBelow;
      const rawTop = flipUp ? rect.top - gap - menuHeight : rect.bottom + gap;
      const maxTop = Math.max(margin, vh - menuHeight - margin);
      const top = Math.min(Math.max(rawTop, margin), maxTop);

      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
      menu.style.setProperty(
        '--dropdown-origin',
        `${flipUp ? 'bottom' : 'top'} ${preferRightAlign ? 'right' : 'left'}`,
      );
    };
    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [menuOpen]);
  if (!state.selectedDetail) return renderEmpty('Chọn một đơn duyệt mẫu', 'Chọn đơn ở danh sách bên trái hoặc bấm "+ Tạo phiếu duyệt mới" ở góc trên để gửi link cho khách.');
  const project = state.selectedDetail;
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

  async function handleStudioPinForm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pinInput.current || !state.draftPin) return;
    const content = pinInput.current.value;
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
      showToast(errorMessage(err), 'error');
    }
  }

  function handleCopyZalo() {
    setMenuOpen(false);
    const verNum = activeVersion?.version_number || 1;
    copyText(buildZaloShareText(project, verNum), 'Đã copy tin nhắn + link gửi Zalo!');
  }

  function handlePrintOrder() {
    setMenuOpen(false);
    window.print();
  }

  function handleEditProject() {
    setMenuOpen(false);
    openProjectFormModal(project);
  }

  async function handleDuplicateProject() {
    setMenuOpen(false);
    try {
      const { project: cloned } = await apiFetch<{project: StudioProject}>(
        `/api/projects/${encodeURIComponent(project.id)}/duplicate`,
        {
          method: 'POST',
        },
      );
      showToast('Đã nhân bản đơn tái bản!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(cloned.id);
    } catch (err) {
      showToast(errorMessage(err), 'error');
      if (err instanceof Error && 'code' in err && err.code === 'PLAN_LIMIT_REACHED') openUpgradeModal();
    }
  }

  async function handleRotateLink() {
    setMenuOpen(false);
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/rotate-token`, { method: 'POST' });
      showToast('Đã thu hồi link cũ và tạo link mới!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  }

  function handleOpenCancel() {
    setMenuOpen(false);
    openModal('modal-cancel-project');
  }

  function handleOpenNewVersion() {
    openModal('modal-new-version');
  }

  async function handleConfirmDeposit() {
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/confirm-deposit`, { method: 'POST' });
      showToast('Đã xác nhận nhận tiền đặt cọc!', 'success');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  }

  async function handleUnconfirmDeposit() {
    setMenuOpen(false);
    try {
      await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/unconfirm-deposit`, { method: 'POST' });
      showToast('Đã hoàn tác trạng thái nhận cọc', 'default');
      await refreshWorkspaceAndList();
      await selectProject(project.id, true);
    } catch (err) {
      showToast(errorMessage(err), 'error');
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
      showToast(errorMessage(err), 'error');
    }
  }

  function handleDeleteProject() {
    setMenuOpen(false);
    openModal('modal-confirm-delete');
  }

  function handleDetailTab(e: React.MouseEvent<HTMLButtonElement>) {
    const btn = e.currentTarget;
    state.detailTab = btn.dataset.detailTab || 'notes';
    renderDetail();
  }

  function handleVerId(e: React.MouseEvent<HTMLButtonElement>) {
    const btn = e.currentTarget;
    const prevIdx = Math.max(
      0,
      pages.findIndex((pg) => pg.id === state.activePageId),
    );
    state.activeVersionId = btn.dataset.verId || null;
    const ver = project.versions.find((v) => v.id === state.activeVersionId);
    const nextPages = ver?.pages || [];
    state.activePageId = nextPages[prevIdx]?.id || nextPages[0]?.id || null;
    state.highlightedPinId = null;
    state.draftPin = null;
    renderDetail();
  }

  async function handleReplyForm(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    e.preventDefault();
    const input = form.querySelector('input');
    const content = input?.value.trim();
    if (!content) return;
    try {
      await apiFetch(`/api/annotations/${encodeURIComponent(form.dataset.replyForm || '')}/replies`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      showToast('Đã gửi trả lời vào ghim!', 'success');
      await selectProject(project.id, true);
      await refreshWorkspaceAndList();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  }

  async function handleToggleAnn(e: React.MouseEvent<HTMLButtonElement>) {
    const btn = e.currentTarget;
    try {
      await apiFetch(`/api/annotations/${encodeURIComponent(btn.dataset.toggleAnn || '')}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: btn.dataset.nextStatus }),
      });
      await selectProject(project.id, true);
      await refreshWorkspaceAndList();
    } catch (err) {
      showToast(errorMessage(err), 'error');
    }
  }

  function activateAnn(e: React.SyntheticEvent<HTMLElement>) {
    if (e.target instanceof Element && e.target.closest('button, input, form')) return;
    const card = e.currentTarget;
    state.showPins = true;
    if (card.dataset.annPage) state.activePageId = card.dataset.annPage;
    state.highlightedPinId = card.dataset.selectAnn || null;
    renderDetail();
  }

  function handleAnnKey(e: React.KeyboardEvent<HTMLElement>) {
    if (e.target !== e.currentTarget || !['Enter', ' '].includes(e.key)) return;
    e.preventDefault();
    activateAnn(e);
  }

  function toggleMenu() {
    setMenuOpen((value) => !value);
  }

  const comparePair = resolveComparisonPair(project.versions, activeVersion);
  const activePageIdx = Math.max(0, pages.findIndex((pg) => pg.id === activePage?.id));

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
              tabIndex={0}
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
          <strong className="text-success">Lệnh sản xuất đã chốt duyệt</strong>
          <span className="cert-code" style={{ marginLeft: '8px' }}>
            {project.approval.verification_code}
          </span>
        </div>
        <span className="ink-stamp">ĐÃ DUYỆT IN</span>
      </div>
      <div className="text-sm" style={{ marginTop: '6px' }}>
        Người duyệt: <strong>{project.approval.approver_name}</strong>
        {project.approval.approver_phone ? ` (${project.approval.approver_phone})` : ''} • Lúc:{' '}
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
          id="studio-pin-text" ref={pinInput}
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
    previewControl: activePage && ['prj_demo1', 'prj_demo2'].includes(project.id)
      ? <ReviewPreview key={activePage.id} page={activePage} tea={project.id === 'prj_demo2'} watermark={proofWatermark(project, state.workspace?.name)} />
      : undefined,
    version: activeVersion,
    activePageId: state.activePageId ?? undefined,
    onSelectPage: (pgId: string) => {
      state.activePageId = pgId;
      state.highlightedPinId = null;
      state.draftPin = null;
      renderDetail();
    },
    zoom: state.zoom,
    onChangeZoom: (z: number) => {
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
    onSelectPin: (pinId: string) => {
      state.showPins = true;
      state.highlightedPinId = pinId;
      state.detailTab = 'notes';
      renderDetail();
    },
    onClickStage:
      activeVersion && !activeVersion.is_locked && !isClosed
        ? (coords: DraftPin) => {
            state.showPins = true;
            state.draftPin = coords;
            state.detailTab = 'notes';
            renderDetail();
          }
        : null,
  };

  return (
    <>
      <div className="panel-header" style={{ flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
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
            {project.client_phone ? ` • ${project.client_phone}` : ''}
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
              className={changesWarn ? 'btn btn-sm' : 'btn btn-primary btn-sm'}
              onClick={handleCopyZalo}
              id="btn-copy-zalo"
            >
              {icon('copy')} Copy link Zalo
            </button>
          )}
          {!isClosed ? (
            <button
              type="button"
              className={changesWarn ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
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
          <div
            className="dropdown"
            id="detail-more-dropdown"
            ref={dropdownRef}
            onKeyDown={(event) => {
              if (!menuOpen) return;
              if (event.key === 'Escape') {
                event.stopPropagation();
                setMenuOpen(false);
                moreBtnRef.current?.focus();
                return;
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const items = Array.from(
                  moreMenuRef.current?.querySelectorAll<HTMLButtonElement>('.dropdown-item:not(:disabled)') || [],
                );
                if (!items.length) return;
                event.preventDefault();
                const idx = items.indexOf(document.activeElement as HTMLButtonElement);
                const next =
                  event.key === 'ArrowDown'
                    ? (idx + 1) % items.length
                    : (idx <= 0 ? items.length - 1 : idx - 1);
                items[next]?.focus();
              }
            }}
          >
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleMenu}
              id="btn-detail-more"
              ref={moreBtnRef}
              aria-controls="detail-more-menu"
              aria-expanded={menuOpen}
            >
              Thao tác {icon('chevronDown')}
            </button>
            <div
              className={menuOpen ? "dropdown-menu open" : "dropdown-menu"}
              id="detail-more-menu"
              ref={moreMenuRef}
              inert={!menuOpen}
            >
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
              {isOwner() ? (
                <button type="button" className="dropdown-item" onClick={handleRotateLink} id="btn-rotate-link">
                  {icon('lock')} Đổi link bảo mật mới
                </button>
              ) : (
                ''
              )}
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
        <div className="actions-row" style={{ gap: '8px', flexWrap: 'wrap' }}>
          <div className="text-xs text-muted">
            {activeVersion?.is_locked ? 'Bản này đã khóa' : 'Đang mở duyệt'} • Bấm{' '}
            <strong>Copy link Zalo</strong> để gửi cho khách
          </div>
          {comparePair && (
            <button
              type="button"
              id="btn-studio-compare"
              className={`btn btn-sm${state.compareVersions ? ' btn-primary' : ''}`}
              aria-pressed={state.compareVersions}
              onClick={() => {
                state.compareVersions = !state.compareVersions;
                renderDetail();
              }}
            >
              {state.compareVersions
                ? 'Đóng so sánh'
                : `So sánh V${comparePair.older.version_number} ↔ V${comparePair.newer.version_number}`}
            </button>
          )}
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
            {state.compareVersions && comparePair && (
              <VersionCompareBox
                older={comparePair.older}
                newer={comparePair.newer}
                pageIndex={activePageIdx}
                onClose={() => {
                  state.compareVersions = false;
                  renderDetail();
                }}
              />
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
            <SegmentedTabs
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
            </SegmentedTabs>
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
    </>
  );
}

export function PageLabels({ files }: {files: File[]}) {
  if (files.length < 2) return null;
  return files.map((file, index) => (
    <div key={index + file.name} className="page-label-row">
      <span className="text-xs text-muted" style={{fontWeight: 700}}>#{index + 1}</span>
      <input className="input" data-custom-page-label={index} name="pageLabel"
        defaultValue={file.name.replace(/\.[^.]+$/, '').slice(0, 40) || `Mặt ${index + 1}`}
        aria-label={`Tên mặt hoặc trang ${index + 1}`} placeholder={`Tên mặt / trang ${index + 1}`} />
    </div>
  ));
}

export function getDialogData() {
  return {
    project: state.selectedDetail, existing: state.editingProjectId ? state.selectedDetail : null,
    workspace: state.workspace, owner: isOwner(), finance: canViewFinance(),
    role: getMemberRoleLabel(state.workspace?.current_member?.role),
    ready: state.lastReadyProject, url: state.lastReadyProject ? getShareUrl(state.lastReadyProject) : '',
    billing: state.billing || {}, term: state.upgradeTerm,
  };
}

function openProjectFormModal(existing: StudioProject | null = null) {
  state.editingProjectId = existing?.id || null;
  openModal('modal-project-form');
}

async function refreshWorkspaceAndList() {
  const [wsRes, prjRes] = await Promise.all([apiFetch<{workspace: StudioWorkspace}>('/api/workspace'), apiFetch<{projects: OrderSummary[]}>('/api/projects')]);
  state.workspace = wsRes.workspace;
  state.projects = prjRes.projects;
  publishSummary();
  renderProjectList();
}

async function loadMembersList() {
  if (!isOwner()) return;

  try {
    async function toggleMember(event: React.MouseEvent<HTMLButtonElement>) {
      const btn = event.currentTarget;
      try {
        await apiFetch(`/api/members/${encodeURIComponent(btn.dataset.toggleMember || '')}`, {
          method: 'PATCH',
          body: JSON.stringify({ is_active: btn.dataset.nextActive === '1' }),
        });
        showToast('Đã cập nhật trạng thái nhân viên', 'success');
        await loadMembersList();
      } catch (err) {
        showToast(errorMessage(err), 'error');
      }
    }
    async function deleteMember(event: React.MouseEvent<HTMLButtonElement>) {
      const btn = event.currentTarget;
      try {
        await apiFetch(`/api/members/${encodeURIComponent(btn.dataset.deleteMember || '')}`, {
          method: 'DELETE',
        });
        showToast('Đã xóa tài khoản nhân viên', 'success');
        await loadMembersList();
      } catch (err) {
        showToast(errorMessage(err), 'error');
      }
    }
    const { members } = await apiFetch<{members: Member[]}>('/api/members');
    memberRows = members.map((m) => {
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
      });
  } catch (err) {
    memberRows = <div className="text-xs text-danger">{errorMessage(err)}</div>;
  }
  listeners.forEach(listener => listener());
}

let memberRows: React.ReactNode = null;
export function MemberRows() {
  return useSyncExternalStore(subscribeSummary, () => memberRows);
}

const PAYOS_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Đang chờ', cls: 'badge-changes' },
  PAID: { label: 'Đã thanh toán', cls: 'badge-approved' },
  CANCELLED: { label: 'Đã hủy', cls: 'badge-cancelled' },
  EXPIRED: { label: 'Hết hạn', cls: 'badge-cancelled' },
  FAILED: { label: 'Thất bại', cls: 'badge-cancelled' },
  REFUNDED: { label: 'Đã hoàn tiền', cls: 'badge-cancelled' },
};

export function UpgradePayment({ ws, cfg, term, setTerm }: {ws: StudioWorkspace; cfg: BillingConfig; term: string; setTerm(term: string): void}) {
  const [failedUrl, setFailedUrl] = useState('');
  const canPayos = Boolean(cfg.payosEnabled && !ws.is_demo && ws.current_member?.role === 'owner');
  const requestKeysRef = useRef<Record<string, string>>({});
  const [payosBusy, setPayosBusy] = useState(false);
  const [orders, setOrders] = useState<PayosOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [reconcilingCode, setReconcilingCode] = useState<number | null>(null);

  async function loadOrders(offset = 0, append = false) {
    if (!canPayos) return;
    setOrdersLoading(true);
    try {
      const { orders: batch } = await apiFetch<{ orders: PayosOrder[] }>(`/api/billing/payos/orders?offset=${offset}`);
      setOrders((prev) => (append ? [...prev, ...batch] : batch));
      setHasMoreOrders(batch.length === 25);
    } catch {
      if (!append) setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }

  useEffect(() => {
    if (canPayos) {
      loadOrders(0, false);
    }
  }, [canPayos, ws.id]);

  async function startPayosCheckout() {
    if (!canPayos || payosBusy) return;
    setPayosBusy(true);
    try {
      const requestKey = (requestKeysRef.current[term] ??= crypto.randomUUID());
      const res = await apiFetch<{ orderCode: number; checkoutUrl?: string; status: string }>('/api/billing/payos/checkout', {
        method: 'POST',
        body: JSON.stringify({ term, requestKey }),
      });
      if (res.checkoutUrl && /^https:\/\/pay\.payos\.vn\//.test(res.checkoutUrl)) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      if (res.status && res.status !== 'PENDING') {
        delete requestKeysRef.current[term];
        await loadOrders(0, false);
        if (res.status === 'PAID') {
          await bootstrap();
          closeModal('modal-upgrade');
          showToast('Đã thanh toán và kích hoạt Gói Pro thành công!', 'success');
        }
      }
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setPayosBusy(false);
    }
  }

  async function reconcileOrder(orderCode: number) {
    if (!canPayos || reconcilingCode !== null) return;
    setReconcilingCode(orderCode);
    try {
      const res = await apiFetch<{ status: string }>('/api/billing/payos/reconcile', {
        method: 'POST',
        body: JSON.stringify({ orderCode }),
      });
      await loadOrders(0, false);
      if (res.status === 'PAID') {
        await bootstrap();
        showToast('Đã thanh toán và kích hoạt Gói Pro thành công!', 'success');
      } else {
        showToast(`Trạng thái đơn #${orderCode}: ${PAYOS_STATUS_META[res.status]?.label || res.status}`, 'default');
      }
    } catch (err) {
      showToast(errorMessage(err), 'error');
    } finally {
      setReconcilingCode(null);
    }
  }

  const termMap: Record<string, {label: string; amount: number}> = {
    '1m': { label: '1 tháng', amount: cfg.price_1m || 99000 },
    '6m': { label: '6 tháng', amount: cfg.price_6m || 499000 },
    '1y': { label: '1 năm', amount: cfg.price_1y || 890000 },
  };
  const chosen = termMap[term] || termMap['1m'];
  const transferCode = `CHOTMAU ${(ws.slug || ws.id).toUpperCase()} ${term.toUpperCase()}`;

  const hasBank = Boolean(cfg.billing_bank_bin && cfg.billing_bank_account);
  const hotline = cfg.support_phone || '0909 123 456';
  const qr = hasBank ? buildVietQrUrl({bankBin: cfg.billing_bank_bin || '', accountNo: cfg.billing_bank_account || '', accountName: cfg.billing_bank_owner || 'CHOTMAU', amount: chosen.amount, info: transferCode}) : '';
  return <>
    <div className="field"><label>Chọn thời hạn gói muốn gia hạn</label>
      <SegmentedTabs id="upg-plan-tabs">{Object.entries(termMap).map(([id, item]) =>
        <button type="button" key={id} className={'tab-btn' + (id === term ? ' active' : '')} data-upg-term={id} onClick={() => { state.upgradeTerm = id; setTerm(id); }}>{item.label} ({Math.round(item.amount / 1000)}k)</button>
      )}</SegmentedTabs>
    </div>
    {canPayos && (
      <div id="upg-payos-box" className="callout" style={{ background: 'var(--cm-surface-2)', border: '1px solid var(--cm-line)', marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="text-sm">
            <strong>Thanh toán tự động qua payOS</strong>
            <div className="text-xs text-muted">Kích hoạt Pro ngay sau khi chuyển khoản gói {chosen.label} ({formatVnd(chosen.amount)})</div>
          </div>
          <button type="button" className="btn btn-primary" id="btn-payos-checkout" disabled={payosBusy} onClick={startPayosCheckout}>
            {payosBusy ? 'Đang tạo link...' : `Thanh toán ngay (${formatVnd(chosen.amount)})`}
          </button>
        </div>
        <div id="upg-payos-history" style={{ marginTop: 10, borderTop: '1px solid var(--cm-line)', paddingTop: 8 }}>
          <div className="text-xs text-muted" style={{ fontWeight: 600, marginBottom: 6 }}>Lịch sử giao dịch payOS</div>
          {ordersLoading && orders.length === 0 && <div className="text-xs text-muted">Đang tải lịch sử...</div>}
          {!ordersLoading && orders.length === 0 && <div className="text-xs text-muted">Chưa có giao dịch payOS nào.</div>}
          {orders.map((order) => {
            const meta = PAYOS_STATUS_META[order.status] || { label: order.status, cls: 'badge-locked' };
            return (
              <div key={order.order_code} className="text-xs" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid var(--cm-line)', flexWrap: 'wrap' }}>
                <div>
                  <span className="mono" style={{ fontWeight: 600 }}>#{order.order_code}</span> • {(order.term || '1m').toUpperCase()} • {formatVnd(order.amount)} • <span className={`badge ${meta.cls}`}>{meta.label}</span>
                  <div className="text-muted">{formatDateTime(order.paid_at || order.created_at)}</div>
                </div>
                {order.status === 'PENDING' && (
                  <button type="button" className="btn btn-sm" data-reconcile-order={order.order_code} disabled={reconcilingCode === order.order_code} onClick={() => reconcileOrder(order.order_code)}>
                    {reconcilingCode === order.order_code ? 'Đang kiểm tra...' : 'Kiểm tra trạng thái'}
                  </button>
                )}
              </div>
            );
          })}
          {hasMoreOrders && (
            <button type="button" className="btn btn-sm" style={{ marginTop: 6 }} disabled={ordersLoading} onClick={() => loadOrders(orders.length, true)}>
              {ordersLoading ? 'Đang tải...' : 'Xem thêm'}
            </button>
          )}
        </div>
      </div>
    )}
    <div id="upg-bank-box" className="callout" style={{ background: 'var(--cm-surface-2)', border: '1px solid var(--cm-line)', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
      <img id="upg-qr-img" src={qr || undefined} alt="QR ChốtMẫu Pro" className="qr-frame" style={{width:110,height:110,padding:4, display:qr && failedUrl !== qr ? 'block' : 'none'}} onError={() => setFailedUrl(qr)} />
      <div id="upg-bank-text" className="text-sm" style={{flex:1,minWidth:200}}>{hasBank ? (
        <>
          <div>
            <strong>
              Gói {chosen.label} — {formatVnd(chosen.amount)}
            </strong>
          </div>
          <div>
            Ngân hàng: <strong>{bankNameByBin(cfg.billing_bank_bin || '')}</strong>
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
        </>) : (        <>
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
        </>)}</div>
    </div>
  </>;
}

async function openUpgradeModal() {
  if (!isOwner()) {
    showToast('Chỉ chủ xưởng mới có quyền nâng cấp gói', 'error');
    return;
  }
  const ws = state.workspace;
  if (!ws) return;
  try {
    const { billing } = await apiFetch<{billing: BillingConfig}>('/api/billing/info');
    state.billing = billing;
  } catch {
  }
  publishSummary();
  openModal('modal-upgrade');
}


export async function enterDemo() {
  try {
    await apiFetch('/api/auth/demo', { method: 'POST' });
    await bootstrap();
    showToast('Đã vào Xưởng Demo!', 'success');
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function resetDemo() {
  try {
    await apiFetch('/api/auth/demo/reset', { method: 'POST' });
    showToast('Đã khôi phục dữ liệu Xưởng Demo ban đầu!', 'success');
    await enterStudio();
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function login(details: FormData): Promise<{ requiresOtp: boolean; ok: boolean }> {
  const identifier = String(details.get('identifier') || '').trim();
  const otpRaw = String(details.get('otpCode') || '').trim();
  try {
    const res = await apiFetch<{ workspace?: StudioWorkspace; requiresOtp?: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        identifier,
        email: identifier,
        password: details.get('password'),
        ...(otpRaw ? { otpCode: otpRaw } : {}),
        'cf-turnstile-response': details.get('cf-turnstile-response'),
      }),
    });
    if (res.requiresOtp) {
      showToast('Tài khoản đang bật OTP 2 lớp. Nhập mã 6 số Authenticator hoặc mã khôi phục.', 'info');
      return { requiresOtp: true, ok: false };
    }
    await bootstrap();
    showToast('Đăng nhập thành công!', 'success');
    return { requiresOtp: false, ok: true };
  } catch (err) {
    showToast(errorMessage(err), 'error');
    return { requiresOtp: false, ok: false };
  }
}

export async function requestOtpReset(identifier: string, turnstileToken?: string) {
  const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/otp/request-reset', {
    method: 'POST',
    body: JSON.stringify({
      identifier: identifier.trim(),
      ...(turnstileToken ? { 'cf-turnstile-response': turnstileToken } : {}),
    }),
  });
  showToast(res.message || 'Đã kiểm tra yêu cầu gửi mã OTP.', 'success');
  return res;
}

export async function resetPasswordWithOtp(payload: {
  identifier: string;
  method: 'email' | 'totp';
  code: string;
  newPassword: string;
  'cf-turnstile-response'?: string;
}) {
  const res = await apiFetch<{ ok: boolean }>('/api/auth/otp/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  showToast('Đã đặt lại mật khẩu thành công! Mời bạn đăng nhập lại.', 'success');
  return res;
}

export async function updateRecoveryEmail(email: string, currentPassword: string) {
  const { workspace } = await apiFetch<{ workspace: StudioWorkspace }>('/api/auth/recovery-email', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), currentPassword }),
  });
  state.workspace = workspace;
  publishSummary();
  showToast('Đã cập nhật Email nhận mã OTP khôi phục!', 'success');
  return workspace;
}

export async function beginTotpSetup() {
  return apiFetch<{ setupToken: string; secret: string; otpauthUrl: string }>('/api/auth/totp/setup', {
    method: 'POST',
  });
}

export async function enableTotp(payload: { setupToken: string; code: string; currentPassword: string }) {
  const res = await apiFetch<{ recoveryCodes: string[]; workspace: StudioWorkspace }>('/api/auth/totp/enable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  state.workspace = res.workspace;
  publishSummary();
  showToast('Đã bật xác thực 2 lớp OTP! Hãy lưu lại 6 mã khôi phục.', 'success');
  return res;
}

export async function disableTotp(payload: { currentPassword: string; code: string }) {
  const res = await apiFetch<{ workspace: StudioWorkspace }>('/api/auth/totp/disable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  state.workspace = res.workspace;
  publishSummary();
  showToast('Đã tắt xác thực 2 lớp OTP.', 'success');
  return res;
}

export async function register(details: FormData) {
  if (details.get('privacyConsent') !== '1') {
    showToast('Vui lòng tích đồng ý Điều khoản sử dụng và Chính sách bảo vệ dữ liệu cá nhân.', 'error');
    return;
  }
  try {
    await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(details)),
    });
    await bootstrap();
    showToast('Tạo tài khoản xưởng thành công!', 'success');
  } catch (err) {
    showToast(errorMessage(err), 'error');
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
  memberRows = null;
  openModal('modal-settings');
  if (isOwner()) await loadMembersList();
}

export async function addMember(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  try {
    await apiFetch('/api/members', {
      method: 'POST',
      body: JSON.stringify({
        name: fields.get('mem-name'),
        email: fields.get('mem-email'),
        password: fields.get('mem-pass'),
        role: fields.get('mem-role') || 'staff',
      }),
    });
    form.reset();
    showToast('Đã tạo tài khoản nhân viên!', 'success');
    await loadMembersList();
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export function hideDemoGuide() {
  localStorage.setItem('chotmau_hide_demo_guide', '1');
  publishSummary();
}

export function copyReadyLink() {
  if (!state.lastReadyProject) return;
  copyText(buildZaloShareText(state.lastReadyProject, 1), 'Đã copy tin nhắn + link gửi Zalo cho khách!');
}

export async function saveProject(e: React.FormEvent<HTMLFormElement>, setProgress: (message: string) => void) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  const editing = Boolean(state.editingProjectId);
  setProgress(editing ? 'Đang lưu...' : 'Đang xử lý file...');

  try {
    const payload: Record<string, unknown> = {
      title: fields.get('pf-title'),
      clientName: fields.get('pf-client'),
      clientPhone: fields.get('pf-phone'),
      category: fields.get('pf-category'),
      dueDate: fields.get('pf-due'),
      specSize: fields.get('pf-size'),
      specQuantity: fields.get('pf-qty'),
      specMaterial: fields.get('pf-material'),
      specFinishing: fields.get('pf-finishing'),
      installAddress: fields.get('pf-install-addr'),
      internalNote: fields.get('pf-internal-note'),
      hidePrice: fields.has('pf-hide-price'),
      watermarkEnabled: fields.has('pf-watermark'),
    };

    if (isOwner()) {
      payload.totalAmount = Number(fields.get('pf-total') || 0);
      payload.depositAmount = Number(fields.get('pf-deposit') || 0);
      payload.accessPin = String(fields.get('pf-pin') || '').trim();
      payload.clearPin = fields.has('pf-clear-pin');
    }

    let targetId = state.editingProjectId;
    let createdProject = null;
    if (targetId) {
      await apiFetch(`/api/projects/${encodeURIComponent(targetId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Đã cập nhật thông tin đơn hàng!', 'success');
    } else {
      const files = fields.getAll('pf-file').filter((file): file is File => file instanceof File);
      const customLabels = fields.getAll('pageLabel').map(label => String(label).trim());
      const uploaded = await uploadDesignFiles(files, (msg) => {
        setProgress(msg);
      });
      if (customLabels.length === uploaded.length) {
        uploaded.forEach((pg, i) => {
          if (customLabels[i]) pg.label = customLabels[i];
        });
      }
      payload.pages = uploaded;
      payload.note = fields.get('pf-note');
      const { project } = await apiFetch<{project: StudioProject}>('/api/projects', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      targetId = project.id;
      createdProject = project;
      showToast('Đã tạo phiếu duyệt mẫu thành công!', 'success');
    }

    closeModal('modal-project-form');
    await refreshWorkspaceAndList();
    if (targetId) await selectProject(targetId, editing);

    if (createdProject) {
      state.lastReadyProject = createdProject;
      openModal('modal-share-ready');
    }
  } catch (err) {
    showToast(errorMessage(err), 'error');
    if (err instanceof Error && 'code' in err && err.code === 'PLAN_LIMIT_REACHED') {
      closeModal('modal-project-form');
      openUpgradeModal();
    }
  } finally {
    setProgress('');
  }
}

export async function saveVersion(e: React.FormEvent<HTMLFormElement>, setProgress: (message: string) => void) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  if (!state.selectedProjectId) return;
  setProgress('Đang xử lý file...');
  try {
    const files = fields.getAll('nv-file').filter((file): file is File => file instanceof File);
    const customLabels = fields.getAll('pageLabel').map(label => String(label).trim());
    const pages = await uploadDesignFiles(files, (msg) => {
      setProgress(msg);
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
        note: fields.get('nv-note'),
      }),
    });
    closeModal('modal-new-version');
    showToast('Đã tải bản sửa mới và khóa bản cũ!', 'success');
    await refreshWorkspaceAndList();
    await selectProject(state.selectedProjectId);
  } catch (err) {
    showToast(errorMessage(err), 'error');
  } finally {
    setProgress('');
  }
}

export async function cancelProject(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  if (!state.selectedProjectId) return;
  try {
    await apiFetch(`/api/projects/${encodeURIComponent(state.selectedProjectId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: fields.get('cancel-reason') }),
    });
    closeModal('modal-cancel-project');
    showToast('Đã hủy đơn hàng', 'success');
    await refreshWorkspaceAndList();
    await selectProject(state.selectedProjectId, true);
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function saveSettings(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  try {
    const { workspace } = await apiFetch<{workspace: StudioWorkspace}>('/api/workspace', {
      method: 'PUT',
      body: JSON.stringify({
        name: fields.get('ws-input-name'),
        phone: fields.get('ws-input-phone'),
        tagline: fields.get('ws-input-tagline'),
        bank_bin: fields.get('ws-input-bank-bin'),
        bank_account: fields.get('ws-input-bank-account'),
        bank_owner: fields.get('ws-input-bank-owner'),
        telegram_chat_id: fields.get('ws-input-tg-chat') || '',
      }),
    });
    state.workspace = workspace;
    publishSummary();
    closeModal('modal-settings');
    showToast('Đã cập nhật thông tin xưởng', 'success');
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function changePassword(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  try {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: fields.get('cp-current'),
        newPassword: fields.get('cp-next'),
      }),
    });
    form.reset();
    showToast('Đã đổi mật khẩu cá nhân (không ảnh hưởng máy thợ khác)!', 'success');
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function deleteAccount(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  try {
    await apiFetch('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: fields.get('del-acc-pass') }),
    });
    closeModal('modal-settings');
    state.workspace = null;
    state.projects = [];
    state.selectedProjectId = null;
    state.selectedDetail = null;
    showToast('Đã xóa toàn bộ tài khoản & dữ liệu xưởng', 'success');
    await bootstrap();
  } catch (err) {
    showToast(errorMessage(err), 'error');
  }
}

export async function requestUpgrade(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const fields = new FormData(form);
  try {
    const rawNote = String(fields.get('upg-note') || '').trim();
    const termTag = `[Gói ${state.upgradeTerm}]`;
    const res = await apiFetch<{workspace: StudioWorkspace}>('/api/billing/request-upgrade', {
      method: 'POST',
      body: JSON.stringify({
        contactPhone: fields.get('upg-phone'),
        term: state.upgradeTerm,
        note: rawNote ? `${termTag} ${rawNote}` : termTag,
      }),
    });
    state.workspace = res.workspace;
    showToast('Đã gửi yêu cầu kích hoạt Pro!', 'success');
    await openUpgradeModal();
  } catch (err) {
    showToast(errorMessage(err), 'error');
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
    showToast(errorMessage(err), 'error');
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
    const { projects } = await apiFetch<{projects: OrderSummary[]}>('/api/projects');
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
  }
}

export function initializeStudio() {
  bootstrap().catch((err) => showToast(errorMessage(err), 'error'));
  const timer = setInterval(refreshIfChanged, 30000);
  return () => {
    clearInterval(timer);
  };
}
