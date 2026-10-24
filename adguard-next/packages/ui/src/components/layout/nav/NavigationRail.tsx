import { NavItems } from './NavItems';

type Props = { current: string; onNavigate: (id: string) => void };

/** Navigation rail, ukuran medium (600–1023px). */
export const NavigationRail = (props: Props) => (
  <NavItems {...props} class="nav-rail" label="Main navigation" />
);
