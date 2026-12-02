export const VIETQR_BANKS = [
  { bin: '970422', name: 'MB Bank (Quân Đội)' },
  { bin: '970436', name: 'Vietcombank' },
  { bin: '970407', name: 'Techcombank' },
  { bin: '970416', name: 'ACB' },
  { bin: '970418', name: 'BIDV' },
  { bin: '970415', name: 'VietinBank' },
  { bin: '970405', name: 'Agribank' },
  { bin: '970432', name: 'VPBank' },
  { bin: '970423', name: 'TPBank' },
  { bin: '970403', name: 'Sacombank' },
  { bin: '970441', name: 'VIB' },
  { bin: '970443', name: 'SHB' },
  { bin: '970437', name: 'HDBank' },
  { bin: '970426', name: 'MSB (Hàng Hải)' },
  { bin: '970448', name: 'OCB (Phương Đông)' },
  { bin: '970449', name: 'LPBank' },
  { bin: '970440', name: 'SeABank' },
  { bin: '970431', name: 'Eximbank' },
  { bin: '970428', name: 'Nam A Bank' },
  { bin: '970409', name: 'Bac A Bank' },
  { bin: '970425', name: 'ABBank' },
  { bin: '970412', name: 'PVcomBank' },
];

export const MAX_PAGES_PER_VERSION = 20;

export function bankNameByBin(bin) {
  return VIETQR_BANKS.find((b) => b.bin === bin)?.name || (bin ? `Ngân hàng (${bin})` : '');
}

export function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')}đ`;
}

export function bindMoneyPreview(inputId, previewId) {
  const input = document.getElementById(inputId);
  const preview = document.getElementById(previewId);
  if (!input || !preview) return;
  const sync = () => {
    const val = Math.max(0, Math.round(Number(input.value || 0)));
    preview.textContent = val > 0 ? `Bằng số: ${formatVnd(val)}` : '';
  };
  input.addEventListener('input', sync);
  sync();
}

export function buildVietQrUrl({ bankBin, accountNo, accountName, amount, info }) {
  if (!bankBin || !accountNo) return '';
  const qs = new URLSearchParams();
  if (amount > 0) qs.set('amount', String(amount));
  if (info) qs.set('addInfo', info);
  if (accountName) qs.set('accountName', accountName);
  return `https://img.vietqr.io/image/${encodeURIComponent(bankBin)}-${encodeURIComponent(accountNo)}-compact2.png?${qs.toString()}`;
}

export function depositStatusMeta(depositAmount, depositStatus) {
  if (!depositAmount || depositAmount <= 0) return null;
  switch (depositStatus) {
    case 'confirmed':
      return { label: `Đã nhận cọc ${formatVnd(depositAmount)}`, cls: 'badge-approved' };
    case 'reported_paid':
      return { label: `Khách báo đã CK ${formatVnd(depositAmount)}`, cls: 'badge-changes' };
    default:
      return { label: `Cần cọc ${formatVnd(depositAmount)}`, cls: 'badge-pending' };
  }
}

let lastModalTrigger = null;

function getModalFocusables(container) {
  const selector = [
    'a[href]',
    'button:not([disabled])',
    'input:not([type="hidden"]):not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(container.querySelectorAll(selector)).filter((el) => {
    if (!(el instanceof HTMLElement)) return false;
    if (el.closest('[inert], [hidden]')) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  });
}

function syncModalBackgroundState() {
  const openBackdrops = Array.from(document.querySelectorAll('.modal-backdrop.open'));
  const activeBackdrop = openBackdrops[openBackdrops.length - 1] || null;
  document.body.classList.toggle('modal-open', Boolean(activeBackdrop));

  Array.from(document.body.children).forEach((child) => {
    if (!(child instanceof HTMLElement)) return;
    if (child.classList.contains('toast-container')) return;

    if (!activeBackdrop) {
      if (child.dataset.modalInert === '1') {
        if ('inert' in child) child.inert = false;
        if (child.dataset.prevAriaHidden !== undefined) {
          if (child.dataset.prevAriaHidden === '') child.removeAttribute('aria-hidden');
          else child.setAttribute('aria-hidden', child.dataset.prevAriaHidden);
          delete child.dataset.prevAriaHidden;
        }
        delete child.dataset.modalInert;
      }
      return;
    }

    const isCurrentModal = child === activeBackdrop;
    if (isCurrentModal) {
      if ('inert' in child) child.inert = false;
      if (child.dataset.modalInert === '1') {
        if (child.dataset.prevAriaHidden !== undefined) {
          if (child.dataset.prevAriaHidden === '') child.removeAttribute('aria-hidden');
          else child.setAttribute('aria-hidden', child.dataset.prevAriaHidden);
          delete child.dataset.prevAriaHidden;
        }
        delete child.dataset.modalInert;
      }
    } else if (child.dataset.modalInert !== '1') {
      child.dataset.modalInert = '1';
      if ('inert' in child) {
        child.inert = true;
      } else {
        child.dataset.prevAriaHidden = child.getAttribute('aria-hidden') ?? '';
        child.setAttribute('aria-hidden', 'true');
      }
    }
  });
}

