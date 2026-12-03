import { useRef } from 'react';
import { apiFetch, closeModal, showToast } from '/js/common.js?v=15';

export function useReviewForms({
  shareToken,
  versionId,
  pageId,
  draftPin,
  clearDraft,
  loadProject,
  setProject,
}) {
  const signed = useRef(false);
  function initSignaturePad() {
    let drawing = false;
    let lastSigPos = null;
    let sigStrokeLen = 0;
    const canvas = document.getElementById('sig-canvas');
    if (!canvas) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const measuredWidth = canvas.clientWidth || Math.floor(canvas.getBoundingClientRect().width) || 320;
    canvas.width = Math.max(measuredWidth, 240) * ratio;
    canvas.height = 130 * ratio;
    const sigCtx = canvas.getContext('2d');
    sigCtx.scale(ratio, ratio);
    sigCtx.lineWidth = 2.4;
    sigCtx.lineCap = 'round';
    sigCtx.lineJoin = 'round';
    sigCtx.strokeStyle = '#0f172a';
    signed.current = false;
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
        signed.current = true;
        const errEl = document.getElementById('sig-error');
        if (errEl) errEl.style.display = 'none';
      }
      sigCtx.lineTo(p.x, p.y);
      sigCtx.stroke();
    };

    canvas.onpointerup = () => {
      drawing = false;
      lastSigPos = null;
    };
    canvas.onpointercancel = () => {
      drawing = false;
      lastSigPos = null;
    };
  }

  async function submitPin(e) {
    e.preventDefault();
    if (!draftPin || !versionId) return;
    const btn = document.getElementById('btn-submit-pin');
    btn.disabled = true;

    try {
      const authorName = document.getElementById('pin-author').value.trim();
      const content = document.getElementById('pin-content').value.trim();
      localStorage.setItem('chotmau_client_name', authorName);

      await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/annotations`, {
        method: 'POST',
        body: JSON.stringify({
          versionId: versionId,
          pageId: draftPin.pageId || pageId,
          xPercent: draftPin.xPercent,
          yPercent: draftPin.yPercent,
          authorName,
          content,
        }),
      });
      clearDraft();
      closeModal('modal-add-pin');
      showToast('Đã gửi góp ý chỉnh sửa cho xưởng!', 'success');
      await loadProject();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  async function submitApproval(e) {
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
    if (!signed.current) {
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
          versionId: versionId,
          approverName,
          approverPhone,
          note,
          signatureData,
        }),
      });
      setProject(project);
      closeModal('modal-approve');
      showToast('Đã chốt duyệt mẫu thành công!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  async function submitDeposit(e) {
    e.preventDefault();
    const btn = document.getElementById('btn-submit-report-dep');
    btn.disabled = true;
    try {
      const { project } = await apiFetch(`/api/share/${encodeURIComponent(shareToken)}/report-deposit`, {
        method: 'POST',
        body: JSON.stringify({ note: document.getElementById('dep-note').value }),
      });
      setProject(project);
      closeModal('modal-report-deposit');
      showToast('Đã báo chuyển khoản cho xưởng!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  return { submitPin, submitApproval, submitDeposit, clearSignature: initSignaturePad };
}
