import { NavItems } from './NavItems';

type Props = { current: string; onNavigate: (id: string) => void };

/** Bottom navigation, ukuran kompak (<600px). Hanya 4 destinasi pertama. */
export const NavigationBar = (props: Props) => (
  <NavItems {...props} bar class="nav-bar" label="Main navigation" />
);