export function openModal(id) {
  const backdrop = document.getElementById(id);
  if (!backdrop) return;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (trigger && !backdrop.contains(trigger)) {
    backdrop._lastTrigger = trigger;
    lastModalTrigger = trigger;
  }
  backdrop.classList.add('open');
  syncModalBackgroundState();
  const focusables = getModalFocusables(backdrop);
  const firstInput = backdrop.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
  const firstFocus = (firstInput instanceof HTMLElement && focusables.includes(firstInput)) ? firstInput : focusables[0];
  if (firstFocus instanceof HTMLElement) {
    setTimeout(() => firstFocus.focus(), 40);
  }
}

export function closeModal(id) {
  const backdrop = document.getElementById(id);
  if (!backdrop) return;
  backdrop.classList.remove('open');
  syncModalBackgroundState();
  const trigger = backdrop._lastTrigger || lastModalTrigger;
  delete backdrop._lastTrigger;
  lastModalTrigger = null;
  if (trigger && document.body.contains(trigger)) {
    trigger.focus();
  }
}

export function initModalCloseButtons() {
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd && bd.id) closeModal(bd.id);
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const openBackdrop = Array.from(document.querySelectorAll('.modal-backdrop.open')).pop();
      if (!openBackdrop) return;
      const focusables = getModalFocusables(openBackdrop);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !(active instanceof HTMLElement) || !openBackdrop.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !(active instanceof HTMLElement) || !openBackdrop.contains(active)) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key === 'Escape') {
      const openBackdrop = Array.from(document.querySelectorAll('.modal-backdrop.open')).pop();
      if (openBackdrop?.id) closeModal(openBackdrop.id);
      return;
    }
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && document.activeElement instanceof HTMLElement) {
      const tablist = document.activeElement.closest('[role="tablist"]');
      if (!tablist) return;
      const tabs = Array.from(tablist.querySelectorAll('button:not([disabled])'));
      const idx = tabs.indexOf(document.activeElement);
      if (idx === -1 || tabs.length < 2) return;
      e.preventDefault();
      const next = e.key === 'ArrowRight'
        ? tabs[(idx + 1) % tabs.length]
        : tabs[(idx - 1 + tabs.length) % tabs.length];
      next.focus();
      next.click();
    }
  });
}

