import {
  VIETQR_BANKS,
  apiFetch,
  bankNameByBin,
  buildVietQrUrl,
  closeModal,
  escapeHtml,
  formatDateTime,
  formatVnd,
  initModalCloseButtons,
  initPasswordToggles,
  openModal,
  showToast,
} from './common.js?v=15';

const state = {
  authenticated: false,
  data: null,
  activeTab: 'upgrades',
  wsFilter: 'all',
  search: '',
  pendingAction: null,
};

const els = {
  loginBox: document.getElementById('admin-login-box'),
  dashboard: document.getElementById('admin-dashboard'),
  logoutBtn: document.getElementById('btn-admin-logout'),
  refreshBtn: document.getElementById('btn-admin-refresh'),
  upgradeList: document.getElementById('adm-upgrade-list'),
  txList: document.getElementById('adm-tx-list'),
  wsList: document.getElementById('adm-ws-list'),
  opsBox: document.getElementById('adm-ops-box'),
  bankSelect: document.getElementById('adm-bank-bin'),
};

initModalCloseButtons();
initPasswordToggles();

els.bankSelect.innerHTML =
  '<option value="">-- Chưa cấu hình STK công ty --</option>' +
  VIETQR_BANKS.map((b) => `<option value="${escapeHtml(b.bin)}">${escapeHtml(b.name)}</option>`).join('');

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

function switchAdminTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('[data-adm-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.admTab === tabName);
  });
  document.getElementById('adm-tab-upgrades')?.classList.toggle('is-hidden', tabName !== 'upgrades');
  document.getElementById('adm-tab-workspaces')?.classList.toggle('is-hidden', tabName !== 'workspaces');
  document.getElementById('adm-tab-settings')?.classList.toggle('is-hidden', tabName !== 'settings');
}

document.querySelectorAll('[data-adm-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchAdminTab(btn.dataset.admTab));
});

function renderAdminQrPreview() {
  const wrap = document.getElementById('adm-qr-preview');
  if (!wrap) return;
  const bin = document.getElementById('adm-bank-bin')?.value || '';
  const acc = document.getElementById('adm-bank-account')?.value.trim() || '';
  const owner = document.getElementById('adm-bank-owner')?.value.trim() || 'CHOTMAU';
  const amount = Number(document.getElementById('adm-price-1m')?.value || 99000);

  if (!bin || !acc) {
    wrap.innerHTML = '<span class="text-xs">Chưa cấu hình STK nhận tiền Pro. Điền Ngân hàng + Số tài khoản ở trên để xem trước mã VietQR.</span>';
    return;
  }
  const qrUrl = buildVietQrUrl({
    bankBin: bin,
    accountNo: acc,
    accountName: owner,
    amount,
    info: 'CHOTMAU DEMO 1M',
  });
  wrap.innerHTML = `
    <img src="${escapeHtml(qrUrl)}" alt="Xem trước VietQR thu phí Pro" class="qr-frame" style="width:88px; height:88px; padding:4px;" />
    <div class="text-xs">
      <div><strong>Xem trước mã VietQR thu Gói Pro (1 tháng)</strong></div>
      <div>Ngân hàng: <strong>${escapeHtml(bankNameByBin(bin))}</strong> • STK: <strong class="mono">${escapeHtml(acc)}</strong></div>
      <div>Chủ TK: <strong>${escapeHtml(owner)}</strong> • Số tiền mẫu: <strong class="mono">${formatVnd(amount)}</strong></div>
    </div>
  `;
}

['adm-bank-bin', 'adm-bank-account', 'adm-bank-owner', 'adm-price-1m'].forEach((id) => {
  document.getElementById(id)?.addEventListener('input', renderAdminQrPreview);
  document.getElementById(id)?.addEventListener('change', renderAdminQrPreview);
});

function openAdminConfirm(title, desc, handler, payment = false) {
  document.getElementById('adm-reference-field').hidden = !payment;
  const input = document.getElementById('adm-bank-reference');
  input.value = '';
  input.required = payment;
  const ok = document.getElementById('btn-adm-confirm-ok');
  ok.classList.toggle('btn-danger', !payment);
  ok.classList.toggle('btn-success', payment);
  ok.textContent = payment ? 'Đã nhận tiền · Kích hoạt Pro' : 'Xác nhận';
  state.pendingAction = handler;
  document.getElementById('adm-confirm-title').textContent = title;
  document.getElementById('adm-confirm-desc').textContent = desc;
  openModal('modal-adm-confirm');
}

