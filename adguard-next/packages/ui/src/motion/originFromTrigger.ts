/** A point in CSS transform-origin coordinates: relative to the target
 * element's own box, not the viewport. */
export type OriginPoint = { x: number; y: number };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * The point on `targetRect` closest to `triggerRect`'s center, expressed as
 * transform-origin coordinates relative to `targetRect`.
 *
 * Use this so a dialog, menu, or popover visually grows out of the control
 * that opened it (a button, an icon, a card) instead of popping in from a
 * fixed point. It is pure geometry — independent of any one component — so
 * any element that opens from a trigger can reuse it the same way:
 *
 *   const origin = originFromTrigger(panelEl.getBoundingClientRect(), triggerEl.getBoundingClientRect());
 *   panelEl.style.setProperty('--origin-x', `${origin.x}px`);
 *   panelEl.style.setProperty('--origin-y', `${origin.y}px`);
 *   // then in CSS: transform-origin: var(--origin-x) var(--origin-y);
 *
 * The result is clamped to the target's own box, so a trigger that sits
 * outside the panel (common once the panel re-centers itself) still gives a
 * sane origin at the panel's nearest edge, rather than one far outside it.
 */
export const originFromTrigger = (targetRect: DOMRect, triggerRect: DOMRect): OriginPoint => {
  const cx = triggerRect.left + triggerRect.width / 2;
  const cy = triggerRect.top + triggerRect.height / 2;

  return {
    x: clamp(cx - targetRect.left, 0, targetRect.width),
    y: clamp(cy - targetRect.top, 0, targetRect.height),
  };
};
