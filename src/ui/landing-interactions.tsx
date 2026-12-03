// Lucian UX/UI Prompt #002, #414, #419 · MIT License (c) 2026 Seokwoooo
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { reducedMotion } from './interactions.tsx';

function pointerOffset(event: React.PointerEvent, button: HTMLElement) {
  if (event.pointerType === 'touch' || reducedMotion() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return null;
  const rect = button.getBoundingClientRect();
  return [event.clientX - rect.left - rect.width / 2, event.clientY - rect.top - rect.height / 2];
}

function translate(node: HTMLElement | null, x: number, y: number) {
  if (node) node.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
}

export function MagneticButton(props: React.ComponentProps<'button'>) {
  function move(event: React.PointerEvent<HTMLButtonElement>) {
    const offset = pointerOffset(event, event.currentTarget);
    if (offset) translate(event.currentTarget, offset[0] * .09, offset[1] * .14);
  }
  function reset(event: React.PointerEvent<HTMLButtonElement>) { event.currentTarget.style.translate = ''; }
  return <button {...props} onPointerMove={move} onPointerCancel={reset} onPointerDown={reset} onPointerLeave={reset} />;
}

export function MagneticDemo({ children }: React.PropsWithChildren) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  function move(event: React.PointerEvent<HTMLDivElement>) {
    const button = wrapper.current?.querySelector('button');
    if (!button || !wrapper.current) return;
    const offset = pointerOffset(event, button);
    if (!offset) return;
    const [x, y] = offset;
    const strength = Math.max(0, 1 - Math.hypot(x, y) / 220);
    translate(wrapper.current, x * .1 * strength, y * .18 * strength);
    translate(button.querySelector('.u002-txt'), x * .04 * strength, y * .07 * strength);
    translate(button.querySelector('.u002-orb'), x * .08 * strength, y * .12 * strength);
  }
  function reset() {
    if (!wrapper.current) return;
    for (const el of [wrapper.current, ...wrapper.current.querySelectorAll<HTMLElement>('.u002-txt,.u002-orb')]) el.style.translate = '';
  }
  function pulse(event: React.MouseEvent<HTMLDivElement>) {
    if (!(event.target instanceof Element) || !event.target.closest('button')) return;
    const root = event.currentTarget;
    clearTimeout(timer.current);
    root.dataset.state = 'idle';
    void root.offsetWidth;
    root.dataset.state = 'go';
    timer.current = setTimeout(() => { root.dataset.state = 'idle'; }, reducedMotion() ? 600 : 1400);
  }
  return <div className="u002" data-state="idle" onPointerMove={move} onPointerLeave={reset} onPointerCancel={reset} onClick={pulse}>
    <span className="u002-glow" aria-hidden="true" /><div className="u002-mag" ref={wrapper}>{children}</div>
  </div>;
}

const lines = ['Khóa bản vẽ trước khi cắt máy,', 'thu cọc ngay khi khách ký chốt.'];
export function HeroTitle() {
  let index = 0;
  return <h1 className="hero-title u419-title" data-enter="" data-delay="45" aria-label={lines.join(' ')}>
    {lines.map((line, i) => {
      const words = line.split(' ');
      return <span key={line} className="ln" aria-hidden="true">{words.map((word, j) =>
        <Fragment key={j}>{j > 0 && ' '}<span className={'u419-w' + (i === lines.length - 1 && j >= words.length - 3 ? ' gr' : '')}>
          <span style={{ '--i': index++ }}>{word}</span>
        </span></Fragment>
      )}</span>;
    })}
  </h1>;
}

const messages = [
  ['#quy-trinh', 'Tách file PDF tới 20 trang/bản', 'Xem quy trình'],
  ['#auth-card', 'Khóa link bằng PIN 4 số & Watermark', 'Bảo mật'],
  ['/p/demo-tem-caphe', 'Ký chốt xong bật VietQR thu cọc ngay', 'Xem mẫu'],
];

export function Announcement() {
  const [current, setCurrent] = useState(0);
  const [outgoing, setOutgoing] = useState<number | null>(null);
  const [folded, setFolded] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const spark = useRef<HTMLButtonElement>(null);
  const focusRequested = useRef(false);
  useEffect(() => {
    if (folded || focus || hover || reducedMotion()) return;
    const timer = setTimeout(() => {
      setOutgoing(current);
      setCurrent((current + 1) % messages.length);
    }, 3400);
    return () => clearTimeout(timer);
  }, [current, folded, focus, hover]);
  useEffect(() => {
    if (outgoing === null) return;
    const timer = setTimeout(() => setOutgoing(null), 650);
    return () => clearTimeout(timer);
  }, [outgoing]);
  function fold(value: boolean) {
    focusRequested.current = true;
    setFolded(value);
  }
  useLayoutEffect(() => {
    if (focusRequested.current) (folded ? spark : close).current?.focus({ preventScroll: true });
  }, [folded]);
  return <div className={'u414' + (folded ? ' is-min' : '')} data-enter="" data-delay="0"
    onFocus={() => setFocus(true)} onBlur={event => setFocus(event.currentTarget.contains(event.relatedTarget))}>
    <div className="u414-pl" role="region" aria-label="Thông báo ChốtMẫu">
      <button className="u414-sp" type="button" ref={spark} tabIndex={folded ? 0 : -1} aria-expanded={!folded}
        aria-label={folded ? 'Hiện thông báo nổi bật' : 'Thu gọn thông báo'} onClick={() => fold(false)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.2c.4 3.4 2 5 5.4 5.4v.2c-3.4.4-5 2-5.4 5.4h-.2c-.4-3.4-2-5-5.4-5.4v-.2C5.8 6.2 7.4 4.6 7.8 1.2z"/><path d="M13 10.6c.15 1.2.75 1.8 1.95 1.95-1.2.15-1.8.75-1.95 1.95-.15-1.2-.75-1.8-1.95-1.95 1.2-.15 1.8-.75 1.95-1.95z"/></svg>
      </button>
      <div className="u414-bd" inert={folded}>
        <div className="u414-msgs" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
          {messages.map(([href, label, action], i) => <a key={href} href={href} aria-hidden={i !== current}
            tabIndex={i === current ? 0 : -1} className={'u414-m' + (i === current ? ' is-on' : i === outgoing ? ' is-out' : '')}>
            <span>{label}</span><b>{action} <i aria-hidden="true">→</i></b></a>)}
        </div>
        <button className="u414-x" type="button" ref={close} onClick={() => fold(true)} aria-label="Thu gọn thông báo"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3 3 9"/></svg></button>
      </div>
    </div>
  </div>;
}
