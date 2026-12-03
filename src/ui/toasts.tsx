import { useCallback, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

const lifetime = 3600;
interface Notice { id: number; message: string; type: string }
let root: ReturnType<typeof createRoot>,
  sequence = 0,
  notices: Notice[] = [];

function dismiss(id: number) {
  notices = notices.filter((notice) => notice.id !== id);
  render();
}

/* Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo */
function Toast({ id, message, type }: Notice) {
  const element = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remaining = useRef(lifetime);
  const started = useRef(0);
  const origin = useRef<number | null>(null);
  const removed = useRef(false);
  const close = useCallback(() => {
    if (removed.current) return;
    removed.current = true;
    clearTimeout(timer.current);
    const node = element.current;
    if (!node?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dismiss(id);
      return;
    }
    node.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(10px) scale(.95)' }], {
      duration: 220,
      fill: 'forwards',
    }).onfinish = () => dismiss(id);
  }, [id]);
  const resume = useCallback(() => {
    clearTimeout(timer.current);
    started.current = Date.now();
    timer.current = setTimeout(close, remaining.current);
  }, [close]);
  useEffect(() => {
    resume();
    return () => clearTimeout(timer.current);
  }, [resume]);
  function pause() {
    clearTimeout(timer.current);
    remaining.current = Math.max(500, remaining.current - (Date.now() - started.current));
  }
  function release(event: React.PointerEvent<HTMLDivElement>) {
    if (origin.current === null) return;
    const distance = event.clientX - origin.current;
    origin.current = null;
    const node = event.currentTarget;
    node.classList.remove('is-drag');
    node.style.removeProperty('--x');
    node.style.removeProperty('opacity');
    if (Math.abs(distance) > 72) close();
  }
  const path =
    type === 'success' ? 'm6 12.5 4 4 8-9' : type === 'error' ? 'M12 7v6M12 16.5h.01' : 'M12 11v5M12 7.5h.01';
  return (
    <div
      ref={element}
      className={'toast u435-t is-in ' + type}
      role="status"
      onPointerEnter={pause}
      onPointerLeave={resume}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button'))) return;
        origin.current = event.clientX;
        event.currentTarget.classList.add('is-drag');
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (origin.current === null) return;
        const distance = event.clientX - origin.current;
        event.currentTarget.style.setProperty('--x', distance + 'px');
        event.currentTarget.style.opacity = String(Math.max(0.35, 1 - Math.abs(distance) / 260));
      }}
      onPointerCancel={release}
      onPointerUp={release}
    >
      <span className="u435-ic" aria-hidden="true">
        <span>
          <svg viewBox="0 0 24 24">
            <path d={path} />
          </svg>
        </span>
      </span>
      <span className="u435-tx">{message}</span>
      <button type="button" className="u435-x" aria-label="Đóng thông báo" onClick={close}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <span className="u435-pb" aria-hidden="true">
        <i style={{ animationDuration: lifetime + 'ms' }} />
      </span>
    </div>
  );
}

function render() {
  root.render(notices.map((notice) => <Toast key={notice.id} {...notice} />));
}

export function notify(message: string, type: string) {
  if (!root) {
    const container = Object.assign(document.createElement('div'), {
      id: 'toast-container',
      className: 'toast-container u435-rg',
    });
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  notices = [...notices.slice(-2), { id: ++sequence, message, type }];
  render();
}
