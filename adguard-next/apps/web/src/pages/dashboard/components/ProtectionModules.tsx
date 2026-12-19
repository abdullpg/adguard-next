import { Card, Icon, StatusPill } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../../app/poll';
import { navigate } from '../../../app/router';
import { openSettings } from '../../../app/settingsDialog';
import type { JSX } from 'solid-js';
import './ProtectionModules.css';

type Module = {
  label: string;
  icon: string;
  on: boolean | undefined;
  /** Sidebar route, or "settings" to open the Settings dialog instead. */
  page: string;
};

const open = (page: string) => (page === 'settings' ? openSettings() : navigate(page));

/**
 * At-a-glance status for each protection feature, reusing the same data each
 * feature's own page already shows. Nothing here is a second source of
 * truth: every switch still lives on its own page, this is only a shortcut.
 */
export const ProtectionModules = (props: { action?: JSX.Element }) => {
  const [filtering] = createPolledResource(() => api.filteringStatus(), 15000);
  const [safeBrowsing] = createPolledResource(() => api.safeBrowsingStatus(), 15000);
  const [parental] = createPolledResource(() => api.parentalStatus(), 15000);
  const [safeSearch] = createPolledResource(() => api.safeSearchStatus(), 15000);
  const [warp] = createPolledResource(() => api.warpStatus(), 15000);

  const modules = (): Module[] => [
    { label: 'Filtering', icon: 'shield', on: filtering()?.enabled, page: 'filters' },
    { label: 'Safe browsing', icon: 'verified_user', on: safeBrowsing()?.enabled, page: 'settings' },
    { label: 'Parental', icon: 'family_restroom', on: parental()?.enabled, page: 'settings' },
    { label: 'Safe search', icon: 'search', on: safeSearch()?.enabled, page: 'settings' },
    {
      label: 'WARP',
      icon: 'public',
      on: warp()?.installed ? warp()?.connected : undefined,
      page: 'settings',
    },
  ];

  return (
    <Card title="Protection" action={props.action}>
      <div class="protection-modules">
        {modules().map((m) => (
          <button type="button" class="protection-modules__tile" onClick={() => open(m.page)}>
            <Icon name={m.icon} size={20} />
            <span class="protection-modules__label">{m.label}</span>
            <StatusPill
              tone={m.on === undefined ? 'warning' : m.on ? 'on' : 'off'}
              label={m.on === undefined ? 'N/A' : m.on ? 'On' : 'Off'}
            />
          </button>
        ))}
      </div>
    </Card>
  );
};
