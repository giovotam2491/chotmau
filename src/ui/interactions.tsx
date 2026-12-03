// Lucian UX/UI Prompt #219, #416, #433, #436 · MIT License (c) 2026 Seokwoooo
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const subscribers = new Set<() => void>();
function subscribeTheme(listener: () => void) {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme === 'dark');
  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const theme = dark ? 'light' : 'dark';
    const root = document.documentElement;
    const apply = () => {
      root.dataset.theme = theme;
      try { localStorage.setItem('chotmau_theme', theme); } catch {}
      subscribers.forEach(listener => listener());
    };
    if (reducedMotion() || !document.startViewTransition) return apply();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.round(rect.left + rect.width / 2);
    const y = Math.round(rect.top + rect.height / 2);
    const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)));
    let applied = false;
    function commit() {
      if (applied) return;
      applied = true;
      clearTimeout(fallback);
      apply();
    }
    // Android WebView can stall before invoking the transition callback.
    const fallback = setTimeout(commit, 120);
    try {
      document.startViewTransition(commit).ready.then(() => root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 500, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::view-transition-new(root)' }
      )).catch(() => {});
    } catch { commit(); }
  }
  return <button type="button" className="ux u219-tg" data-theme-toggle="" onClick={toggle} aria-pressed={dark}
    aria-label={dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
    title={dark ? 'Đang bật chế độ Tối — bấm để chuyển Sáng' : 'Đang bật chế độ Sáng — bấm để chuyển Tối'}>
    <svg className="u219-sun" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></g></svg>
    <svg className="u219-moon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.8A5.6 5.6 0 0 1 6.2 2.5a5.6 5.6 0 1 0 7.3 7.3z" fill="currentColor"/></svg>
  </button>;
}

export function SegmentedTabs({ children, ...props }: React.ComponentProps<'div'>) {
  const container = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const previous = useRef(0);
  function measure(animate: boolean) {
    const list = container.current;
    if (!list || !thumb.current) return;
    const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>(':scope > button'));
    const index = Math.max(0, buttons.findIndex(button => button.classList.contains('active')));
    const active = buttons[index];
    if (!active?.offsetWidth) return;
    const style = thumb.current.style;
    const forward = index >= previous.current;
    previous.current = index;
    const immediate = !animate || reducedMotion();
    style.transition = immediate ? 'none' : '';
    style.setProperty('--tl', forward ? '.56s' : '.34s');
    style.setProperty('--tr', forward ? '.34s' : '.56s');
    style.setProperty('--l', active.offsetLeft + 'px');
    style.setProperty('--t', active.offsetTop + 'px');
    style.setProperty('--h', active.offsetHeight + 'px');
    style.setProperty('--r', Math.max(3, list.clientWidth - active.offsetLeft - active.offsetWidth) + 'px');
    const overflow = list.scrollWidth > list.clientWidth + 2;
    style.right = overflow ? 'auto' : '';
    style.width = overflow ? active.offsetWidth + 'px' : '';
    if (immediate) {
      void thumb.current.offsetWidth;
      style.transition = '';
    }
    if (props.role === 'tablist') buttons.forEach((button, i) => {
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(i === index));
    });
  }
  useLayoutEffect(() => { measure(true); });
  useLayoutEffect(() => {
    if (!window.ResizeObserver || !container.current) return;
    const observer = new ResizeObserver(() => measure(false));
    observer.observe(container.current);
    for (const button of container.current.querySelectorAll(':scope > button')) observer.observe(button);
    return () => observer.disconnect();
  }, []);
  function navigate(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!(event.target instanceof HTMLButtonElement) || !container.current) return;
    const buttons = Array.from(container.current.querySelectorAll<HTMLButtonElement>(':scope > button:enabled'));
    const i = buttons.indexOf(event.target);
    if (i < 0) return;
    const targets: Record<string, number> = { Home: 0, End: buttons.length - 1, ArrowLeft: (i + buttons.length - 1) % buttons.length, ArrowRight: (i + 1) % buttons.length };
    const next = targets[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons[next].focus({ preventScroll: true });
    buttons[next].click();
  }
  return <div {...props} className="tabs u416-ready" ref={container} onKeyDown={navigate}
    onClick={() => queueMicrotask(() => { if (container.current) measure(true); })}>
    <span ref={thumb} className="u416-th" aria-hidden="true" />{children}
  </div>;
}

export function SwitchRow({ children, ...props }: React.ComponentProps<'label'>) {
  const [pressed, setPressed] = useState(false);
  const release = () => setPressed(false);
  return <label {...props} className={'u433-row u433-sw-row' + (pressed ? ' is-press' : '')}
    onPointerDown={e => { if (e.button === 0) setPressed(true); }} onPointerUp={release}
    onPointerLeave={release} onPointerCancel={release} onKeyDown={e => { if (e.key === ' ') setPressed(true); }}
    onKeyUp={release} onBlur={release}>{children}</label>;
}

export function animateDelete(event: React.MouseEvent<HTMLElement>) {
  const modal = event.currentTarget.closest<HTMLElement>('.modal');
  if (!modal) return;
  modal.classList.remove('is-del');
  void modal.offsetWidth;
  modal.classList.add('is-del');
}
