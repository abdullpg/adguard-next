import { For, Show } from 'solid-js';
import { Icon } from '../../Icon/Icon';
import { DESTINATIONS, GROUPS, menuOf, type Destination } from './destinations';
import './Nav.css';

type Props = {
  current: string;
  onNavigate: (id: string) => void;
  /** Hanya destinasi bertanda `bar` (bottom bar di layar sempit). */
  bar?: boolean;
  /** Drawer diminimalkan jadi kolom ikon. Lebar halaman tidak ikut berubah. */
  collapsed?: boolean;
  onToggle?: () => void;
  /** Tampilkan teks di samping ikon (drawer). Mode ini juga memberi judul per topik. */
  inline?: boolean;
  class: string;
  label: string;
};

const Item = (props: { dest: Destination; current: string; onNavigate: (id: string) => void }) => (
  <button
    type="button"
    class="nav-item"
    data-group={props.dest.group}
    title={props.dest.menu ?? (props.dest.hint ? `${props.dest.label}: ${props.dest.hint}` : props.dest.label)}
    aria-current={menuOf(props.current)?.id === props.dest.id ? 'page' : undefined}
    onClick={() => props.onNavigate(props.dest.id)}
  >
    <span class="nav-item__pill">
      <Icon name={props.dest.icon} size={20} />
    </span>
    <span class="nav-item__label">{props.dest.menu ?? props.dest.label}</span>
  </button>
);

/** Satu implementasi item navigasi, dipakai bottom bar, rail, dan drawer. */
export const NavItems = (props: Props) => {
  return (
  <nav class={props.class} classList={{ 'is-collapsed': !!props.collapsed }} aria-label={props.label}>
    <Show when={props.inline}>
      <div class="nav-brand">
        <Icon name="shield" size={20} />
        <span class="nav-brand__name">Sluice</span>
      </div>
    </Show>
    <Show
      when={props.inline}
      fallback={
        <For each={props.bar ? DESTINATIONS.filter((d) => d.bar) : DESTINATIONS.filter((d) => !d.parent)}>
          {(dest) => <Item dest={dest} current={props.current} onNavigate={props.onNavigate} />}
        </For>
      }
    >
      <For each={GROUPS}>
        {(group) => (
          <section class="nav-group">
            <h2 class="nav-group__title">{group.label}</h2>
            <For each={DESTINATIONS.filter((d) => d.group === group.id && !d.parent)}>
              {(dest) => <Item dest={dest} current={props.current} onNavigate={props.onNavigate} />}
            </For>
          </section>
        )}
      </For>
      <button
        type="button"
        class="nav-item nav-toggle"
        title={props.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        aria-expanded={!props.collapsed}
        onClick={() => props.onToggle?.()}
      >
        <span class="nav-item__pill">
          <Icon name={props.collapsed ? 'left_panel_open' : 'left_panel_close'} size={20} />
        </span>
        <span class="nav-item__label">Collapse</span>
      </button>
    </Show>
  </nav>
  );
};
