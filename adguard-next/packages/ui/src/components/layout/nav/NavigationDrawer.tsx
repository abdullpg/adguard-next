import { NavItems } from './NavItems';

type Props = { current: string; onNavigate: (id: string) => void; collapsed: boolean; onToggle: () => void };

/** Navigation drawer permanen, ukuran expanded (>=1024px). */
export const NavigationDrawer = (props: Props) => (
  <NavItems {...props} inline class="nav-drawer" label="Main navigation" />
);
