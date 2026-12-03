import { useRef, useState } from 'react';
import { apiFetch, showToast } from './common.js';
import { closeModal } from '../studio/dialogs.jsx';

export function useReviewForms({
  shareToken,
  versionId,
  pageId,
  draftPin,
  clearDraft,
  loadProject,
  setProject,
}) {
  const canvas = useRef(null);
  const stroke = useRef({ last: null, length: 0 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const submitting = useRef(false);
  function clearSignature() {
    const el = canvas.current;
    if (!el) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    el.width = Math.max(el.clientWidth || 320, 240) * ratio;
    el.height = 130 * ratio;
    const ctx = el.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    stroke.current = { last: null, length: 0 };
    setError((e) => (e === 'signature' ? '' : e));
  }
  function point(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }
  const signatureProps = {
    ref: canvas,
    onPointerDown(event) {
      event.currentTarget.setPointerCapture(event.pointerId);
      const p = point(event);
      stroke.current.last = p;
      const ctx = canvas.current.getContext('2d');
      ctx.beginPath();
      ctx.moveTo(...p);
    },
    onPointerMove(event) {
      const pen = stroke.current;
      if (!pen.last) return;
      const p = point(event);
      pen.length += Math.hypot(p[0] - pen.last[0], p[1] - pen.last[1]);
      pen.last = p;
      const ctx = canvas.current.getContext('2d');
      ctx.lineTo(...p);
      ctx.stroke();
      if (pen.length >= 8 && error === 'signature') setError('');
    },
    onPointerUp() {
      stroke.current.last = null;
    },
    onPointerCancel() {
      stroke.current.last = null;
    },
  };
  async function save(modal, path, payload, success) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(modal);
    try {
      const result = await apiFetch('/api/share/' + encodeURIComponent(shareToken) + '/' + path, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (result.project) setProject(result.project);
      closeModal(modal);
      showToast(success, 'success');
      if (path === 'annotations') {
        clearDraft();
        await loadProject();
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitting.current = false;
      setBusy('');
    }
  }
  function submitPin(event) {
    event.preventDefault();
    if (!draftPin || !versionId) return;
    const fields = new FormData(event.currentTarget);
    const authorName = fields.get('authorName').trim();
    localStorage.setItem('chotmau_client_name', authorName);
    return save(
      'modal-add-pin',
      'annotations',
      {
        versionId,
        pageId: draftPin.pageId || pageId,
        xPercent: draftPin.xPercent,
        yPercent: draftPin.yPercent,
        authorName,
        content: fields.get('content').trim(),
      },
      'Đã gửi góp ý chỉnh sửa cho xưởng!',
    );
  }
  function submitApproval(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.getAll('prepress').length !== 3) {
      setError('checklist');
      showToast('Vui lòng đánh dấu đủ 3 mục kiểm tra', 'error');
      return;
    }
    const approverName = fields.get('approverName').trim();
    if (!approverName) {
      setError('');
      form.elements.namedItem('approverName').focus();
      showToast('Vui lòng nhập họ tên người xác nhận chốt mẫu', 'error');
      return;
    }
    if (stroke.current.length < 8) {
      setError('signature');
      showToast('Vui lòng vẽ chữ ký tay xác nhận', 'error');
      return;
    }
    setError('');
    localStorage.setItem('chotmau_client_name', approverName);
    return save(
      'modal-approve',
      'approve',
      {
        versionId,
        approverName,
        approverPhone: fields.get('approverPhone').trim(),
        note: fields.get('note').trim(),
        signatureData: canvas.current.toDataURL('image/png'),
      },
      'Đã chốt duyệt mẫu thành công!',
    );
  }
  function submitDeposit(event) {
    event.preventDefault();
    return save(
      'modal-report-deposit',
      'report-deposit',
      { note: new FormData(event.currentTarget).get('note') },
      'Đã báo chuyển khoản cho xưởng!',
    );
  }
  return {
    submitPin,
    submitApproval,
    submitDeposit,
    clearSignature,
    signatureProps,
    error,
    busy,
    resetErrors: () => setError(''),
  };
}
