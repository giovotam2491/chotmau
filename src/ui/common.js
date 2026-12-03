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
    pdfjsPromise = import('./pdf.js').then((lib) => {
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

export function showToast(message, type = 'default') {
  return import('./toasts.jsx').then(({ notify }) => notify(message, type));
}

/* Lucian UX/UI Prompt #008 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#008 */
function markCopyButtonSuccess(btn) {
  if (!btn || !(btn instanceof HTMLElement)) return;
  clearTimeout(Number(btn.dataset.copyTimer || 0));
  btn.classList.add('u008-copied');
  const tid = setTimeout(() => {
    if (!btn.isConnected) return;
    btn.classList.remove('u008-copied');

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
