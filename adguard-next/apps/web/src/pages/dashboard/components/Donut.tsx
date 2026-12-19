import { For } from 'solid-js';
import { Card } from '@adguard/ui';
import './Donut.css';

export type Slice = { label: string; value: number; color: string };

/** Lingkaran dua-tiga bagian: angka utama di tengah, legenda berisi nilai asli. */
export const Donut = (props: { title: string; center: string; caption: string; slices: Slice[] }) => {
  const total = () => props.slices.reduce((a, s) => a + s.value, 0);
  // Keliling 100 (r = 15.9155), jadi panjang busur sama dengan persen.
  const arcs = () => {
    let start = 0;

    return props.slices.map((s) => {
      const size = total() ? (s.value / total()) * 100 : 0;
      const arc = { ...s, size, start };
      start += size;

      return arc;
    });
  };
  const label = () => `${props.title}: ${props.slices.map((s) => `${s.label} ${s.value.toLocaleString()}`).join(', ')}`;

  return (
    <Card title={props.title}>
      <div class="donut">
        <div class="donut__ring">
          <svg viewBox="0 0 36 36" role="img" aria-label={label()}>
            <circle class="donut__track" cx="18" cy="18" r="15.9155" />
            <For each={arcs()}>
              {(a) => (
                <circle cx="18" cy="18" r="15.9155" stroke={a.color} stroke-dasharray={`${Math.max(0, a.size - 0.6)} 100`} stroke-dashoffset={-a.start}>
                  <title>{`${a.label}: ${a.value.toLocaleString()} (${Math.round(a.size)}%)`}</title>
                </circle>
              )}
            </For>
          </svg>
          <div class="donut__center">
            <strong>{props.center}</strong>
            <span>{props.caption}</span>
          </div>
        </div>
        <ul class="donut__legend">
          <For each={props.slices}>
            {(s) => (
              <li>
                <i style={{ background: s.color }} />
                <span>{s.label}</span>
                <b>{s.value.toLocaleString()}</b>
              </li>
            )}
          </For>
        </ul>
      </div>
    </Card>
  );
};
