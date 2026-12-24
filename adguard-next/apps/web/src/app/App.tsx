import { For, Match, Show, Switch, createComputed, createEffect, createSignal, on, onCleanup, onMount } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import type { Component } from 'solid-js';
import { AppShell, Banner, DESTINATIONS, Dialog, Icon, IconButton, StatusPill, Tabs, findDestination, menuOf, tabsOf } from '@adguard/ui';
import { api, resetRequestScope, unscoped } from '@adguard/api-client';
import { lazyPage } from './lazyPage';
import { currentRoute, navigate, setRouteOrder } from './router';
import { session } from './session';
import { connection } from './connection';
import { findNewAnomalies, loadNotify, notifyAnomalies } from './notify';
import { CommandPalette } from './CommandPalette';
import { buildCommands } from './commands';
import { setTheme } from './theme';
import { setDensity } from './density';
import { settingsOpen, openSettings, closeSettings, windowSize, WINDOW_SIZES } from './settingsDialog';
import { SignInPage } from '../pages/sign-in/SignInPage';
import { InstallPage } from '../pages/install/InstallPage';
import { NotFoundPage } from '../pages/errors/NotFoundPage';
const DashboardPage = lazyPage(() => import('../pages/dashboard/DashboardPage').then((m) => m.DashboardPage), 'dashboard page');
const QueryLogPage = lazyPage(() => import('../pages/query-log/QueryLogTabs').then((m) => m.QueryLogTabs), 'querylog page');
const FiltersPage = lazyPage(() => import('../pages/filters/FiltersPage').then((m) => m.FiltersPage), 'filters page');
const ClientsPage = lazyPage(() => import('../pages/clients/ClientsPage').then((m) => m.ClientsPage), 'clients page');
const DnsPage = lazyPage(() => import('../pages/dns/DnsPage').then((m) => m.DnsPage), 'dns page');
const SettingsPage = lazyPage(() => import('../pages/settings/SettingsPage').then((m) => m.SettingsPage), 'settings page');
const DiagnosticsPage = lazyPage(() => import('../pages/diagnostics/DiagnosticsPage').then((m) => m.DiagnosticsPage), 'diagnostics page');
const InsightsPage = lazyPage(() => import('../pages/insights/InsightsPage').then((m) => m.InsightsPage), 'insights page');
const ProfilesPage = lazyPage(() => import('../pages/profiles/ProfilesPage').then((m) => m.ProfilesPage), 'profiles page');
const EncryptionPage = lazyPage(() => import('../pages/encryption/EncryptionPage').then((m) => m.EncryptionPage), 'encryption page');
const BlockedServicesPage = lazyPage(() => import('../pages/blocked/BlockedServicesPage').then((m) => m.BlockedServicesPage), 'blockedservices page');
const WarpPage = lazyPage(() => import('../pages/warp/WarpPage').then((m) => m.WarpPage), 'warp page');
const PrivacyPage = lazyPage(() => import('../pages/privacy/PrivacyPage').then((m) => m.PrivacyPage), 'privacy page');
const IblockPage = lazyPage(() => import('../pages/iblock/IblockPage').then((m) => m.IblockPage), 'iblock page');
const DhcpPage = lazyPage(() => import('../pages/dhcp/DhcpPage').then((m) => m.DhcpPage), 'dhcp page');
const TopPage = lazyPage(() => import('../pages/top/TopPage').then((m) => m.TopPage), 'top page');
const TrafficPage = lazyPage(() => import('../pages/traffic/TrafficPage').then((m) => m.TrafficPage), 'traffic page');
const StatisticsPage = lazyPage(() => import('../pages/statistics/StatisticsPage').then((m) => m.StatisticsPage), 'statistics page');
const ConfigPage = lazyPage(() => import('../pages/config/ConfigPage').then((m) => m.ConfigPage), 'config page');
const PerformancePage = lazyPage(() => import('../pages/performance/PerformancePage').then((m) => m.PerformancePage), 'performance page');
const CommandCenterPage = lazyPage(() => import('../pages/command-center/CommandCenterPage').then((m) => m.CommandCenterPage), 'commandcenter page');

const PAGES: Record<string, Component> = {
  dashboard: DashboardPage,
  'query-log': QueryLogPage,
  filters: FiltersPage,
  clients: ClientsPage,
  dns: DnsPage,
  encryption: EncryptionPage,
  blocked: BlockedServicesPage,
  dhcp: DhcpPage,
  iblock: IblockPage,
  privacy: PrivacyPage,
  warp: WarpPage,
  top: TopPage,
  traffic: TrafficPage,
  statistics: StatisticsPage,
  diagnostics: DiagnosticsPage,
  insights: InsightsPage,
  profiles: ProfilesPage,
  config: ConfigPage,
  performance: PerformancePage,
  'command-center': CommandCenterPage,
};

/** Keluar dari sesi. Layar sign-in tampil lagi walaupun panggilan ke server gagal. */
const logout = async () => {
  try {
    await api.logout();
  } catch {
    // Sesi di server tetap berakhir di sisi browser.
  }
  session.setSignedIn(false);
  navigate('dashboard');
};

