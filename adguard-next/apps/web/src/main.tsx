import { render } from 'solid-js/web';
import '@adguard/ui/styles.css';
import { initTooltipPlacement } from '@adguard/ui';
import './app/columns.css';
import { App } from './app/App';
import { applyTheme, loadTheme } from './app/theme';
import { applyDensity, loadDensity } from './app/density';

// Terapkan tema sebelum render supaya tidak ada kedipan warna yang salah.
applyTheme(loadTheme());
applyDensity(loadDensity());
initTooltipPlacement();

render(() => <App />, document.getElementById('root')!);
