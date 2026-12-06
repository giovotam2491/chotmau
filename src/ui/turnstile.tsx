import { useEffect, useRef, useState } from 'react';

interface Widget {
  render(element: HTMLElement, options: { sitekey: string; action: string }): string;
  remove(id: string): void;
}

let script: Promise<Widget> | undefined;
function loadScript() {
  if (!script) script = new Promise<Widget>((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.onload = () => resolve((window as unknown as { turnstile: Widget }).turnstile);
    tag.onerror = () => { script = undefined; tag.remove(); reject(new Error()); };
    document.head.append(tag);
  });
  return script;
}

export function Challenge({ action }: { action: string }) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let remove: (() => void) | undefined;
    async function mount() {
      const config = await fetch('/api/auth/challenge');
      if (!config.ok) throw new Error();
      const { sitekey } = await config.json();
      if (!sitekey || !active) return;
      const api = await loadScript();
      if (!active || !element.current) return;
      const id = api.render(element.current, { sitekey, action });
      remove = () => api.remove(id);
    }
    mount().catch(() => { if (active) setFailed(true); });
    return () => { active = false; remove?.(); };
  }, [action]);
  return <><div ref={element} />{failed && <p role="alert">Chưa tải được xác minh. Vui lòng tải lại trang.</p>}</>;
}