document.getElementById('btn-adm-confirm-ok')?.addEventListener('click', async (e) => {
  const fn = state.pendingAction;
  if (!fn) return;
  const input = document.getElementById('adm-bank-reference');
  input.value = input.value.trim();
  if (input.required && !input.reportValidity()) return;
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Đang thực hiện...';
  try {
    await fn();
    closeModal('modal-adm-confirm');
  } finally {
    state.pendingAction = null;
    btn.disabled = false;
    btn.textContent = 'Xác nhận';
  }
});

async function checkAuthAndLoad() {
  const { authenticated, configured } = await apiFetch('/api/admin/me');
  state.authenticated = Boolean(authenticated);
  document.getElementById('admin-setup').hidden = configured;
  document.getElementById('form-admin-login').hidden = !configured;
  els.loginBox.style.display = state.authenticated ? 'none' : 'block';
  els.dashboard.style.display = state.authenticated ? 'block' : 'none';
  els.logoutBtn.style.display = state.authenticated ? 'inline-flex' : 'none';
  els.refreshBtn.style.display = state.authenticated ? 'inline-flex' : 'none';

  if (state.authenticated) {
    await loadDashboard();
  }
}

async function loadDashboard() {
  await loadAdminSessions();
  state.data = await apiFetch('/api/admin/dashboard');
  const { stats, settings } = state.data;

  document.getElementById('adm-stat-ws').textContent = String(stats.totalWorkspaces);
  document.getElementById('adm-stat-pro').textContent = String(stats.proWorkspaces);
  document.getElementById('adm-stat-pending').textContent = `${stats.pendingUpgrades} chờ duyệt Pro`;
  document.getElementById('adm-stat-expiring').textContent = `${stats.expiringPro || 0} sắp hết hạn (≤7d)`;
  document.getElementById('adm-stat-rev').textContent = formatVnd(stats.monthlyRevenue || 0);
  document.getElementById('adm-stat-total-rev').textContent = `Lũy kế: ${formatVnd(stats.totalRevenue || 0)}`;
  document.getElementById('adm-stat-storage').textContent = `${stats.totalProjects} đơn • ${formatBytes(stats.storageBytes)}`;
  document.getElementById('adm-stat-orphans').textContent = `${stats.orphanCount || 0} file thừa (${formatBytes(stats.orphanBytes || 0)})`;

  document.getElementById('adm-bank-bin').value = settings.billing_bank_bin || '';
  document.getElementById('adm-bank-account').value = settings.billing_bank_account || '';
  document.getElementById('adm-bank-owner').value = settings.billing_bank_owner || '';
  document.getElementById('adm-support-phone').value = settings.support_phone || '';
  document.getElementById('adm-price-1m').value = settings.price_1m || 99000;
  document.getElementById('adm-price-6m').value = settings.price_6m || 499000;
  document.getElementById('adm-price-1y').value = settings.price_1y || 890000;
  document.getElementById('adm-tg-token').value = settings.telegram_bot_token || '';
  document.getElementById('adm-tg-chat').value = settings.telegram_chat_id || '';

  const upgTabBtn = document.querySelector('[data-adm-tab="upgrades"]');
  if (upgTabBtn) {
    upgTabBtn.textContent = stats.pendingUpgrades > 0
      ? `1. Yêu cầu & Sổ thu Pro (${stats.pendingUpgrades})`
      : '1. Yêu cầu & Sổ thu Pro';
  }

  renderAdminQrPreview();
  renderUpgrades();
  renderBillingTransactions();
  renderWorkspaces();
  renderOpsHealth();
}

