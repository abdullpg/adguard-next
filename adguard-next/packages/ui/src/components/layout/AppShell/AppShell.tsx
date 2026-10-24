import { type JSX, createSignal } from 'solid-js';
import { NavigationBar } from '../nav/NavigationBar';
import { NavigationDrawer } from '../nav/NavigationDrawer';
import { NavigationRail } from '../nav/NavigationRail';
import { TopAppBar } from '../TopAppBar/TopAppBar';
import './AppShell.css';

type Props = {
  title: string;
  crumbs?: string[];
  subtitle?: string;
  current: string;
  onNavigate: (id: string) => void;
  actions?: JSX.Element;
  /** Banner status di atas konten, misalnya koneksi terputus. */
  banner?: JSX.Element;
  children: JSX.Element;
};

const KEY = 'sluice.sidebar';
const loadCollapsed = () => {
  try {
    return localStorage.getItem(KEY) === 'collapsed';
  } catch {
    return false;
  }
};

/** Kerangka halaman: navigasi responsif + top bar + konten. */
export const AppShell = (props: Props) => {
  const [collapsed, setCollapsed] = createSignal(loadCollapsed());
  const toggle = () => {
    const next = !collapsed();
    setCollapsed(next);
    try {
      localStorage.setItem(KEY, next ? 'collapsed' : 'expanded');
    } catch {
      // Pilihan tetap berlaku untuk sesi ini.
    }
  };

  return (
  <div class="app">
    <NavigationDrawer current={props.current} onNavigate={props.onNavigate} collapsed={collapsed()} onToggle={toggle} />
    <div class="app__main">
      <TopAppBar title={props.title} crumbs={props.crumbs} subtitle={props.subtitle} actions={props.actions} />
      <main class="app__content">
        {props.banner}
        {props.children}
      </main>
      <NavigationBar current={props.current} onNavigate={props.onNavigate} />
    </div>
    <NavigationRail current={props.current} onNavigate={props.onNavigate} />
  </div>
  );
};
