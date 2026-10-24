import { Index, Show } from 'solid-js';
import { Icon } from '@adguard/ui';
import './StatCards.css';

export type StatItem = {
  label: string;
  value: string;
  /** Ikon dan nada warna (token semantik). Opsional. */
  icon?: string;
  tone?: 'primary' | 'error' | 'success' | 'warning';
  /** Penjelasan yang tampil sebagai tooltip dan dibaca pembaca layar; boleh berisi angka terkini. */
  hint?: string;
};

export const StatCards = (props: { items: StatItem[] }) => (
  <div class="stat-cards">
    {/* Index, bukan For: tiap polling membuat objek baru, tetapi kartu tetap di tempatnya dan hanya teksnya yang berubah. */}
    <Index each={props.items}>
      {(stat) => (
        <section class="stat-card" tabindex={stat().hint ? 0 : undefined} data-tooltip={stat().hint} aria-label={stat().hint ? `${stat().label}: ${stat().value}. ${stat().hint}` : undefined} data-tone={stat().tone ?? 'primary'}>
          <span class="stat-card__value">{stat().value}</span>
          <span class="stat-card__label">
            <Show when={stat().icon}>
              <Icon name={stat().icon!} size={18} />
            </Show>
            {stat().label}
          </span>
        </section>
      )}
    </Index>
  </div>
);
