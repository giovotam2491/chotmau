import type { DraftPin, ReviewPin, ReviewProject } from './review-model';
import { useRef, useState } from 'react';
import { apiFetch, showToast } from './common.ts';
import { closeModal } from '../studio/dialogs.tsx';

export function useReviewForms({
  shareToken,
  versionId,
  pageId,
  draftPin,
  onPinSaved,
  setProject,
}: {
  shareToken: string; versionId?: string; pageId?: string; draftPin: DraftPin | null;
  onPinSaved: (pin: Omit<ReviewPin, "replies">) => void; setProject: (project: ReviewProject) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{last: [number, number] | null; length: number}>({ last: null, length: 0 });
  const [error, setError] = useState('');
  const [pinError, setPinError] = useState('');
  const [busy, setBusy] = useState('');
  const submitting = useRef(false);
  function clearSignature() {
    const el = canvas.current;
    if (!el) return;
    const ratio = Math.max(1, window.devicePixelRatio || 1);
    el.width = Math.max(el.clientWidth || 320, 240) * ratio;
    el.height = 130 * ratio;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    stroke.current = { last: null, length: 0 };
    setError((e) => (e === 'signature' ? '' : e));
  }
  function point(event: React.PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = event.currentTarget.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }
  const signatureProps = {
    ref: canvas,
    onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
      event.currentTarget.setPointerCapture(event.pointerId);
      const p = point(event);
      stroke.current.last = p;
      const ctx = event.currentTarget.getContext('2d');
      if (!ctx) return;
      ctx.beginPath();
      ctx.moveTo(...p);
    },
    onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
      const pen = stroke.current;
      if (!pen.last) return;
      const p = point(event);
      pen.length += Math.hypot(p[0] - pen.last[0], p[1] - pen.last[1]);
      pen.last = p;
      const ctx = event.currentTarget.getContext('2d');
      if (!ctx) return;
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
  async function save(modal: string, path: string, payload: object, success: string) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(modal);
    setPinError('');
    try {
      const result = await apiFetch<{project?: ReviewProject; annotation?: Omit<ReviewPin, 'replies'>}>('/api/share/' + encodeURIComponent(shareToken) + '/' + path, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (result.annotation) onPinSaved(result.annotation);
      if (result.project) setProject(result.project);
      closeModal(modal);
      showToast(success, 'success');

    } catch (err) {
      if (path === 'annotations') setPinError('Chưa xác nhận được việc gửi góp ý. Nội dung vẫn ở đây để bạn thử gửi lại.');
      else showToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      submitting.current = false;
      setBusy('');
    }
  }
  function submitPin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draftPin || !versionId) return;
    const fields = new FormData(event.currentTarget);
    const authorName = String(fields.get('authorName') || '').trim();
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
        content: String(fields.get('content') || '').trim(),
      },
      'Đã gửi góp ý chỉnh sửa cho xưởng!',
    );
  }
  function submitApproval(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.getAll('prepress').length !== 4) {
      setError('checklist');
      showToast('Vui lòng đánh dấu đủ 4 mục kiểm tra & đồng ý dữ liệu', 'error');
      return;
    }
    const approverName = String(fields.get('approverName') || '').trim();
    if (!approverName) {
      setError('');
      form.querySelector<HTMLInputElement>('[name=approverName]')?.focus();
      showToast('Vui lòng nhập họ tên người xác nhận chốt mẫu', 'error');
      return;
    }
    if (!canvas.current || stroke.current.length < 8) {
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
        approverPhone: String(fields.get('approverPhone') || '').trim(),
        note: String(fields.get('note') || '').trim(),
        signatureData: canvas.current.toDataURL('image/png'),
      },
      'Đã chốt duyệt mẫu thành công!',
    );
  }
  function submitDeposit(event: React.FormEvent<HTMLFormElement>) {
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
    pinError,
    resetErrors: () => {setError(''); setPinError('');},
  };
}