export function initPasswordToggles() {
  document.querySelectorAll('.pass-wrap').forEach((wrap) => {
    const input = wrap.querySelector('input');
    const btn = wrap.querySelector('.pass-toggle');
    if (!input || !btn || btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      if (!btn.querySelector('svg')) {
        btn.textContent = showing ? 'Hiện' : 'Ẩn';
      }
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
    });
  });
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function iconSvg(name, extraClass = '') {
  const cls = `icon ${extraClass}`.trim();
  const paths = {
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    pin: '<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    printer: '<path d="M6 9V3h12v6"/><rect x="6" y="14" width="12" height="7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    layers: '<path d="m12 2 9 4.5-9 4.5-9-4.5L12 2z"/><path d="m3 11.5 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    qr: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  };
  const body = paths[name] || paths.check;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/* Lucian UX/UI Prompt #440 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#440 */
export function renderEmptySvgHtml(title, subtitle = '') {
  return `
    <div class="u440 empty-svg-wrap">
      <svg class="u440-il" viewBox="0 0 160 120" fill="none" aria-hidden="true">
        <ellipse class="sh" cx="80" cy="114" rx="48" ry="5"/>
        <path class="sp" d="M138 22l1.8 4.4 4.4 1.8-4.4 1.8-1.8 4.4-1.8-4.4-4.4-1.8 4.4-1.8z"/>
        <path class="sp" d="M20 40l1.4 3.4 3.4 1.4-3.4 1.4-1.4 3.4-1.4-3.4-3.4-1.4 3.4-1.4z"/>
        <path class="sp" d="M128 70l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/>
        <g class="fol">
          <path class="bk" d="M28 34a8 8 0 0 1 8-8h22a6 6 0 0 1 4.6 2.2l4.6 5.8H124a8 8 0 0 1 8 8v58a8 8 0 0 1-8 8H36a8 8 0 0 1-8-8z"/>
          <g class="doc" style="opacity:1;transform:translateY(-8px) rotate(-3deg);">
            <rect class="p" x="50" y="24" width="60" height="58" rx="6"/>
            <rect class="hd" x="57" y="31" width="20" height="5" rx="2.5"/>
            <rect class="ln" x="57" y="42" width="44" height="3.5" rx="1.75"/>
            <rect class="ln" x="57" y="50" width="36" height="3.5" rx="1.75"/>
          </g>
          <path class="fr" d="M22 56a8 8 0 0 1 8-8h100a8 8 0 0 1 8 8.6l-4.4 44a8 8 0 0 1-8 7.4H34.4a8 8 0 0 1-8-7.4z"/>
          <path class="fh" d="M30 48h100a8 8 0 0 1 8 8.6l-.3 3H22.1l-.1-3.6A8 8 0 0 1 30 48z"/>
        </g>
      </svg>
      <div class="u440-title">${escapeHtml(title)}</div>
      ${subtitle ? `<div class="u440-sub">${escapeHtml(subtitle)}</div>` : ''}
    </div>
  `;
}

export function statusMeta(status) {
  switch (status) {
    case 'completed':
      return { label: 'Đã giao & tất toán', cls: 'badge-approved' };
    case 'approved':
      return { label: 'Đã duyệt in', cls: 'badge-approved' };
    case 'changes_requested':
      return { label: 'Khách yêu cầu sửa', cls: 'badge-changes' };
    case 'cancelled':
      return { label: 'Đã hủy đơn', cls: 'badge-cancelled' };
    default:
      return { label: 'Chờ khách duyệt', cls: 'badge-pending' };
  }
}

export function renderSpecTableHtml(project, { includeInternal = false, hideFinance = false } = {}) {
  const canShowTotal = !hideFinance && (includeInternal || !project.hide_price);
  const rawTotal = project.approval?.total_amount > 0 ? project.approval.total_amount : project.total_amount;
  const total = canShowTotal ? rawTotal : 0;
  const deposit = hideFinance
    ? 0
    : (project.approval?.deposit_amount > 0 ? project.approval.deposit_amount : project.deposit_amount);
  const remaining = total > 0 && deposit > 0 ? Math.max(0, total - deposit) : 0;

  const rows = [
    ['Hạng mục', escapeHtml(project.title)],
    ['Khách hàng', `${escapeHtml(project.client_name)}${project.client_phone ? ` — ${escapeHtml(project.client_phone)}` : ''}`],
    project.spec_size ? ['Kích thước', escapeHtml(project.spec_size)] : null,
    project.spec_material ? ['Chất liệu', escapeHtml(project.spec_material)] : null,
    project.spec_quantity ? ['Số lượng', escapeHtml(project.spec_quantity)] : null,
    project.spec_finishing ? ['Gia công', escapeHtml(project.spec_finishing)] : null,
    project.install_address ? ['Địa chỉ giao/lắp', escapeHtml(project.install_address)] : null,
    total > 0 ? ['Tổng giá trị', `<strong>${formatVnd(total)}</strong>`] : null,
    deposit > 0 ? ['Yêu cầu đặt cọc', `<strong>${formatVnd(deposit)}</strong>`] : null,
    remaining > 0 ? ['Còn lại khi giao', `<strong>${formatVnd(remaining)}</strong>`] : null,
    project.due_date ? ['Hẹn giao / Lắp', escapeHtml(project.due_date)] : null,
    includeInternal && project.internal_note
      ? ['Lưu ý nội bộ xưởng', `<strong class="text-danger">${escapeHtml(project.internal_note)}</strong>`]
      : null,
  ].filter(Boolean);

  return `
    <table class="spec-table">
      <tbody>
        ${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}
      </tbody>
    </table>
  `;
}

export function renderPrintNotesHtml(
  project,
  version,
  { includeInternal = false, hideFinance = false, watermarkText = '', workspaceName = '', workspacePhone = '' } = {}
) {
  const pages = version?.pages?.length
    ? version.pages
    : version?.image_path
      ? [{ id: `pg_${version.id}_1`, page_number: 1, label: 'Trang 1', image_path: version.image_path }]
      : [];
  const pageMap = new Map(pages.map((p) => [p.id, p.label]));
  const anns = version?.annotations || [];

  const watermarkHtml = watermarkText
    ? `<div class="watermark-overlay">${Array.from({ length: 9 })
        .map(() => `<span>${escapeHtml(watermarkText)}</span>`)
        .join('')}</div>`
    : '';

  const pagesPrintHtml = pages
    .map((pg, idx) => {
      const pageAnns = anns.filter((a) => !a.page_id || a.page_id === pg.id);
      const pinsHtml = pageAnns
        .map(
          (a) =>
            `<span class="pin-marker" style="--pin-x:${a.x_percent}%;--pin-y:${a.y_percent}%">${a.pin_number}</span>`
        )
        .join('');
      return `
        <div class="print-page-card">
          <div class="print-page-title">
            <span>Mặt / Trang ${idx + 1}/${pages.length}: ${escapeHtml(pg.label || `Trang ${idx + 1}`)}</span>
            <span>Bản V${version?.version_number || 1} (${pageAnns.length} ghim)</span>
          </div>
          <div class="print-artwork-wrap">
            <img class="print-artwork-img" src="${escapeHtml(pg.image_path)}" alt="${escapeHtml(pg.label)}" />
            ${watermarkHtml}
            ${pinsHtml}
          </div>
        </div>
      `;
    })
    .join('');

  const notesRows = anns.length === 0
    ? '<div class="text-xs text-muted">Không có ghi chú chỉnh sửa bổ sung trên bản này.</div>'
    : anns
        .map((a) => {
          const pgLabel = pageMap.get(a.page_id) ? ` [${escapeHtml(pageMap.get(a.page_id))}]` : '';
          const stateText = a.status === 'resolved' ? 'Đã sửa' : 'Lưu ý';
          const repliesHtml = (a.replies || [])
            .map(
              (r) =>
                `<div class="ann-reply-item"><strong>${escapeHtml(r.author_name)}:</strong> ${escapeHtml(r.content)}</div>`
            )
            .join('');
          return `<div class="log-item">
            <strong>#${a.pin_number}${pgLabel} (${escapeHtml(a.author_name)} — ${stateText}):</strong> ${escapeHtml(a.content)}
            ${repliesHtml}
          </div>`;
        })
        .join('');

  const sigImg = project.approval?.signature_data
    ? `<img src="${escapeHtml(project.approval.signature_data)}" alt="Chữ ký khách" class="sig-preview-print" />`
    : '';

  const wsTitle = workspaceName || project.workspace?.name || 'Xưởng ChốtMẫu';
  const wsTel = workspacePhone || project.workspace?.phone || '';
  const stampLabel = project.status === 'approved' || project.status === 'completed' ? 'ĐÃ DUYỆT IN' : 'BẢN XEM MẪU';

  return `
    <div class="print-only print-work-order">
      <div class="print-header">
        <div>
          <div class="panel-title">${escapeHtml(wsTitle)}</div>
          ${wsTel ? `<div class="text-xs">Hotline: ${escapeHtml(wsTel)}</div>` : ''}
          <div class="text-xs">Đơn hàng: <strong>${escapeHtml(project.title)}</strong> | Bản V${version?.version_number || 1} (${pages.length} mặt/trang)</div>
        </div>
        <div>
          <span class="ink-stamp">${stampLabel}</span>
          ${project.approval?.verification_code ? `<div class="text-xs">Mã xác thực: <strong>${escapeHtml(project.approval.verification_code)}</strong></div>` : ''}
          ${project.approval?.approved_at ? `<div class="text-xs">Duyệt lúc: ${formatDateTime(project.approval.approved_at)}</div>` : ''}
        </div>
      </div>

      ${renderSpecTableHtml(project, { includeInternal, hideFinance })}
      ${pagesPrintHtml}

      <div class="print-notes">
        <div class="kicker-label">Danh sách ghi chú & trao đổi (${anns.length})</div>
        ${notesRows}
      </div>
      <div class="print-signoff">
        <div class="print-sign-box">
          <div class="text-xs"><strong>KHÁCH HÀNG XÁC NHẬN CHỐT IN</strong></div>
          <div class="text-xs">${escapeHtml(project.approval?.approver_name || project.client_name)}</div>
          ${sigImg}
        </div>
        <div class="print-sign-box">
          <div class="text-xs"><strong>THỢ ĐỨNG MÁY / GIA CÔNG KÝ NHẬN</strong></div>
          <div class="text-xs text-muted">Kiểm tra đúng bản V${version?.version_number || 1} (${pages.length} trang) & quy cách trước khi cắt/in</div>
        </div>
      </div>
    </div>
  `;
}

export async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Có lỗi xảy ra, vui lòng thử lại');
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function uploadImageFile(file) {
  if (!file) throw new Error('Chưa chọn file ảnh');
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'image/png' },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Tải ảnh thất bại');
  }
  return data.imagePath;
}

