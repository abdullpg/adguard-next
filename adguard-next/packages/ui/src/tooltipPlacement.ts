/**
 * Menjaga tooltip CSS (data-tooltip) tetap terlihat: saat pointer/fokus masuk, ukur ruang di sekitar
 * elemen, balik ke bawah bila terlalu dekat tepi atas, dan geser horizontal bila keluar viewport.
 * Satu listener di document; tidak ada JS per tooltip.
 */
const MAX_W = 240;
const PAD = 8;

const place = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  el.dataset.tooltipPos = r.top < 56 ? 'bottom' : 'top';
  const half = Math.min(MAX_W, el.dataset.tooltip!.length * 7 + 20) / 2;
  const center = r.left + r.width / 2;
  const shift = Math.max(PAD + half - center, Math.min(0, window.innerWidth - PAD - half - center));
  el.style.setProperty('--tooltip-shift', `${shift}px`);
};

export const initTooltipPlacement = () => {
  const on = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tooltip]');
    if (el) place(el);
  };
  document.addEventListener('pointerover', on);
  document.addEventListener('focusin', on);
};
