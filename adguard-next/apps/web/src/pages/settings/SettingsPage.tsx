import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, Icon, ListItem, StatusPill, Switch, Tabs, type TabItem } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { loadTheme, setTheme, type Theme } from '../../app/theme';
import { loadDensity, setDensity, type Density } from '../../app/density';
import { setWindowSize, windowSize, type WindowSize } from '../../app/settingsDialog';
import { loadNotify, requestPermission, saveNotify } from '../../app/notify';
import { createPolledResource } from '../../app/poll';
import { WarpPanel } from '../warp/WarpPanel';
import { LogsPage } from '../logs/LogsPage';
import { PrivacyCard } from '../logs/PrivacyCard';
import { AboutPanel } from './AboutPanel';
import './settings.css';

const THEMES: TabItem<Theme>[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const DENSITY_ITEMS: TabItem<Density>[] = [
  { id: 'comfortable', label: 'Comfortable' },
  { id: 'compact', label: 'Compact' },
];

const SIZE_ITEMS: TabItem<WindowSize>[] = [
  { id: 'compact', label: 'Compact' },
  { id: 'default', label: 'Default' },
  { id: 'large', label: 'Large' },
];

type CategoryId = 'general' | 'protection' | 'warp' | 'data' | 'about';

const CATEGORIES: { id: CategoryId; label: string; icon: string }[] = [
  { id: 'general', label: 'General', icon: 'tune' },
  { id: 'protection', label: 'Protection', icon: 'shield' },
  { id: 'warp', label: 'WARP', icon: 'public' },
  { id: 'data', label: 'Data & logs', icon: 'database' },
  { id: 'about', label: 'About', icon: 'info' },
];

/**
 * Settings, as a dialog with its own category nav on the left: it is where
 * every setting lives as Sluice grows, so one long scroll would not scale.
 * Each category below is the same content that used to be its own Card list;
 * nothing moved here changed behavior, only where it is found.
 */
export const SettingsPage = () => {
  const [category, setCategory] = createSignal<CategoryId>('general');

  const [status] = createResource(() => api.status());
  const [theme, setThemeSignal] = createSignal<Theme>(loadTheme());
  const [notify, setNotifySignal] = createSignal(loadNotify());
  const [notifyNote, setNotifyNote] = createSignal('');
  const [safeSearch, { refetch: refetchSafeSearch }] = createPolledResource(() => api.safeSearchStatus(), 5000);
  const [safeBrowsing, { refetch: refetchSafeBrowsing }] = createPolledResource(() => api.safeBrowsingStatus(), 5000);
  const [parental, { refetch: refetchParental }] = createPolledResource(() => api.parentalStatus(), 5000);
  const [protectionNote, setProtectionNote] = createSignal('');
  /** Menjalankan perubahan proteksi lalu mengambil status terbaru dari server. */
  const toggleProtection = async (change: () => Promise<void>, refetch: () => void) => {
    setProtectionNote('');
    try {
      await change();
      refetch();
    } catch {
      setProtectionNote('Could not change this setting. Try again.');
    }
  };

  const setNotify = async (on: boolean) => {
    if (on && !(await requestPermission())) {
      setNotifyNote('Browser notifications are blocked. Allow them in the site settings to receive alerts.');
      setNotifySignal(false);
      saveNotify(false);

      return;
    }
    setNotifyNote('');
    setNotifySignal(on);
    saveNotify(on);
  };

  const [density, setDensitySignal] = createSignal<Density>(loadDensity());
  const pickDensity = (next: Density) => {
    setDensitySignal(next);
    setDensity(next);
  };

  const pickTheme = (next: Theme) => {
    setThemeSignal(next);
    setTheme(next);
  };

  return (
    <div class="settings-shell">
      <nav class="settings-shell__nav" aria-label="Settings sections">
        <For each={CATEGORIES}>
          {(c) => (
            <button
              type="button"
              class="settings-shell__nav-item"
              classList={{ 'is-active': category() === c.id }}
              onClick={() => setCategory(c.id)}
            >
              <Icon name={c.icon} size={20} />
              <span>{c.label}</span>
            </button>
          )}
        </For>
      </nav>

      <div class="settings-shell__content">
        <Show when={category() === 'general'}>
          <Card title="Appearance">
            <Tabs items={THEMES} value={theme()} onChange={pickTheme} label="Theme" />
            <Tabs items={DENSITY_ITEMS} value={density()} onChange={pickDensity} label="Density" />
            <Tabs items={SIZE_ITEMS} value={windowSize()} onChange={setWindowSize} label="Settings window size" />
          </Card>

          <Card title="Notifications">
            <Show when={notifyNote()}>
              <Banner message={notifyNote()} />
            </Show>
            <ListItem
              headline="Unusual domains"
              supporting="Alert when a new domain looks suspicious. Checked once a minute while this page is open."
              trailing={<Switch label="Alert on unusual domains" checked={notify()} onChange={setNotify} />}
            />
          </Card>
        </Show>

        <Show when={category() === 'protection'}>
          <Card title="Protection">
            <Show when={protectionNote()}>
              <Banner message={protectionNote()} />
            </Show>
            <ListItem
              headline="Safe search"
              supporting="Force safe results on search engines and YouTube."
              trailing={
                <Switch
                  label="Safe search"
                  checked={safeSearch()?.enabled ?? false}
                  onChange={(on) => toggleProtection(() => api.safeSearchSet(on), refetchSafeSearch)}
                />
              }
            />
            <ListItem
              headline="Safe browsing"
              supporting="Block known malicious and phishing domains."
              trailing={
                <Switch
                  label="Safe browsing"
                  checked={safeBrowsing()?.enabled ?? false}
                  onChange={(on) => toggleProtection(() => api.safeBrowsingSet(on), refetchSafeBrowsing)}
                />
              }
            />
            <ListItem
              headline="Parental control"
              supporting={`Block adult content. Sensitivity ${parental()?.sensitivity ?? '—'}.`}
              trailing={
                <Switch
                  label="Parental control"
                  checked={parental()?.enabled ?? false}
                  onChange={(on) => toggleProtection(() => api.parentalSet(on), refetchParental)}
                />
              }
            />
          </Card>
        </Show>

        <Show when={category() === 'warp'}>
          <WarpPanel />
        </Show>

        <Show when={category() === 'data'}>
          <LogsPage />
          <PrivacyCard />
        </Show>

        <Show when={category() === 'about'}>
          <AboutPanel />
        </Show>
      </div>
    </div>
  );
};