let pdfjsPromise = null;
async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('/vendor/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.min.mjs';
      return lib;
    });
  }
  return pdfjsPromise;
}

/**
 * Accepts a FileList containing images and/or PDFs, renders PDF pages to crisp PNGs
 * client-side, uploads up to MAX_PAGES_PER_VERSION pages, and returns [{ imagePath, label }].
 */
export async function uploadDesignFiles(fileList, onProgress) {
  const files = Array.from(fileList || []);
  if (files.length === 0) throw new Error('Vui lòng chọn ít nhất 1 file ảnh hoặc PDF');

  const isPdfFile = (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
  const imageCount = files.filter((f) => !isPdfFile(f)).length;
  if (imageCount > MAX_PAGES_PER_VERSION) {
    throw new Error(`Tối đa ${MAX_PAGES_PER_VERSION} trang / mặt in cho mỗi phiên bản`);
  }

  // Inspect PDF page counts upfront before uploading anything (prevents orphan files on limit error)
  const pdfDocs = new Map();
  let plannedTotal = imageCount;
  let pdfTruncated = false;

  try {
    for (const file of files) {
      if (!isPdfFile(file)) continue;
      if (file.size > 25 * 1024 * 1024) {
        throw new Error(`File PDF "${file.name}" vượt quá giới hạn 25MB`);
      }
      onProgress?.(`Đang kiểm tra file PDF ${file.name}...`);
      const pdfjs = await getPdfJs();
      const buf = await file.arrayBuffer();
      const pdf = await pdfjs.getDocument({ data: buf }).promise;
      pdfDocs.set(file, pdf);
      const room = Math.max(0, MAX_PAGES_PER_VERSION - plannedTotal);
      if (room === 0) {
        throw new Error(`Tổng số ảnh & trang PDF vượt quá tối đa ${MAX_PAGES_PER_VERSION} trang`);
      }
      if (pdf.numPages > room) {
        pdfTruncated = true;
      }
      plannedTotal += Math.min(pdf.numPages, room);
    }

    if (pdfTruncated) {
      showToast(`Hệ thống tách tối đa ${MAX_PAGES_PER_VERSION} trang đầu cho mỗi phiên bản.`, 'default');
    }

    const uploadedPages = [];
    for (const file of files) {
      if (!isPdfFile(file)) {
        const remaining = MAX_PAGES_PER_VERSION - uploadedPages.length;
        if (remaining <= 0) break;
        onProgress?.(`Đang tải ảnh ${file.name}...`);
        const imagePath = await uploadImageFile(file);
        const cleanBase = file.name.replace(/\.[^.]+$/, '');
        const fallbackLabel = files.length === 1 ? 'Mặt chính' : `Mặt ${uploadedPages.length + 1}`;
        const label = files.length === 1 ? 'Mặt chính' : cleanBase.slice(0, 40) || fallbackLabel;
        uploadedPages.push({ imagePath, label });
        continue;
      }

      const pdf = pdfDocs.get(file);
      const totalToRender = Math.min(pdf.numPages, MAX_PAGES_PER_VERSION - uploadedPages.length);
      for (let pageNum = 1; pageNum <= totalToRender; pageNum += 1) {
        onProgress?.(`Đang tách & tải trang ${pageNum}/${totalToRender} (${file.name})...`);
        const page = await pdf.getPage(pageNum);
        const canvas = document.createElement('canvas');
        try {
          const vp1 = page.getViewport({ scale: 1 });
          const maxEdge = 2200;
          const safeScale = Math.min(2.0, maxEdge / Math.max(vp1.width, vp1.height, 1));
          const viewport = page.getViewport({ scale: safeScale });
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;

          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
          if (!blob) {
            throw new Error(`Không thể chuyển trang ${pageNum} của "${file.name}" sang ảnh (kích thước quá lớn)`);
          }
          const jpgFile = new File([blob], `pdf-page-${uploadedPages.length + 1}.jpg`, { type: 'image/jpeg' });
          const imagePath = await uploadImageFile(jpgFile);
          uploadedPages.push({
            imagePath,
            label: `Trang ${uploadedPages.length + 1}`,
          });
        } finally {
          try { page.cleanup(); } catch {}
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }

    return uploadedPages;
  } finally {
    for (const pdf of pdfDocs.values()) {
      try { await pdf.destroy(); } catch {}
    }
  }
}

/* Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435 */
export function showToast(message, type = 'default') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container u435-rg';
    container.setAttribute('aria-live', 'polite');
    container.setAttribute('role', 'status');
    document.body.appendChild(container);
  }
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LIFE = 3600;
  const el = document.createElement('div');
  el.className = `toast u435-t is-in ${type}`;
  el.setAttribute('role', 'status');
  const iconBody =
    type === 'success'
      ? '<path d="m6 12.5 4 4 8-9"/>'
      : type === 'error'
        ? '<path d="M12 7v6M12 16.5h.01"/>'
        : '<path d="M12 11v5M12 7.5h.01"/>';
  el.innerHTML = `
    <span class="u435-ic" aria-hidden="true"><span><svg viewBox="0 0 24 24">${iconBody}</svg></span></span>
    <span class="u435-tx"></span>
    <button type="button" class="u435-x" aria-label="Đóng thông báo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <span class="u435-pb" aria-hidden="true"><i></i></span>
  `;
  el.querySelector('.u435-tx').textContent = message;
  const barInner = el.querySelector('.u435-pb i');
  if (barInner) barInner.style.animationDuration = `${LIFE}ms`;

  let gone = false;
  let timer = 0;
  let remaining = LIFE;
  let startedAt = Date.now();

  const dismiss = () => {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    if (rm || !el.animate) {
      el.remove();
      return;
    }
    el.animate(
      [
        { opacity: 1, transform: 'translate3d(0,0,0) scale(1)' },
        { opacity: 0, transform: 'translate3d(0,10px,0) scale(.95)' },
      ],
      { duration: 220, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }
    ).onfinish = () => el.remove();
  };

  const armTimer = () => {
    clearTimeout(timer);
    startedAt = Date.now();
    timer = setTimeout(dismiss, remaining);
  };

  el.querySelector('.u435-x')?.addEventListener('click', dismiss);
  el.addEventListener('pointerenter', () => {
    clearTimeout(timer);
    remaining = Math.max(500, remaining - (Date.now() - startedAt));
  });
  el.addEventListener('pointerleave', () => {
    if (!gone) armTimer();
  });

  // Swipe sideways to dismiss
  let dragging = false;
  let startX = 0;
  let dx = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button') || gone) return;
    dragging = true;
    startX = e.clientX;
    dx = 0;
    el.classList.add('is-drag');
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = e.clientX - startX;
    el.style.setProperty('--x', `${dx.toFixed(1)}px`);
    el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 260));
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    el.style.opacity = '';
    if (Math.abs(dx) > 72) {
      dismiss();
      return;
    }
    el.classList.remove('is-drag');
    el.style.setProperty('--x', '0px');
  };
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);

  while (container.children.length >= 3) {
    container.firstElementChild?.remove();
  }
  container.appendChild(el);
  armTimer();
}

/* Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008 */
function markCopyButtonSuccess(btn) {
  if (!btn || !(btn instanceof HTMLElement)) return;
  if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
  clearTimeout(Number(btn.dataset.copyTimer || 0));
  btn.classList.add('u008-copied');
  btn.innerHTML = `${iconSvg('check')} <span>Đã chép</span>`;
  const tid = setTimeout(() => {
    if (!btn.isConnected) return;
    btn.classList.remove('u008-copied');
    if (btn.dataset.origHtml !== undefined) {
      btn.innerHTML = btn.dataset.origHtml;
    }
  }, 1600);
  btn.dataset.copyTimer = String(tid);
}

export async function copyText(text, successMsg = 'Đã sao chép!', triggerBtn = null) {
  const activeBtn =
    triggerBtn ||
    (document.activeElement instanceof HTMLButtonElement &&
    (document.activeElement.id.includes('copy') || document.activeElement.hasAttribute('data-copy-btn'))
      ? document.activeElement
      : null);
  try {
    await navigator.clipboard.writeText(text);
    markCopyButtonSuccess(activeBtn);
    showToast(successMsg, 'success');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    markCopyButtonSuccess(activeBtn);
    showToast(successMsg, 'success');
  }
}

/**
 * Render multi-page tabs, print-shop crop-marked artwork stage, watermark, zoom, and pin markers.
 */
