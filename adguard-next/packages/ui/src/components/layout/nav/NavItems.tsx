import { For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { Icon } from '../../Icon/Icon';
import { IconButton } from '../../IconButton/IconButton';
import { DESTINATIONS, GROUPS, type Destination } from './destinations';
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
    title={props.dest.hint ? `${props.dest.label}: ${props.dest.hint}` : props.dest.label}
    aria-current={props.current === props.dest.id ? 'page' : undefined}
    onClick={() => props.onNavigate(props.dest.id)}
  >
    <span class="nav-item__pill">
      <Icon name={props.dest.icon} size={24} />
    </span>
    <span class="nav-item__label">{props.dest.label}</span>
  </button>
);

/** Satu implementasi item navigasi, dipakai bottom bar, rail, dan drawer. */
export const NavItems = (props: Props) => {
  let nav: HTMLElement | undefined;
  const [ind, setInd] = createSignal({ top: 0, h: 0, ready: false });

  // Indikator aktif meluncur ke item terpilih. Diukur ulang setelah transisi lebar selesai.
  // Muncul pertama kali tepat di tempatnya (tanpa meluncur dari atas); setelah itu meluncur.
  const measure = (reveal = false) => {
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    setInd((i) => (el ? { top: el.offsetTop, h: el.offsetHeight, ready: i.ready || reveal } : { ...i, h: 0 }));
  };
  onMount(() => {
    const onResize = () => measure();
    measure();
    window.addEventListener('resize', onResize);
    // Font ikon yang terlambat dimuat mengubah tinggi item; ukur ulang saat tata letak bergeser.
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure());
    nav?.querySelectorAll('.nav-group, .nav-brand').forEach((el) => ro?.observe(el));
    void document.fonts?.ready.then(() => measure());
    onCleanup(() => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    });
  });
  createEffect(() => {
    props.current;
    props.collapsed;
    queueMicrotask(() => measure());
    const t = setTimeout(() => measure(true), 260);
    onCleanup(() => clearTimeout(t));
  });

  return (
  <nav ref={nav} class={props.class} classList={{ 'is-collapsed': !!props.collapsed }} aria-label={props.label}>
    <Show when={props.inline}>
      <span
        class="nav-indicator"
        classList={{ 'is-ready': ind().ready && ind().h > 0 }}
        style={{ transform: `translateY(${ind().top}px)`, height: `${ind().h}px` }}
        aria-hidden="true"
      />
    </Show>
    <Show when={props.inline}>
      <div class="nav-brand">
        <Icon name="shield" size={24} />
        <span class="nav-brand__name">Sluice</span>
        <IconButton
          icon={props.collapsed ? 'left_panel_open' : 'left_panel_close'}
          label={props.collapsed ? 'Expand sidebar' : 'Minimize sidebar'}
          onClick={() => props.onToggle?.()}
        />
      </div>
    </Show>
    <Show
      when={props.inline}
      fallback={
        <For each={props.bar ? DESTINATIONS.filter((d) => d.bar) : DESTINATIONS}>
          {(dest) => <Item dest={dest} current={props.current} onNavigate={props.onNavigate} />}
        </For>
      }
    >
      <For each={GROUPS}>
        {(group) => (
          <section class="nav-group">
            <h2 class="nav-group__title">{group.label}</h2>
            <For each={DESTINATIONS.filter((d) => d.group === group.id)}>
              {(dest) => <Item dest={dest} current={props.current} onNavigate={props.onNavigate} />}
            </For>
          </section>
        )}
      </For>
    </Show>
  </nav>
  );
};
