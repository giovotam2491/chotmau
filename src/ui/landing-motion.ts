export const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
export const finePointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');

export function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
