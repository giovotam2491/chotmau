import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

let activeDialog: string | null = null;
let opener: Element | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useActiveDialog() {
  return useSyncExternalStore(subscribe, () => activeDialog);
}

export function openModal(id: string) {
  if (activeDialog === id) return;
  if (!activeDialog) opener = document.activeElement;
  activeDialog = id;
  listeners.forEach(fn => fn());
}

export function closeModal(id: string) {
  if (activeDialog !== id) return;
  activeDialog = null;
  listeners.forEach(fn => fn());
}

export function DialogBackdrop({ id, children, className = '', ...props }: React.HTMLAttributes<HTMLDivElement> & { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const open = useActiveDialog() === id;
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    if (!dialog) return;
    const background = [...document.body.children].filter((element): element is HTMLElement =>
      element instanceof HTMLElement && element !== dialog && !element.contains(dialog) && !element.inert && !element.matches('.toast-container, script, style'));
    background.forEach(element => { element.inert = true; });
    document.body.classList.add('modal-open');
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,[tabindex]')]
      .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length);
    const fields = focusable();
    (fields.find(el => el.matches('input,select,textarea')) || fields[0] || dialog).focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') closeModal(id);
      if (event.key !== 'Tab') return;
      const items = focusable();
      const first = items[0], last = items.at(-1);
      if (!items.length || !dialog?.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
    document.addEventListener('keydown', keydown);
    return () => {
      document.removeEventListener('keydown', keydown);
      background.forEach(element => { element.inert = false; });
      document.body.classList.remove('modal-open');
      if (!activeDialog) {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
        opener = null;
      }
    };
  }, [id, open]);
  return <div {...props} id={id} ref={ref} tabIndex={-1}
    className={['modal-backdrop', className, open && 'open'].filter(Boolean).join(' ')}
    onClick={event => {
      if (event.target === event.currentTarget || (event.target instanceof Element ? event.target.closest<HTMLElement>('[data-close-modal]') : null)?.dataset.closeModal === id) closeModal(id);
    }}>{children}</div>;
}

/** @param {import("react").InputHTMLAttributes<HTMLInputElement> & { id: string, wrapperStyle?: import("react").CSSProperties }} props */
export function PasswordField({ id, wrapperStyle = undefined, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { id: string; wrapperStyle?: React.CSSProperties }) {
  const [visible, setVisible] = useState(false);
  return <div className="pass-wrap" style={wrapperStyle}>
    <input {...props} id={id} type={visible ? 'text' : 'password'} />
    <button type="button" className="pass-toggle" data-toggle-pass={id} aria-controls={id}
      aria-pressed={visible} onClick={() => setVisible(value => !value)}>{visible ? 'Ẩn' : 'Hiện'}</button>
  </div>;
}