export function renderArtworkPins({
  stageEl,
  version,
  activePageId = null,
  visitedPageIds = null,
  onSelectPage,
  zoom = 1,
  onChangeZoom,
  showPins = true,
  onTogglePins = null,
  watermarkText = '',
  highlightedPinId = null,
  draftPin = null,
  onSelectPin,
  onClickStage,
}) {
  if (!version) {
    stageEl.innerHTML = '<div class="empty-state">Chưa có ảnh mẫu</div>';
    return;
  }

  const prevViewport = stageEl.querySelector('.artwork-viewport');
  const prevScrollLeft = prevViewport ? prevViewport.scrollLeft : 0;
  const prevScrollTop = prevViewport ? prevViewport.scrollTop : 0;

  const pages = version.pages?.length
    ? version.pages
    : [{ id: `pg_${version.id}_1`, page_number: 1, label: 'Trang 1', image_path: version.image_path }];
  const activePage = pages.find((p) => p.id === activePageId) || pages[0];
  if (visitedPageIds && activePage?.id) {
    visitedPageIds.add(activePage.id);
  }
  const allAnns = version.annotations || [];
  const pageAnns = allAnns.filter((a) => !a.page_id || a.page_id === activePage.id);

  const pageTabsHtml = pages.length > 1
    ? `
      <div class="page-tabs no-print">
        ${pages
          .map((pg) => {
            const openCount = allAnns.filter((a) => a.page_id === pg.id && a.status === 'open').length;
            const activeCls = pg.id === activePage.id ? ' active' : '';
            const unvisitedCls = visitedPageIds && !visitedPageIds.has(pg.id) ? ' unvisited' : '';
            const unvisitedTag = visitedPageIds && !visitedPageIds.has(pg.id) ? ' (Chưa xem)' : '';
            return `<button type="button" class="page-tab${activeCls}${unvisitedCls}" data-page-id="${escapeHtml(pg.id)}">${escapeHtml(pg.label)}${openCount > 0 ? ` (${openCount})` : ''}${unvisitedTag}</button>`;
          })
          .join('')}
      </div>
    `
    : '';

  const interactive = !version.is_locked && typeof onClickStage === 'function';
  stageEl.className = '';

  const pinsHtml = pageAnns
    .map((ann) => {
      const cls = [
        'pin-marker',
        ann.author_role === 'studio' ? 'studio' : 'client',
        ann.status === 'resolved' ? 'resolved' : '',
        Number(ann.y_percent) < 14 ? 'pin-below' : '',
        highlightedPinId === ann.id ? 'highlighted' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<button type="button" class="${cls}" data-pin-id="${escapeHtml(ann.id)}" style="--pin-x:${ann.x_percent}%;--pin-y:${ann.y_percent}%" aria-label="Ghim số ${ann.pin_number}: ${escapeHtml(ann.content)}">${ann.pin_number}</button>`;
    })
    .join('');

  const draftHtml = draftPin
    ? `<div class="pin-marker draft${Number(draftPin.yPercent) < 14 ? ' pin-below' : ''}" style="--pin-x:${draftPin.xPercent}%;--pin-y:${draftPin.yPercent}%">+</div>`
    : '';

  const watermarkHtml = watermarkText
    ? `<div class="watermark-overlay">${Array.from({ length: 9 })
        .map(() => `<span>${escapeHtml(watermarkText)}</span>`)
        .join('')}</div>`
    : '';

  const zoomLevels = [1, 1.5, 2, 3];
  const pinToggleHtml = pageAnns.length > 0
    ? `<button type="button" class="zoom-btn pin-toggle-btn${showPins ? '' : ' active'}" data-toggle-pins aria-pressed="${showPins ? 'false' : 'true'}">${showPins ? `Ẩn ghim (${pageAnns.length})` : `Hiện ghim (${pageAnns.length})`}</button>`
    : '';
  const zoomButtonsHtml = onChangeZoom
    ? `
      <div class="zoom-bar" aria-label="Phóng to ảnh">
        <span class="text-xs text-muted">Phóng to:</span>
        ${zoomLevels
          .map(
            (z) =>
              `<button type="button" class="zoom-btn${zoom === z ? ' active' : ''}" data-zoom="${z}">${z}x</button>`
          )
          .join('')}
      </div>
    `
    : '';
  const zoomHtml = onChangeZoom || pageAnns.length > 0
    ? `
      <div class="artwork-tools-row no-print">
        <span class="text-xs text-muted">
          <strong>${escapeHtml(activePage.label)}</strong>${watermarkText ? ' | Có lớp chữ đóng dấu bảo vệ' : ''}
        </span>
        <div class="artwork-tools-group">
          ${pinToggleHtml}
          ${zoomButtonsHtml}
        </div>
      </div>
    `
    : '';

  stageEl.innerHTML = `
    ${pageTabsHtml}
    ${zoomHtml}
    <div class="crop-frame no-print">
      <span class="crop-mark crop-tl" aria-hidden="true"></span>
      <span class="crop-mark crop-tr" aria-hidden="true"></span>
      <span class="crop-mark crop-bl" aria-hidden="true"></span>
      <span class="crop-mark crop-br" aria-hidden="true"></span>
      <div class="artwork-viewport">
        <div class="artwork-stage${interactive ? ' interactive' : ''}${showPins ? '' : ' pins-hidden'}" style="--stage-zoom:${zoom * 100}%">
          <img class="artwork-img" src="${escapeHtml(activePage.image_path)}" alt="${escapeHtml(activePage.label)} - Bản ${version.version_number}" draggable="false" />
          ${watermarkHtml}
          ${pinsHtml}
          ${draftHtml}
        </div>
      </div>
    </div>
  `;

  const nextViewport = stageEl.querySelector('.artwork-viewport');
  if (nextViewport && (prevScrollLeft || prevScrollTop)) {
    nextViewport.scrollLeft = prevScrollLeft;
    nextViewport.scrollTop = prevScrollTop;
  }

  if (watermarkText) {
    stageEl.querySelector('.artwork-stage')?.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  stageEl.querySelectorAll('[data-page-id]').forEach((btn) => {
    btn.addEventListener('click', () => onSelectPage?.(btn.dataset.pageId));
  });

  stageEl.querySelectorAll('[data-zoom]').forEach((btn) => {
    btn.addEventListener('click', () => onChangeZoom?.(Number(btn.dataset.zoom)));
  });

  stageEl.querySelector('[data-toggle-pins]')?.addEventListener('click', (e) => {
    if (typeof onTogglePins === 'function') {
      onTogglePins();
      return;
    }
    const artStage = stageEl.querySelector('.artwork-stage');
    const hidden = artStage?.classList.toggle('pins-hidden');
    e.currentTarget.classList.toggle('active', Boolean(hidden));
    e.currentTarget.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    e.currentTarget.textContent = hidden ? `Hiện ghim (${pageAnns.length})` : `Ẩn ghim (${pageAnns.length})`;
  });

  stageEl.querySelectorAll('[data-pin-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelectPin?.(btn.dataset.pinId);
    });
  });

  if (interactive) {
    const img = stageEl.querySelector('.artwork-img');
    let downPos = null;
    img?.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
    });
    img?.addEventListener('click', (e) => {
      if (downPos) {
        const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
        if (dist > 10) return;
      }
      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPercent = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
      const yPercent = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
      onClickStage({ xPercent, yPercent, pageId: activePage.id });
    });
  }

  return { activePage, pageAnns };
}
