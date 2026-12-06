import { createPortal } from 'react-dom';
import React, { useEffect, useRef, useState } from 'react';
import type { DesignPage } from './review-model';

export function ReviewPreview({page, tea, watermark}: {page: DesignPage; tea: boolean; watermark: string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{x: number; angle: number} | null>(null);
  const [angle, setAngle] = useState(-24);
  const round = page.id === 'pg_demo1_v2_2';
  const [open, setOpen] = useState(false);
  const [rendered, setRendered] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const artwork = useRef<HTMLImageElement>(null);
  const scene = useRef<ReturnType<typeof import('./landing-render').mountProofScene> | null>(null);
  const currentAngle = useRef(angle);
  const kind = tea ? 'tea' : round ? 'round' : 'sign';
  useEffect(() => {
    currentAngle.current = angle;
    scene.current?.rotate(angle);
  }, [angle]);
  useEffect(() => {
    if (!open || !host.current || !artwork.current) return;
    const container = host.current, image = artwork.current;
    let cancelled = false;
    function release() {
      cancelled = true;
      scene.current?.dispose();
      scene.current = null;
      setRendered(false);
    }
    container.addEventListener('webglcontextlost', release, true);
    Promise.all([import('./landing-render'), image.decode()]).then(([module]) => {
      if (cancelled) return;
      scene.current = module.mountProofScene(container, image, kind, watermark);
      scene.current.rotate(currentAngle.current);
      setRendered(true);
    }).catch(() => setRendered(false));
    return () => {
      container.removeEventListener('webglcontextlost', release, true);
      release();
    };
  }, [open, page.image_path, kind, watermark]);
  const turn = (value: number) => setAngle(Math.max(-75, Math.min(75, value)));
  return <>
    <button type="button" className="btn btn-sm proof-3d-btn" onClick={() => {
      setAngle(-24);
      dialog.current?.showModal();
      setOpen(true);
    }}>Xem 3D</button>
    {createPortal(<dialog
      ref={dialog}
      onClose={() => setOpen(false)}
      className="proof-preview-dialog"
      aria-label={'Xem 3D · ' + page.label}
      {...({ closedby: 'any' } as Record<string, string>)}
      onClick={e => {
        if ('closedBy' in HTMLDialogElement.prototype || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          e.currentTarget.close();
        }
      }}
    >
      <div className="row-between"><strong>{page.label} · 3D</strong>
        <button autoFocus type="button" className="btn btn-sm" onClick={() => dialog.current?.close()}>Đóng</button>
      </div>
      <div className={'proof-preview-stage ' + (tea ? 'tea' : round ? 'round' : 'sign')}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = {x:e.clientX, angle}; }}
        onPointerMove={e => { if (drag.current) turn(drag.current.angle + (e.clientX-drag.current.x)*0.6); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div ref={host} className="proof-preview-webgl" />
        <div aria-hidden={rendered} className="proof-preview-object" style={{visibility: rendered ? 'hidden' : 'visible', transform: 'rotateX(5deg) rotateY('+angle+'deg)'}}>
          <div className="proof-preview-edge" />
          {round && Array.from({length: 8}, (_,i) => <div key={i} className="proof-preview-rim" style={{transform:'translateZ(-'+(i+1)+'px)'}} />)}
          <div className="proof-preview-face"><img ref={artwork} src={page.image_path} alt={page.label} fetchPriority="low" draggable={false} />
            {watermark && <span>{watermark}</span>}
          </div>
        </div>
      </div>
      <label>Góc xoay <input aria-label="Góc xoay" type="range" min="-75" max="75" value={angle} onChange={e => turn(Number(e.target.value))} /></label>
    </dialog>, document.body)}
  </>;
}