function renderUpgrades() {
  const list = state.data?.upgradeRequests || [];
  if (list.length === 0) {
    els.upgradeList.innerHTML = '<div class="empty-state">Chưa có yêu cầu nâng cấp Pro nào.</div>';
    return;
  }

  els.upgradeList.innerHTML = list
    .map((r) => {
      const badgeCls =
        r.status === 'approved' ? 'badge-approved' : r.status === 'rejected' ? 'badge-cancelled' : 'badge-changes';
      const statusTxt = r.status === 'approved' ? 'Đã kích hoạt' : r.status === 'rejected' ? 'Đã từ chối' : 'Chờ xử lý';
      const termTag = r.term ? `<span class="badge badge-locked mono">${escapeHtml(r.term.toUpperCase())}${r.amount > 0 ? ` • ${formatVnd(r.amount)}` : ''}</span>` : '';
      const txCode = r.transfer_code || `CHOTMAU ${(r.workspace_slug || '').toUpperCase()}`;
      const actionsHtml = r.status === 'pending'
        ? `<div class="actions-row" style="margin-top:8px;">
            <button type="button" class="btn btn-success btn-sm" data-sub-ws="${escapeHtml(r.workspace_id)}" data-request-id="${escapeHtml(r.id)}" data-sub-term="${escapeHtml(r.term)}">Đối soát và duyệt Pro</button>
            <button type="button" class="btn btn-danger btn-sm" data-reject-req="${escapeHtml(r.id)}" data-req-ws-name="${escapeHtml(r.workspace_name)}">Từ chối</button>
          </div>`
        : '';

      return `
        <div class="adm-req-card ${r.status === 'pending' ? 'is-pending' : ''}">
          <div class="adm-card-grid">
            <div>
              <div class="actions-row">
                <strong class="text-base">${escapeHtml(r.workspace_name)}</strong>
                ${termTag}
                <code class="text-xs mono">${escapeHtml(txCode)}</code>
              </div>
              <div class="text-xs text-muted" style="margin-top:4px;">
                Zalo: <strong>${escapeHtml(r.contact_phone || r.workspace_phone || '—')}</strong> • Email: ${escapeHtml(r.owner_email)} • Lúc: ${formatDateTime(r.updated_at || r.created_at)}
              </div>
              ${r.note ? `<div class="text-sm" style="margin-top:5px;">Ghi chú: "${escapeHtml(r.note)}"</div>` : ''}
            </div>
            <span class="badge ${badgeCls}">${statusTxt}</span>
          </div>
          ${actionsHtml}
        </div>
      `;
    })
    .join('');

  bindSubscriptionButtons(els.upgradeList);
  els.upgradeList.querySelectorAll('[data-reject-req]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const reqId = btn.dataset.rejectReq;
      const wsName = btn.dataset.reqWsName || 'xưởng này';
      openAdminConfirm(
        'Từ chối yêu cầu nâng cấp',
        `Xác nhận từ chối yêu cầu kích hoạt Gói Pro của "${wsName}"?`,
        async () => {
          try {
            await apiFetch(`/api/admin/upgrade-requests/${encodeURIComponent(reqId)}/reject`, {
              method: 'POST',
            });
            showToast('Đã từ chối yêu cầu', 'default');
            await loadDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      );
    });
  });
}

