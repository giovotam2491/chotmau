// Lucian UX/UI Prompt #432 · MIT License (c) 2026 Seokwoooo
import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from './interactions.tsx';

const colors: Record<string,string> = { pdf: '#DC2626', png: '#0F62FE', jpg: '#0284C7', jpeg: '#0284C7', webp: '#059669', svg: '#D97706' };

export function UploadDropzone({ id, version = false, required = version, onChange }: {id: string; version?: boolean; required?: boolean; onChange: React.ChangeEventHandler<HTMLInputElement>}) {
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [drag, setDrag] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [done, setDone] = useState(false);
  const first = files[0];
  const ext = first?.name.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || 'file';
  useEffect(() => {
    const form = input.current?.form;
    function reset() {
      depth.current = 0;
      setDrag(false);
      setDone(false);
      setFiles([]);
    }
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => setDone(true), reducedMotion() ? 20 : 220);
    return () => clearTimeout(timer);
  }, [files]);
  function change(event: React.ChangeEvent<HTMLInputElement>) {
    setFiles(Array.from(event.currentTarget.files || []));
    setDone(false);
    setDrag(false);
    onChange(event);
  }
  function drop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    depth.current = 0;
    setDrag(false);
    if (!input.current || !event.dataTransfer.files.length) return;
    input.current.files = event.dataTransfer.files;
    input.current.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return <div className={'u432' + (drag ? ' is-drag' : '') + (first ? ' is-up' : '') + (done ? ' is-done' : '')}>
    <div className="u432-dz" tabIndex={0} role="button" aria-label={'Kéo thả hoặc chọn file thiết kế ' + (version ? 'bản mới' : 'V1')}
      onKeyDown={e => { if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) { e.preventDefault(); input.current?.click(); } }}
      onDragEnter={e => { e.preventDefault(); depth.current++; setDrag(true); }}
      onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false); }}
      onDrop={drop}>
      <input ref={input} className="u432-file" id={id} name={id} onChange={change} type="file" accept="image/*,.pdf,application/pdf" multiple required={required} tabIndex={-1} />
      <div className="u432-idle">
        <div className="u432-ar" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></div>
        <b>Kéo thả hoặc chọn ảnh / PDF {version ? 'bản mới' : 'V1'}</b>
        <b>{version ? 'Thả file để cập nhật bản mới' : 'Thả file để tải vào phiếu ngay'}</b>
        <small>{version ? 'Tối đa 20 trang/bản, ≤25MB' : 'Hỗ trợ nhiều ảnh (mặt trước/sau) hoặc PDF tối đa 20 trang, ≤25MB'}</small>
      </div>
      <div className="u432-up" aria-hidden="true">
        <div className="u432-st">
          <svg className="u432-ring" viewBox="0 0 100 100"><circle className="tk" cx="50" cy="50" r="46"/><circle className="pg" cx="50" cy="50" r="46" style={{ strokeDashoffset: done ? 0 : 289 }}/></svg>
          <svg className="u432-doc" viewBox="0 0 34 42">
            <path className="pp" d="M3 3h19l9 9v27a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>
            <path className="fd" d="M22 3v9h9z"/>
            <rect className="ln" x="7" y="18" width="16" height="2" rx="1"/>
            <rect className="ln" x="7" y="23" width="12" height="2" rx="1"/>
            <rect className="tg" x="6" y="28" width="22" height="9" rx="2" style={{ '--c': colors[ext] || '#475569' }}/>
            <text x="17" y="35" textAnchor="middle">{ext.slice(0, 4).toUpperCase()}</text>
          </svg>
          <span className="u432-ok"><svg viewBox="0 0 16 16"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg></span>
        </div>
        <p className="u432-nm">{files.length > 1 ? `${files.length} file đã chọn (${first.name}...)` : first?.name}</p>
      </div>
    </div>
  </div>;
}
