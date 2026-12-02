import {
  apiFetch,
  bankNameByBin,
  buildVietQrUrl,
  closeModal,
  copyText,
  depositStatusMeta,
  escapeHtml,
  formatDateTime,
  formatVnd,
  iconSvg,
  initModalCloseButtons,
  openModal,
  renderArtworkPins,
  renderEmptySvgHtml,
  renderPrintNotesHtml,
  renderSpecTableHtml,
  showToast,
  statusMeta,
} from './common.js?v=15';

const shareToken = window.location.pathname.split('/').filter(Boolean).pop();

function studioInitials(name) {
  const words = String(name || 'ChốtMẫu').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }
  return (words[0] || 'CM').slice(0, 2).toUpperCase();
}

const state = {
  project: null,
  activeVersionId: null,
  activePageId: null,
  visitedPageIds: new Set(),
  highlightedPinId: null,
  draftPin: null,
  hasSignature: false,
  zoom: 1,
  showPins: true,
};

initModalCloseButtons();

async function loadProject() {
  try {
    const { project } = await apiFetch(`/api/share/${encodeURIComponent(shareToken)}`);
    state.project = project;
    if (!project.lockedByPin) {
      const latest = project.versions[project.versions.length - 1];
      if (!state.activeVersionId || !project.versions.some((v) => v.id === state.activeVersionId)) {
        state.activeVersionId = latest?.id || null;
      }
      const activeVer = project.versions.find((v) => v.id === state.activeVersionId) || latest;
      const pages = activeVer?.pages || [];
      if (!state.activePageId || !pages.some((p) => p.id === state.activePageId)) {
        state.activePageId = pages[0]?.id || null;
      }
    }
    render();
  } catch (err) {
    document.body.classList.remove('has-mobile-bar');
    document.getElementById('mobile-approve-bar')?.classList.remove('visible');
    document.getElementById('review-root').innerHTML = `
      <div class="panel panel-narrow">
        <div class="empty-state">
          <h2 style="margin-top:0; font-size:18px;">Không tìm thấy phiếu duyệt mẫu</h2>
          <p class="text-muted">${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary" id="btn-retry-load">Thử tải lại</button>
        </div>
      </div>
    `;
    document.getElementById('btn-retry-load')?.addEventListener('click', () => loadProject());
  }
}

function renderPinGate(project) {
  const ws = project.workspace || {};
  document.getElementById('rev-ws-name').textContent = ws.name || 'ChốtMẫu';
  document.getElementById('rev-ws-sub').textContent = ws.phone ? `Hotline: ${ws.phone}` : 'Phiếu duyệt mẫu được bảo vệ bằng mã PIN';
  const badge = document.getElementById('rev-status-badge');
  badge.className = 'badge badge-locked';
  badge.textContent = 'Yêu cầu mã PIN';
  document.body.classList.remove('has-mobile-bar');
  document.getElementById('mobile-approve-bar').classList.remove('visible');

  document.getElementById('review-root').innerHTML = `
    <div class="panel panel-narrow panel-ticket">
      <div class="cmyk-bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="panel-header">
        <span class="panel-title">${iconSvg('shield')} Phiếu Duyệt Mẫu Bảo Mật</span>
      </div>
      <form class="panel-body" id="form-unlock-pin">
        <p class="text-sm" style="margin-top:0;">
          Đơn hàng: <strong>${escapeHtml(project.title)}</strong>
        </p>
        <p class="text-sm text-muted">
          Xưởng đã khóa phiếu duyệt này bằng mã PIN 4 số để bảo vệ bản vẽ thiết kế. Vui lòng nhập mã PIN nhận qua Zalo.
        </p>
        <div class="field">
          <label for="unlock-pin-input">Mã PIN 4 số *</label>
          <input class="input mono" id="unlock-pin-input" maxlength="4" inputmode="numeric" pattern="\\d{4}" autocomplete="one-time-code" autofocus required placeholder="••••" style="font-size:22px; letter-spacing:0.35em; text-align:center; font-weight:800;" />
        </div>
        <div class="field-error" id="unlock-pin-error" style="display:none; margin-bottom:10px;"></div>
        <button type="submit" class="btn btn-primary btn-block" id="btn-submit-unlock">${iconSvg('lock')} Mở xem phiếu duyệt mẫu</button>
      </form>
    </div>
  `;

  const pinInput = document.getElementById('unlock-pin-input');
  setTimeout(() => pinInput?.focus(), 40);

  document.getElementById('form-unlock-pin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn-submit-unlock');
    const errEl = document.getElementById('unlock-pin-error');
    if (errEl) {
      errEl.style.display = 'none';
      errEl.textContent = '';
    }
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Đang kiểm tra mã PIN...';
    }
    try {
      await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ pin: pinInput.value.trim() }),
      });
      showToast('Đã mở khóa phiếu duyệt!', 'success');
      await loadProject();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.style.display = 'block';
      }
      showToast(err.message, 'error');
      pinInput?.focus();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `${iconSvg('lock')} Mở xem phiếu duyệt mẫu`;
      }
    }
  });
}