setRouteOrder(DESTINATIONS.map((d) => d.id));

const titleFor = (id: string) => {
  const menu = menuOf(id);

  return menu?.menu ?? menu?.label ?? 'Sluice';
};

export const App = () => {
  const [status, setStatus] = createSignal<{ enabled: boolean; duration: number } | null>(null);

  // Rute berganti: batalkan GET halaman sebelumnya. Berjalan sinkron sebelum halaman baru dirender.
  createComputed((prev) => {
    const route = currentRoute();
    if (prev !== undefined && prev !== route) resetRequestScope();
    return route;
  });

  // Area konten adalah satu-satunya yang scroll; halaman baru mulai dari atas.
  createEffect(on(currentRoute, () => document.querySelector('.app__content')?.scrollTo(0, 0), { defer: true }));

  const [paletteOpen, setPaletteOpen] = createSignal(false);

  onMount(() => {
    void session.bootstrap();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && session.signedIn()) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
  });

  // Status proteksi di top bar ikut data server.
  const loadStatus = async () => {
    if (!session.signedIn()) return;
    try {
      const s = await unscoped(() => api.status());
      setStatus({ enabled: s.protection_enabled, duration: s.protection_disabled_duration });
    } catch {
      setStatus(null);
    }
  };

  createEffect(() => {
    if (session.signedIn()) void loadStatus();
  });

  const commands = buildCommands({
    navigate,
    openSettings,
    setTheme,
    setDensity,
    // La status pill di top bar hanya berubah setelah server menjawab.
    setProtection: async (enabled, durationMs) => {
      await api.setProtection(enabled, durationMs ?? 0);
      await loadStatus();
    },
  });

  // Pemeriksa anomali berkala. Berjalan hanya saat login dan notifikasi diaktifkan.
  const [unusual, setUnusual] = createSignal<string[]>([]);
  createEffect(() => {
    if (!session.signedIn() || !loadNotify()) return;
    const check = async () => {
      try {
        const fresh = await findNewAnomalies();
        if (fresh.length > 0) {
          notifyAnomalies(fresh);
          setUnusual(fresh.map((a) => a.domain));
        }
      } catch {
        // Pemeriksaan gagal diam-diam; akan dicoba lagi di putaran berikutnya.
      }
    };
    void check();
    const timer = setInterval(check, 60000);
    onCleanup(() => clearInterval(timer));
  });

  const finishInstall = () => {
    session.setInstalled(true);
    navigate('dashboard');
  };

  return (
    <Switch fallback={<main class="boot"><Icon name="dns" size={24} /></main>}>
      <Match when={session.installed() === false}>
        <InstallPage onFinish={finishInstall} />
      </Match>
      <Match when={session.installed() === true && !session.signedIn()}>
        <SignInPage
          onSignedIn={() => {
            session.setSignedIn(true);
            navigate('dashboard');
          }}
        />
      </Match>
      <Match when={session.signedIn()}>
        <AppShell
          title={titleFor(currentRoute())}
          subtitle={findDestination(currentRoute())?.hint}
          current={currentRoute()}
          onNavigate={navigate}
          actions={
            <>
              <Show when={status()} fallback={<StatusPill tone="off" label="Unknown" icon="help" />}>
                {(s) => (
                  <StatusPill
                    tone={s().enabled ? 'on' : 'off'}
                    label={s().enabled ? 'Protection on' : 'Paused'}
                    icon="shield"
                  />
                )}
              </Show>
              <IconButton icon="search" label="Command palette (Ctrl+K)" onClick={() => setPaletteOpen(true)} />
              <IconButton icon="settings" label="Settings" onClick={openSettings} />
              <IconButton icon="logout" label="Sign out" onClick={logout} />
            </>
          }
          banner={
            <>
              <Show when={!connection.online()}>
                <Banner message="Cannot reach the server. Check your network connection." action={{ label: 'Retry now', onClick: () => location.reload() }} />
              </Show>
              <Show when={unusual().length > 0}>
                <Banner
                  message={`Unusual domains seen: ${unusual().slice(0, 3).join(', ')}. Review them in Insights.`}
                  action={{ label: 'Dismiss', onClick: () => setUnusual([]) }}
                />
              </Show>
            </>
          }
        >
          <For each={[currentRoute()]}>
            {(route) => (
              <div class="page">
                <Show when={tabsOf(route).length > 0}>
                  <Tabs class="page__tabs" label={`${titleFor(route)} sections`} items={tabsOf(route)} value={route} onChange={navigate} />
                </Show>
                <Dynamic component={PAGES[route] ?? NotFoundPage} />
              </div>
            )}
          </For>
        </AppShell>

        <CommandPalette open={paletteOpen()} onClose={() => setPaletteOpen(false)} commands={commands} />

        <Dialog open={settingsOpen()} onClose={closeSettings} title="Settings" size="lg" fixed={WINDOW_SIZES[windowSize()]}>
          {/* Mounted only while open, so its polling stops when the dialog closes. */}
          <Show when={settingsOpen()}>
            <SettingsPage />
          </Show>
        </Dialog>
      </Match>
    </Switch>
  );
};