function renderBillingTransactions() {
  const list = state.data?.billingTransactions || [];
  if (!els.txList) return;
  if (list.length === 0) {
    els.txList.innerHTML = '<div class="empty-state">Chưa ghi nhận giao dịch gia hạn / kích hoạt Pro nào.</div>';
    return;
  }
  els.txList.innerHTML = list
    .map((t) => {
      const isFree = t.term === 'set_free';
      return `
        <div class="adm-ws-card">
          <div class="adm-card-grid">
            <div>
              <div class="actions-row">
                <strong class="text-sm">${escapeHtml(t.workspace_name)}</strong>
                <span class="badge ${isFree ? 'badge-cancelled' : 'badge-approved'} mono">
                  ${isFree ? 'Hạ về Free' : `${escapeHtml((t.term || '1m').toUpperCase())} • +${t.days}d`}
                </span>
                ${t.bank_reference ? `<span class="text-xs">Mã ngân hàng <strong class="mono">${escapeHtml(t.bank_reference)}</strong></span>` : ''}
                ${t.transfer_code ? `<code class="text-xs mono">${escapeHtml(t.transfer_code)}</code>` : ''}
              </div>
              <div class="text-xs text-muted" style="margin-top:4px;">
                ${escapeHtml(t.owner_email)} • Duyệt bởi: <strong>${escapeHtml(t.actor || 'Admin')}</strong> • ${formatDateTime(t.created_at)}
                ${t.note ? ` • "${escapeHtml(t.note)}"` : ''}
              </div>
            </div>
            <strong class="mono ${isFree ? 'text-muted' : 'text-success'}">${isFree ? '0đ' : `+${formatVnd(t.amount)}`}</strong>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderWorkspaces() {
  const q = state.search.trim().toLowerCase();
  const list = (state.data?.workspaces || []).filter((w) => {
    if (state.wsFilter === 'free' && (w.plan !== 'free' || w.plan_expired || w.is_demo || w.is_suspended)) return false;
    if (state.wsFilter === 'pro' && (w.plan !== 'pro' || w.is_suspended)) return false;
    if (state.wsFilter === 'expiring' && !w.expiring_soon) return false;
    if (state.wsFilter === 'suspended' && !w.is_suspended) return false;
    if (state.wsFilter === 'expired' && !w.plan_expired) return false;
    if (!q) return true;
    return (
      w.name.toLowerCase().includes(q)
      || w.owner_email.toLowerCase().includes(q)
      || w.slug.toLowerCase().includes(q)
      || (w.phone || '').toLowerCase().includes(q)
    );
  });

  if (list.length === 0) {
    els.wsList.innerHTML = '<div class="empty-state">Không có xưởng nào khớp bộ lọc.</div>';
    return;
  }

  els.wsList.innerHTML = list
    .map((w) => {
      const planBadge = w.is_demo
        ? '<span class="badge badge-approved">Demo (Mở)</span>'
        : w.is_suspended
          ? '<span class="badge badge-cancelled">Đang tạm khóa</span>'
          : w.plan === 'pro'
            ? `<span class="badge badge-approved">Pro${w.days_remaining ? ` • Còn ${w.days_remaining}d` : ''}</span>`
            : w.plan_expired
              ? '<span class="badge badge-changes">Pro hết hạn</span>'
              : '<span class="badge badge-pending">Free (≤5 đơn)</span>';

      const controlsHtml = w.is_demo
        ? ''
        : `<div class="actions-row" style="margin-top:8px;">
            <button type="button" class="btn btn-success btn-sm" data-sub-ws="${escapeHtml(w.id)}" data-sub-days="30" data-sub-term="1m">+30 ngày Pro</button>
            <button type="button" class="btn btn-sm" data-sub-ws="${escapeHtml(w.id)}" data-sub-days="180" data-sub-term="6m">+6 tháng</button>
            <button type="button" class="btn btn-sm" data-sub-ws="${escapeHtml(w.id)}" data-sub-days="365" data-sub-term="1y">+1 năm</button>
            ${w.raw_plan === 'pro' ? `<button type="button" class="btn btn-danger btn-sm" data-set-free="${escapeHtml(w.id)}" data-ws-name="${escapeHtml(w.name)}">Hạ về Free</button>` : ''}
            <button type="button" class="btn btn-sm ${w.is_suspended ? 'btn-primary' : 'btn-danger'}" data-suspend-ws="${escapeHtml(w.id)}" data-suspend-next="${w.is_suspended ? '0' : '1'}" data-ws-name="${escapeHtml(w.name)}">${w.is_suspended ? 'Mở khóa xưởng' : 'Tạm khóa'}</button>
          </div>`;

      return `
        <div class="adm-ws-card">
          <div class="adm-card-grid">
            <div>
              <div class="actions-row">
                <strong class="text-base">${escapeHtml(w.name)}</strong>
                <span class="text-xs text-muted">(${escapeHtml(w.slug)})</span>
              </div>
              <div class="text-xs text-muted" style="margin-top:4px;">
                Email: <strong>${escapeHtml(w.owner_email)}</strong> • SĐT: ${escapeHtml(w.phone || '—')} • Đơn: <strong>${w.active_projects}</strong> (${w.total_projects} tổng) • Nhân sự: ${w.active_members} • Dung lượng: <strong>${formatBytes(w.storage_bytes || 0)}</strong> • VietQR: ${w.bank_configured ? 'Đã cài' : 'Chưa'}
                ${w.plan_expires_at ? ` • Hạn Pro: <strong>${formatDateTime(w.plan_expires_at)}</strong>` : ''}
              </div>
            </div>
            ${planBadge}
          </div>
          ${controlsHtml}
        </div>
      `;
    })
    .join('');

  bindSubscriptionButtons(els.wsList);
  els.wsList.querySelectorAll('[data-set-free]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wsId = btn.dataset.setFree;
      const wsName = btn.dataset.wsName || 'xưởng này';
      openAdminConfirm(
        'Hạ xưởng về gói Free',
        `Xác nhận chuyển "${wsName}" từ Gói Pro về gói Free (giới hạn 5 đơn mới)?`,
        async () => {
          try {
            await apiFetch(`/api/admin/workspaces/${encodeURIComponent(wsId)}/subscription`, {
              method: 'POST',
              body: JSON.stringify({ action: 'set_free' }),
            });
            showToast('Đã chuyển xưởng về gói Free', 'default');
            await loadDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      );
    });
  });

  els.wsList.querySelectorAll('[data-suspend-ws]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wsId = btn.dataset.suspendWs;
      const suspend = btn.dataset.suspendNext === '1';
      const wsName = btn.dataset.wsName || 'xưởng này';
      openAdminConfirm(
        suspend ? 'Tạm khóa tài khoản xưởng' : 'Mở khóa tài khoản xưởng',
        suspend
          ? `Xưởng "${wsName}" sẽ bị ngắt toàn bộ phiên đăng nhập và chặn mở link duyệt mẫu đến khi mở khóa lại.`
          : `Cho phép "${wsName}" hoạt động trở lại bình thường?`,
        async () => {
          try {
            await apiFetch(`/api/admin/workspaces/${encodeURIComponent(wsId)}/suspend`, {
              method: 'POST',
              body: JSON.stringify({ suspended: suspend }),
            });
            showToast(suspend ? 'Đã tạm khóa xưởng' : 'Đã mở khóa xưởng', 'default');
            await loadDashboard();
          } catch (err) {
            showToast(err.message, 'error');
          }
        }
      );
    });
  });
}

function renderOpsHealth() {
  if (!els.opsBox) return;
  const h = state.data?.systemHealth;
  if (!h) {
    els.opsBox.innerHTML = '<div class="empty-state">Không có dữ liệu hệ thống.</div>';
    return;
  }

  const backupsHtml = (h.backups || []).length === 0
    ? '<div class="text-xs text-muted">Chưa có bản sao lưu nào trong <code>DATA_DIR/backups</code>. Hãy bấm <strong>Chạy Backup ngay</strong>.</div>'
    : (h.backups || [])
        .map(
          (b) => `
            <div class="copy-row" style="margin-bottom:0;">
              <div>
                <strong class="mono text-xs">${escapeHtml(b.name)}</strong>
                <span class="text-xs text-muted"> • ${formatDateTime(b.created_at)}</span>
              </div>
              <span class="badge badge-locked mono">${formatBytes(b.sizeBytes)}</span>
            </div>
          `
        )
        .join('');

  const disk = h.disk;
  const diskLow = disk && Number.isFinite(disk.freePct) && disk.freePct < 15;
  const diskLabel = disk
    ? `${formatBytes(disk.freeBytes)} (${disk.freePct}%)`
    : 'Không xác định';

  els.opsBox.innerHTML = `
    <div class="summary-strip" style="margin-bottom:12px;">
      <div class="summary-strip-item">
        <span>Database SQLite (+WAL)</span>
        <strong class="mono">${formatBytes(h.dbBytes)}</strong>
      </div>
      <div class="summary-strip-item">
        <span>Thư mục ảnh Uploads</span>
        <strong class="mono">${h.fileCount} file • ${formatBytes(h.uploadsBytes)}</strong>
      </div>
      <div class="summary-strip-item">
        <span>File mồ côi chưa gắn đơn</span>
        <strong class="mono">${h.orphanCount} file • ${formatBytes(h.orphanBytes)}</strong>
      </div>
      <div class="summary-strip-item">
        <span>Ổ đĩa trống &amp; Proxy</span>
        <strong class="mono">${escapeHtml(diskLabel)} • ${h.trustProxyEnabled ? 'PROXY=1' : 'Direct'}</strong>
      </div>
    </div>
    ${
      diskLow
        ? `<div class="callout callout-warn text-xs" style="margin-bottom:12px;">Cảnh báo dung lượng: Ổ đĩa chỉ còn ${disk.freePct}% (${formatBytes(disk.freeBytes)}). Cần dọn file mồ côi hoặc mở rộng ổ đĩa VPS ngay.</div>`
        : ''
    }
    ${
      !h.trustProxyEnabled
        ? '<div class="callout callout-warn text-xs" style="margin-bottom:12px;">Lưu ý triển khai HTTPS/VPS sau Nginx hoặc Caddy: hãy đặt biến môi trường <code>TRUST_PROXY=1</code> để chặn brute-force theo đúng IP khách thay vì IP proxy.</div>'
        : ''
    }
    <div class="kicker-label" style="margin-bottom:6px;">Các bản sao lưu gần nhất (tự động giữ tối đa 5 bản)</div>
    <div class="log-list">${backupsHtml}</div>
  `;
}

function bindSubscriptionButtons(root) {
  root.querySelectorAll('[data-sub-ws]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ws = state.data.workspaces.find(w => w.id === btn.dataset.subWs);
      const req = state.data.upgradeRequests.find(r => r.workspace_id === btn.dataset.subWs && r.status === 'pending');
      if (req && btn.dataset.requestId !== req.id) {
        showToast('Xưởng có yêu cầu chờ duyệt. Hãy đối soát trong mục yêu cầu nâng cấp.', 'error');
        return;
      }
      const term = btn.dataset.subTerm;
      const days = { '1m': 30, '6m': 180, '1y': 365 }[term];
      const amount = req?.amount ?? state.data.settings[`price_${term}`];
      const name = req?.workspace_name || ws?.name;
      openAdminConfirm('Đối soát khoản thu Pro',
        `Xưởng ${name} · ${days} ngày · ${formatVnd(amount)}. ${req ? 'Nội dung chuyển khoản: ' + req.transfer_code + '. ' : ''}Kiểm tra số tiền trên sao kê trước khi ghi sổ.`,
        async () => {
          try {
            await apiFetch(`/api/admin/workspaces/${encodeURIComponent(btn.dataset.subWs)}/subscription`, {
              method: 'POST',
              body: JSON.stringify({ action: 'activate_pro', days, term, amount: Number(amount),
                requestId: req?.id ?? null, bankReference: document.getElementById('adm-bank-reference').value }),
            });
            showToast(`Đã ghi nhận ${formatVnd(amount)} và cộng ${days} ngày Pro cho ${name}.`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
          await loadDashboard();
        }, true);
    });
  });
}

let enrollmentToken = '';
const loginForm = document.getElementById('form-admin-login');
document.getElementById('admin-setup').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const result = await apiFetch('/api/admin/setup', { method: 'POST', body: JSON.stringify({ key: form.elements.key.value }) });
    enrollmentToken = result.token;
    form.reset();
    form.hidden = true;
    loginForm.hidden = false;
    loginForm.elements.password.minLength = 12;
    loginForm.elements.password.autocomplete = 'new-password';
    document.getElementById('admin-enroll-help').hidden = false;
    document.getElementById('admin-seed').textContent = result.secret;
    document.getElementById('btn-admin-login').textContent = 'Tạo tài khoản quản trị';
    loginForm.elements.username.focus();
  } catch (error) { showToast(error.message, 'error'); }
});
loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = document.getElementById('btn-admin-login');
  button.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(loginForm));
    const endpoint = enrollmentToken ? '/api/admin/enroll' : '/api/admin/login';
    const result = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify({ ...body, token: enrollmentToken }) });
    loginForm.reset();
    if (result.recovery) {
      enrollmentToken = '';
      document.getElementById('admin-seed').textContent = '';
      document.getElementById('admin-enroll-help').hidden = true;
      loginForm.hidden = true;
      loginForm.elements.password.autocomplete = 'current-password';
      button.textContent = 'Đăng nhập';
      document.getElementById('admin-recovery-codes').textContent = result.recovery.join('\n');
      document.getElementById('admin-recovery').hidden = false;
    } else await checkAuthAndLoad();
  } catch (error) { showToast(error.message, 'error'); }
  finally { button.disabled = false; }
});
document.getElementById('admin-recovery-done').addEventListener('click', async () => {
  document.getElementById('admin-recovery-codes').textContent = '';
  document.getElementById('admin-recovery').hidden = true;
  await checkAuthAndLoad();
});

async function loadAdminSessions() {
  const { sessions, current } = await apiFetch('/api/admin/sessions');
  const list = document.getElementById('admin-sessions');
  list.innerHTML = sessions.map(s => `<div class="field"><strong>${s.id === current ? 'Phiên hiện tại' : 'Thiết bị khác'}</strong>
    <small>${escapeHtml(s.device)} · Đăng nhập ${escapeHtml(new Date(s.created).toLocaleString('vi-VN'))}</small>
    <button class="btn btn-sm" data-revoke="${escapeHtml(s.id)}">Thu hồi phiên</button></div>`).join('');
}
document.getElementById('admin-sessions').addEventListener('click', event => {
  const id = event.target.closest('[data-revoke]')?.dataset.revoke;
  if (id) openAdminConfirm('Thu hồi phiên', 'Thiết bị này sẽ phải đăng nhập lại.', async () => {
    try {
      await apiFetch('/api/admin/sessions', { method: 'DELETE', body: JSON.stringify({ id }) });
      await checkAuthAndLoad();
    } catch (error) { showToast(error.message, 'error'); }
  });
});

els.logoutBtn.addEventListener('click', async () => {
  await apiFetch('/api/admin/logout', { method: 'POST' });
  showToast('Đã đăng xuất Admin', 'default');
  await checkAuthAndLoad();
});

els.refreshBtn.addEventListener('click', () => loadDashboard());

document.getElementById('btn-adm-backup')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Đang sao lưu...';
  try {
    const { backup } = await apiFetch('/api/admin/backup', { method: 'POST' });
    showToast(`Đã sao lưu thành công (${formatBytes(backup.sizeBytes)})!`, 'success');
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Chạy Backup ngay';
  }
});

document.getElementById('btn-adm-cleanup')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = 'Đang dọn...';
  try {
    const res = await apiFetch('/api/admin/cleanup-orphans', { method: 'POST' });
    showToast(`Đã dọn ${res.removedCount} file thừa (${formatBytes(res.freedBytes)})`, 'success');
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Dọn file thừa';
  }
});

document.getElementById('adm-ws-search')?.addEventListener('input', (e) => {
  state.search = e.target.value;
  renderWorkspaces();
});

document.querySelectorAll('[data-adm-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-adm-filter]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.wsFilter = btn.dataset.admFilter;
    renderWorkspaces();
  });
});

document.getElementById('btn-clear-ws-search')?.addEventListener('click', () => {
  state.search = '';
  state.wsFilter = 'all';
  const searchEl = document.getElementById('adm-ws-search');
  if (searchEl) searchEl.value = '';
  document.querySelectorAll('[data-adm-filter]').forEach((b) => {
    b.classList.toggle('active', b.dataset.admFilter === 'all');
  });
  renderWorkspaces();
});

document.getElementById('form-admin-settings').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-adm-settings');
  if (btn) btn.disabled = true;
  try {
    await apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        billing_bank_bin: document.getElementById('adm-bank-bin').value,
        billing_bank_account: document.getElementById('adm-bank-account').value,
        billing_bank_owner: document.getElementById('adm-bank-owner').value,
        support_phone: document.getElementById('adm-support-phone').value,
        price_1m: Number(document.getElementById('adm-price-1m').value || 99000),
        price_6m: Number(document.getElementById('adm-price-6m').value || 499000),
        price_1y: Number(document.getElementById('adm-price-1y').value || 890000),
        telegram_bot_token: document.getElementById('adm-tg-token').value,
        telegram_chat_id: document.getElementById('adm-tg-chat').value,
      }),
    });
    showToast('Đã lưu cài đặt ngân hàng Pro & Telegram!', 'success');
    await loadDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
});

document.getElementById('btn-test-tg').addEventListener('click', async () => {
  try {
    const res = await apiFetch('/api/admin/telegram/test', { method: 'POST' });
    if (res.sent) {
      showToast('Đã gửi tin nhắn test Telegram thành công!', 'success');
    } else {
      showToast(res.reason || 'Chưa gửi được Telegram', 'error');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
});

checkAuthAndLoad().catch((err) => showToast(err.message, 'error'));