function render() {
  const project = state.project;
  if (!project) return;
  if (project.lockedByPin) {
    return renderPinGate(project);
  }

  const ws = project.workspace || {};
  const badgeMark = document.getElementById('rev-ws-badge');
  if (badgeMark) badgeMark.textContent = studioInitials(ws.name);
  document.getElementById('rev-ws-name').textContent = ws.name || 'ChốtMẫu';
  const telHref = ws.phone ? `tel:${ws.phone.replace(/\s+/g, '')}` : '';
  document.getElementById('rev-ws-sub').innerHTML = [
    ws.phone ? `Hotline: <a href="${escapeHtml(telHref)}" class="text-primary" style="font-weight:700;">${escapeHtml(ws.phone)}</a>` : '',
    escapeHtml(ws.tagline || ''),
  ]
    .filter(Boolean)
    .join(' • ');

  const meta = statusMeta(project.status);
  const badge = document.getElementById('rev-status-badge');
  badge.className = `badge ${meta.cls}`;
  badge.textContent = meta.label;

  const versions = project.versions || [];
  const latestVersion = versions[versions.length - 1];
  const activeVersion = versions.find((v) => v.id === state.activeVersionId) || latestVersion;
  const isLatest = activeVersion && latestVersion && activeVersion.id === latestVersion.id;
  const isApprovedOrDone = project.status === 'approved' || project.status === 'completed';
  const isClosed = isApprovedOrDone || project.status === 'cancelled';
  const canApprove = !isClosed && isLatest && !activeVersion?.is_locked;

  document.body.classList.toggle('has-mobile-bar', Boolean(canApprove));
  document.getElementById('mobile-approve-bar').classList.toggle('visible', Boolean(canApprove));

  const versionPillsHtml = versions
    .map((v) => {
      const activeCls = v.id === activeVersion?.id ? ' active' : '';
      const tag = v.id === latestVersion?.id ? ' (Mới nhất)' : v.is_locked ? ` ${iconSvg('lock')}` : '';
      return `<button type="button" class="version-pill${activeCls}" data-ver-id="${escapeHtml(v.id)}">Bản ${v.version_number}${tag}</button>`;
    })
    .join('');

  const anns = activeVersion?.annotations || [];
  const pages = activeVersion?.pages || [];
  const activePage = pages.find((p) => p.id === state.activePageId) || pages[0] || null;
  if (activePage && state.activePageId !== activePage.id) {
    state.activePageId = activePage.id;
  }
  if (activePage?.id) {
    state.visitedPageIds.add(activePage.id);
  }
  const nextPage = pages.find(page => !state.visitedPageIds.has(page.id));
  const approvalLabel = nextPage ? 'Xem mặt còn lại' : `Kiểm tra và ký Bản ${activeVersion?.version_number}`;
  document.getElementById('mobile-btn-approve').textContent = approvalLabel;
  const pageLabelById = Object.fromEntries(pages.map((p) => [p.id, p.label || `Trang ${p.page_number}`]));
  const visibleAnns =
    pages.length > 1 && activePage
      ? anns.filter((a) => !a.page_id || a.page_id === activePage.id)
      : anns;

  const renderRepliesHtml = (ann) => {
    const reps = ann.replies || [];
    if (reps.length === 0) return '';
    return `
      <div class="ann-replies">
        ${reps
          .map(
            (r) => `
              <div class="ann-reply-item">
                <strong>${escapeHtml(r.author_name)}:</strong> ${escapeHtml(r.content)}
              </div>
            `
          )
          .join('')}
      </div>
    `;
  };

  const annsHtml =
    visibleAnns.length === 0
      ? renderEmptySvgHtml('Chưa có ghi chú nào trên mặt này', 'Các góp ý của mặt này sẽ xuất hiện tại đây.')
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
            const pageTag =
              pages.length > 1 && ann.page_id && pageLabelById[ann.page_id]
                ? ` • ${escapeHtml(pageLabelById[ann.page_id])}`
                : '';
            return `
              <div class="${cls}" id="ann-card-${escapeHtml(ann.id)}" tabindex="0" role="button" aria-label="Xem ghim #${ann.pin_number} của ${escapeHtml(ann.author_name)}" data-select-ann="${escapeHtml(ann.id)}" data-ann-page="${escapeHtml(ann.page_id || '')}">
                <div class="ann-head">
                  <div class="actions-row">
                    <span class="${pinCls}">${ann.pin_number}</span>
                    <strong class="text-sm">${escapeHtml(ann.author_name)}</strong>
                  </div>
                  <span class="text-xs ${resolved ? 'text-success' : 'text-muted'}" style="font-weight:700;">
                    ${resolved ? 'Đã sửa' : 'Đang mở'}${pageTag}
                  </span>
                </div>
                <div class="text-sm">${escapeHtml(ann.content)}</div>
                ${renderRepliesHtml(ann)}
                <div class="text-xs text-muted" style="margin-top:4px;">${formatDateTime(ann.created_at)}</div>
              </div>
            `;
          })
          .join('');

  const certificateHtml = project.approval
    ? `
      <div class="cert-box" style="margin-bottom:16px;">
        <h2 class="panel-title">${escapeHtml(project.title)}</h2>
        <div class="row-between" style="margin-bottom:8px;">
          <div>
            <strong class="text-success text-base">PHIẾU XÁC NHẬN CHỐT MẪU / LỆNH SẢN XUẤT</strong>
            <span class="cert-code" style="margin-left:8px;">${escapeHtml(project.approval.verification_code)}</span>
          </div>
          <span class="ink-stamp">ĐÃ DUYỆT IN</span>
        </div>
        <div class="text-sm" style="display:grid; gap:4px;">
          <div><strong>Phiên bản đã chốt:</strong> Bản V${versions.find((v) => v.id === project.approved_version_id)?.version_number || latestVersion?.version_number || 1}</div>
          <div><strong>Người xác nhận:</strong> ${escapeHtml(project.approval.approver_name)} ${project.approval.approver_phone ? `— ${escapeHtml(project.approval.approver_phone)}` : ''}</div>
          <div><strong>Thời gian chốt:</strong> ${formatDateTime(project.approval.approved_at)}</div>
          ${project.approval.note ? `<div><strong>Ghi chú:</strong> "${escapeHtml(project.approval.note)}"</div>` : ''}
        </div>
        ${project.approval.signature_data ? `<div style="margin-top:10px;"><div class="text-xs text-muted" style="margin-bottom:4px;">Chữ ký xác nhận:</div><img class="sig-preview" src="${escapeHtml(project.approval.signature_data)}" alt="Chữ ký xác nhận" /></div>` : ''}
        <div class="actions-row no-print" style="margin-top:12px;">
          <button type="button" class="btn btn-sm" id="btn-print-cert">In / Lưu PDF phiếu này</button>
          <button type="button" class="btn btn-success btn-sm" id="btn-copy-cert">Copy xác nhận gửi Zalo</button>
        </div>
      </div>
    `
    : '';

  const transferInfo = project.approval
    ? `COC ${project.approval.verification_code}`
    : `COC ${project.share_token.toUpperCase()}`;
  const hasBank = Boolean(ws.bank_bin && ws.bank_account);
  const showDepositCard = (project.status === 'approved' || project.status === 'completed') && project.deposit_amount > 0;
  const depMeta = depositStatusMeta(project.deposit_amount, project.deposit_status);
  const qrUrl =
    showDepositCard && hasBank
      ? buildVietQrUrl({
          bankBin: ws.bank_bin,
          accountNo: ws.bank_account,
          accountName: ws.bank_owner,
          amount: project.deposit_amount,
          info: transferInfo,
        })
      : '';

  const depositStatusActionHtml =
    project.deposit_status === 'confirmed'
      ? '<div class="text-sm text-success" style="font-weight:700;">Xưởng đã xác nhận nhận tiền cọc và đưa đơn vào sản xuất.</div>'
      : project.deposit_status === 'reported_paid'
        ? '<div class="text-sm text-warning" style="font-weight:700;">Đã gửi báo chuyển khoản — đang chờ xưởng xác nhận nhận tiền.</div>'
        : '<button type="button" class="btn btn-accent btn-block" id="btn-open-report-deposit" style="margin-top:6px;">Tôi đã chuyển khoản đặt cọc</button>';

  const depositCardHtml = showDepositCard
    ? hasBank
      ? `
      <div class="deposit-card no-print">
        <div class="row-between">
          <strong class="text-base">ĐẶT CỌC SẢN XUẤT QUA VIETQR</strong>
          ${depMeta ? `<span class="badge ${depMeta.cls}">${depMeta.label}</span>` : ''}
        </div>
        <p class="text-sm">Cọc <strong>${formatVnd(project.deposit_amount)}</strong> cho đơn <strong>${escapeHtml(project.title)}</strong></p>
        <div class="deposit-grid">
          <div class="qr-frame">
            <img id="vietqr-img" src="${escapeHtml(qrUrl)}" alt="Mã VietQR đặt cọc" />
            <div id="vietqr-fallback" class="text-xs text-muted" style="display:none; padding:12px; text-align:center;">
              Không tải được ảnh QR — vui lòng dùng nút Sao chép STK & Nội dung CK bên cạnh.
            </div>
          </div>
          <div>
            <div class="copy-row">
              <div>
                <div class="text-xs text-muted">Ngân hàng</div>
                <strong>${escapeHtml(bankNameByBin(ws.bank_bin))}</strong>
              </div>
              <span class="text-sm text-muted">${escapeHtml(ws.bank_owner || ws.name)}</span>
            </div>
            <div class="copy-row">
              <div>
                <div class="text-xs text-muted">Số tài khoản</div>
                <strong class="mono">${escapeHtml(ws.bank_account)}</strong>
              </div>
              <button type="button" class="btn btn-sm" id="btn-copy-stk">Sao chép STK</button>
            </div>
            <div class="copy-row">
              <div>
                <div class="text-xs text-muted">Số tiền cần chuyển</div>
                <strong class="mono">${formatVnd(project.deposit_amount)}</strong>
              </div>
              <button type="button" class="btn btn-sm" id="btn-copy-amt">Sao chép số tiền</button>
            </div>
            <div class="copy-row">
              <div>
                <div class="text-xs text-muted">Nội dung CK bắt buộc</div>
                <strong><code class="mono">${escapeHtml(transferInfo)}</code></strong>
              </div>
              <button type="button" class="btn btn-sm" id="btn-copy-nd">Sao chép ND</button>
            </div>
            ${depositStatusActionHtml}
          </div>
        </div>
      </div>
    `
      : `
      <div class="deposit-card no-print">
        <div class="row-between" style="margin-bottom:8px;">
          <strong class="text-base">ĐẶT CỌC SẢN XUẤT</strong>
          ${depMeta ? `<span class="badge ${depMeta.cls}">${depMeta.label}</span>` : ''}
        </div>
        <p class="text-sm" style="margin:0;">
          Đơn ${escapeHtml(project.title)}. Vui lòng liên hệ Zalo xưởng ${ws.phone ? `<a href="tel:${escapeHtml(ws.phone.replace(/\s+/g, ''))}" class="text-primary" style="font-weight:800;">${escapeHtml(ws.phone)}</a>` : 'qua điện thoại'} để nhận số tài khoản chuyển cọc <strong>${formatVnd(project.deposit_amount)}</strong> (Nội dung: <code class="mono">${escapeHtml(transferInfo)}</code>).
        </p>
      </div>
    `
    : '';

  const bannerHint =
    project.status === 'cancelled'
      ? '<div class="callout callout-danger no-print text-sm" style="margin-bottom:10px;">Đơn hàng này đã bị hủy.</div>'
      : project.status === 'approved' || project.status === 'completed'
        ? '<div class="callout callout-success no-print text-sm" style="margin-bottom:10px;">Mẫu này đã được chốt duyệt để xưởng đưa vào sản xuất đúng theo mẫu.</div>'
        : !isLatest
          ? `<div class="callout callout-warn no-print row-between text-sm" style="margin-bottom:10px;">
              <span>Bạn đang xem bản cũ (Bản ${activeVersion?.version_number}, đã khóa).</span>
              <button type="button" class="btn btn-sm btn-primary" id="btn-jump-latest">Xem bản mới nhất (Bản ${latestVersion?.version_number})</button>
             </div>`
          : `<div class="canvas-hint no-print"><span>Chạm vào ảnh để ghim chỗ cần sửa.</span></div>`;

  const highlightedAnn = visibleAnns.find((a) => a.id === state.highlightedPinId) || null;
  const activePinBannerHtml = highlightedAnn
    ? `
      <div class="active-pin-banner no-print">
        <div class="row-between" style="margin-bottom:4px;">
          <strong>Ghim #${highlightedAnn.pin_number} • ${escapeHtml(highlightedAnn.author_name)}</strong>
          <span class="text-xs ${highlightedAnn.status === 'resolved' ? 'text-success' : 'text-accent'}" style="font-weight:700;">
            ${highlightedAnn.status === 'resolved' ? 'Đã sửa' : 'Đang mở'}
          </span>
        </div>
        <div class="text-sm">${escapeHtml(highlightedAnn.content)}</div>
        ${renderRepliesHtml(highlightedAnn)}
      </div>
    `
    : '';

  // Remove watermark after order is approved/completed (if no deposit) OR after deposit is confirmed
  const showWatermark = project.watermark_enabled && (
    project.deposit_amount > 0
      ? project.deposit_status !== 'confirmed' && project.status !== 'completed'
      : project.status !== 'approved' && project.status !== 'completed'
  );
  const watermarkText = showWatermark ? `MẪU DUYỆT — ${ws.name || 'CHỐTMẪU'}` : '';
  const quickSpecLine = [
    project.spec_size,
    project.spec_material,
    project.spec_quantity,
    !project.hide_price && project.total_amount > 0 ? `Tổng: ${formatVnd(project.total_amount)}` : '',
    project.deposit_amount > 0 ? `Cọc: ${formatVnd(project.deposit_amount)}` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  const isApproved = project.status === 'approved' || project.status === 'completed';
  const isConfirmedDep = project.deposit_status === 'confirmed';
  const customerStepperHtml = project.status === 'cancelled'
    ? ''
    : `
      <div class="stepper no-print" aria-label="Các bước duyệt mẫu">
        <span class="step-node ${isApproved ? 'done' : 'current'}"><span class="step-node-dot">1</span>Xem & Chạm góp ý</span>
        <span class="step-line ${isApproved ? 'done' : ''}"></span>
        <span class="step-node ${isApproved ? 'done' : ''}"><span class="step-node-dot">2</span>Kiểm lỗi & Ký chốt</span>
        ${project.deposit_amount > 0 ? `
          <span class="step-line ${isConfirmedDep ? 'done' : ''}"></span>
          <span class="step-node ${isConfirmedDep ? 'done' : isApproved ? 'current' : ''}"><span class="step-node-dot">3</span>Quét VietQR cọc</span>
        ` : ''}
      </div>
    `;

  document.getElementById('review-root').innerHTML = `
    ${isClosed ? customerStepperHtml : ''}
    ${certificateHtml}
    ${depositCardHtml}
    <div class="panel no-print" style="margin-bottom:14px;">
      <div class="panel-header" style="flex-wrap:wrap;">
        <div>
          <h1 class="panel-title" style="font-size:17px; margin:0;">${escapeHtml(project.title)}</h1>
          <div class="text-xs text-muted" style="margin-top:2px;">
            Khách hàng: <strong>${escapeHtml(project.client_name)}</strong>
          </div>

        </div>
        ${
          canApprove
            ? `<button type="button" class="btn btn-success no-print hide-mobile" id="btn-open-approve">${approvalLabel}</button>`
            : ''
        }
      </div>
      <div class="version-bar no-print">
        <div class="version-pills">${versionPillsHtml} <span class="text-xs text-muted">${pages.length} mặt</span></div>
        <div class="text-xs text-muted">
          ${activeVersion?.note ? `Ghi chú xưởng: ${escapeHtml(activeVersion.note)}` : ''}
        </div>
      </div>
    </div>

    <div class="review-layout no-print">
      <section class="panel" aria-label="Bản vẽ duyệt mẫu">
        <div class="panel-body">
          ${isClosed || !isLatest ? bannerHint : ''}
          <div id="review-artwork-stage"></div>
          ${!isClosed && isLatest ? bannerHint : ''}
          ${activePinBannerHtml}
          <details style="margin-top:12px; padding-top:10px; border-top:1px solid var(--color-border);">
            <summary class="text-xs text-primary" style="cursor:pointer; font-weight:700;">Xem đầy đủ bảng quy cách đặt làm</summary>
            <div style="margin-top:8px;">
              <p class="text-sm">${escapeHtml(quickSpecLine)}</p>
              ${renderSpecTableHtml(project, { includeInternal: false })}
            </div>
          </details>
        </div>
      </section>

      <aside class="panel no-print" aria-label="Danh sách góp ý">
        <div class="panel-header">
          <span class="panel-title">Góp ý trên mặt này (${visibleAnns.length})</span>
        </div>
        <div class="panel-body">
          <div class="ann-list">${annsHtml}</div>
          ${
            canApprove
              ? `
                <div class="hide-mobile" style="margin-top:16px; padding-top:14px; border-top:1px solid var(--color-border);">
                  <button type="button" class="btn btn-success btn-block" id="btn-aside-approve">
                    ${approvalLabel}
                  </button>
                </div>
              `
              : ''
          }
        </div>
      </aside>
    </div>
    ${renderPrintNotesHtml(project, activeVersion, {
      includeInternal: false,
      watermarkText,
      workspaceName: ws.name,
      workspacePhone: ws.phone,
    })}
  `;

  const qrImg = document.getElementById('vietqr-img');
  if (qrImg) {
    qrImg.addEventListener('error', () => {
      qrImg.style.display = 'none';
      const fb = document.getElementById('vietqr-fallback');
      if (fb) fb.style.display = 'block';
    });
  }

  const stageEl = document.getElementById('review-artwork-stage');
  renderArtworkPins({
    stageEl,
    version: activeVersion,
    activePageId: activePage?.id || null,
    visitedPageIds: state.visitedPageIds,
    onSelectPage: (pageId) => {
      state.activePageId = pageId;
      state.visitedPageIds.add(pageId);
      state.highlightedPinId = null;
      state.draftPin = null;
      render();
    },
    zoom: state.zoom,
    onChangeZoom: (z) => {
      state.zoom = z;
      render();
    },
    showPins: state.showPins,
    onTogglePins: () => {
      state.showPins = !state.showPins;
      render();
    },
    watermarkText,
    highlightedPinId: state.highlightedPinId,
    draftPin: state.draftPin,
    onSelectPin: (pinId) => {
      state.showPins = true;
      state.highlightedPinId = pinId;
      render();
      document.getElementById(`ann-card-${pinId}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },
    onClickStage:
      canApprove
        ? (coords) => {
            state.showPins = true;
            state.draftPin = { ...coords, pageId: coords.pageId || activePage?.id || null };
            render();
            const savedName = localStorage.getItem('chotmau_client_name') || project.client_name || '';
            document.getElementById('pin-author').value = savedName;
            document.getElementById('pin-content').value = '';
            openModal('modal-add-pin');
            setTimeout(() => document.getElementById('pin-content').focus(), 60);
          }
        : null,
  });

  document.querySelectorAll('[data-ver-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prevPgIdx = Math.max(0, pages.findIndex((p) => p.id === state.activePageId));
      state.activeVersionId = btn.dataset.verId;
      const ver = versions.find((v) => v.id === state.activeVersionId);
      const nextPages = ver?.pages || [];
      state.activePageId = nextPages[prevPgIdx]?.id || nextPages[0]?.id || null;
      state.highlightedPinId = null;
      state.draftPin = null;
      render();
    });
  });

  document.querySelectorAll('[data-select-ann]').forEach((card) => {
    const activateCard = () => {
      state.showPins = true;
      state.highlightedPinId = card.dataset.selectAnn;
      if (card.dataset.annPage) {
        state.activePageId = card.dataset.annPage;
      }
      render();
    };
    card.addEventListener('click', activateCard);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateCard();
      }
    });
  });

  document.getElementById('btn-jump-latest')?.addEventListener('click', () => {
    state.activeVersionId = latestVersion.id;
    state.activePageId = latestVersion?.pages?.[0]?.id || null;
    state.highlightedPinId = null;
    render();
  });

  const openApproveHandler = () => {
    if (nextPage) {
      state.activePageId = nextPage.id;
      state.highlightedPinId = null;
      state.draftPin = null;
      state.zoom = 1;
      render();
      document.getElementById('review-artwork-stage').scrollIntoView({ block: 'start' });
      return;
    }
    document.getElementById('approve-ver-label').textContent = `Bản ${activeVersion.version_number}`;
    document.getElementById('apr-name').value =
      localStorage.getItem('chotmau_client_name') || project.client_name || '';
    document.getElementById('apr-phone').value = project.client_phone || '';
    document.getElementById('apr-note').value = '';
    document.querySelectorAll('.chk-prepress').forEach((chk) => {
      chk.checked = false;
    });
    const chkErr = document.getElementById('checklist-error');
    if (chkErr) chkErr.style.display = 'none';

    const openPins = anns.filter((a) => a.status !== 'resolved').length;
    const unvisited = pages.filter((p) => !state.visitedPageIds.has(p.id)).map((p) => p.label);
    const warnings = [];
    if (unvisited.length > 0) {
      warnings.push(`Bạn chưa bấm xem: <strong>${escapeHtml(unvisited.join(', '))}</strong> — hãy kiểm tra hết các mặt trước khi chốt.`);
    }
    if (openPins > 0) {
      warnings.push(`Hiện còn <strong>${openPins}</strong> góp ý chưa đánh dấu Đã sửa trên Bản ${activeVersion.version_number}.`);
    }

    const warnEl = document.getElementById('approve-open-pins-warn');
    if (warnEl) {
      if (warnings.length > 0) {
        warnEl.style.display = 'block';
        warnEl.innerHTML = warnings.join('<br/>');
      } else {
        warnEl.style.display = 'none';
        warnEl.textContent = '';
      }
    }

    const sigErr = document.getElementById('sig-error');
    if (sigErr) sigErr.style.display = 'none';

    openModal('modal-approve');
    requestAnimationFrame(() => initSignaturePad());
  };

  document.getElementById('btn-open-approve')?.addEventListener('click', openApproveHandler);
  document.getElementById('btn-aside-approve')?.addEventListener('click', openApproveHandler);
  document.getElementById('mobile-btn-approve').onclick = openApproveHandler;
  document.getElementById('mobile-btn-comment').onclick = () => {
    document.getElementById('review-artwork-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast('Chạm trực tiếp vào vị trí trên ảnh để ghi chú chỗ cần sửa');
  };

  document.getElementById('btn-print-cert')?.addEventListener('click', () => window.print());
  document.getElementById('btn-copy-cert')?.addEventListener('click', () => {
    const a = project.approval;
    const snapTotal = a.total_amount > 0 ? a.total_amount : project.total_amount;
    const snapDep = a.deposit_amount > 0 ? a.deposit_amount : project.deposit_amount;
    const moneyParts = [];
    if (!project.hide_price && snapTotal > 0) moneyParts.push(`Tổng đơn: ${formatVnd(snapTotal)}`);
    if (snapDep > 0) moneyParts.push(`Đặt cọc: ${formatVnd(snapDep)}`);
    const verNum = versions.find((v) => v.id === project.approved_version_id)?.version_number || latestVersion?.version_number || 1;
    const text = [
      `XÁC NHẬN CHỐT MẪU [${a.verification_code}]`,
      `Đơn hàng: ${project.title} (Bản ${verNum})`,
      `Người duyệt: ${a.approver_name}`,
      ...(moneyParts.length ? [moneyParts.join(' • ')] : []),
      `Thời gian: ${formatDateTime(a.approved_at)}`,
      window.location.href,
    ].join('\n');
    copyText(text, 'Đã copy xác nhận chốt mẫu!');
  });

  document.getElementById('btn-copy-stk')?.addEventListener('click', () => {
    copyText(ws.bank_account, 'Đã sao chép số tài khoản!');
  });
  document.getElementById('btn-copy-amt')?.addEventListener('click', () => {
    copyText(String(project.deposit_amount), 'Đã sao chép số tiền cọc!');
  });
  document.getElementById('btn-copy-nd')?.addEventListener('click', () => {
    copyText(transferInfo, 'Đã sao chép nội dung chuyển khoản!');
  });
  document.getElementById('btn-open-report-deposit')?.addEventListener('click', () => {
    document.getElementById('form-report-deposit').reset();
    openModal('modal-report-deposit');
  });
}

// Signature canvas setup
let sigCtx = null;
let drawing = false;
let lastSigPos = null;
let sigStrokeLen = 0;

function initSignaturePad() {
  const canvas = document.getElementById('sig-canvas');
  if (!canvas) return;
  const ratio = Math.max(window.devicePixelRatio || 1, 1);
  const measuredWidth = canvas.clientWidth || Math.floor(canvas.getBoundingClientRect().width) || 320;
  canvas.width = Math.max(measuredWidth, 240) * ratio;
  canvas.height = 130 * ratio;
  sigCtx = canvas.getContext('2d');
  sigCtx.scale(ratio, ratio);
  sigCtx.lineWidth = 2.4;
  sigCtx.lineCap = 'round';
  sigCtx.lineJoin = 'round';
  sigCtx.strokeStyle = '#0f172a';
  state.hasSignature = false;
  sigStrokeLen = 0;
  lastSigPos = null;
  const sigErr = document.getElementById('sig-error');
  if (sigErr) sigErr.style.display = 'none';

  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  canvas.onpointerdown = (e) => {
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    const p = getPos(e);
    lastSigPos = p;
    sigCtx.beginPath();
    sigCtx.moveTo(p.x, p.y);
  };

  canvas.onpointermove = (e) => {
    if (!drawing) return;
    const p = getPos(e);
    if (lastSigPos) {
      sigStrokeLen += Math.hypot(p.x - lastSigPos.x, p.y - lastSigPos.y);
    }
    lastSigPos = p;
    if (sigStrokeLen >= 8) {
      state.hasSignature = true;
      const errEl = document.getElementById('sig-error');
      if (errEl) errEl.style.display = 'none';
    }
    sigCtx.lineTo(p.x, p.y);
    sigCtx.stroke();
  };

  canvas.onpointerup = () => { drawing = false; lastSigPos = null; };
  canvas.onpointercancel = () => { drawing = false; lastSigPos = null; };
}

document.getElementById('btn-clear-sig').addEventListener('click', () => initSignaturePad());

document.getElementById('form-add-pin').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.draftPin || !state.project) return;
  const btn = document.getElementById('btn-submit-pin');
  btn.disabled = true;

  try {
    const authorName = document.getElementById('pin-author').value.trim();
    const content = document.getElementById('pin-content').value.trim();
    localStorage.setItem('chotmau_client_name', authorName);

    await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/annotations`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: state.activeVersionId,
        pageId: state.draftPin.pageId || state.activePageId,
        xPercent: state.draftPin.xPercent,
        yPercent: state.draftPin.yPercent,
        authorName,
        content,
      }),
    });
    state.draftPin = null;
    closeModal('modal-add-pin');
    showToast('Đã gửi góp ý chỉnh sửa cho xưởng!', 'success');
    await loadProject();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('form-approve').addEventListener('submit', async (e) => {
  e.preventDefault();
  const chkErr = document.getElementById('checklist-error');
  const allChecked = Array.from(document.querySelectorAll('.chk-prepress')).every((c) => c.checked);
  if (!allChecked) {
    if (chkErr) {
      chkErr.textContent = 'Vui lòng đánh dấu xác nhận đủ 3 mục kiểm tra trước khi chốt mẫu.';
      chkErr.style.display = 'block';
    }
    showToast('Vui lòng đánh dấu đủ 3 mục kiểm tra', 'error');
    return;
  }
  if (chkErr) chkErr.style.display = 'none';

  const approverName = document.getElementById('apr-name').value.trim();
  if (!approverName) {
    showToast('Vui lòng nhập họ tên người xác nhận chốt mẫu', 'error');
    document.getElementById('apr-name').focus();
    return;
  }

  const sigErr = document.getElementById('sig-error');
  if (!state.hasSignature) {
    if (sigErr) {
      sigErr.textContent = 'Vui lòng vẽ chữ ký tay rõ nét vào khung chữ ký trước khi chốt.';
      sigErr.style.display = 'block';
    }
    showToast('Vui lòng vẽ chữ ký tay xác nhận', 'error');
    return;
  }

  const btn = document.getElementById('btn-submit-approve');
  btn.disabled = true;

  try {
    const approverPhone = document.getElementById('apr-phone').value.trim();
    const note = document.getElementById('apr-note').value.trim();
    localStorage.setItem('chotmau_client_name', approverName);

    const canvas = document.getElementById('sig-canvas');
    const signatureData = canvas.toDataURL('image/png');

    const { project } = await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        versionId: state.activeVersionId,
        approverName,
        approverPhone,
        note,
        signatureData,
      }),
    });
    state.project = project;
    closeModal('modal-approve');
    showToast('Đã chốt duyệt mẫu thành công!', 'success');
    render();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('form-report-deposit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-report-dep');
  btn.disabled = true;
  try {
    const { project } = await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/report-deposit`, {
      method: 'POST',
      body: JSON.stringify({ note: document.getElementById('dep-note').value }),
    });
    state.project = project;
    closeModal('modal-report-deposit');
    showToast('Đã báo chuyển khoản cho xưởng!', 'success');
    render();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

loadProject();
