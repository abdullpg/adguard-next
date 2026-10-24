import { For, Show, createMemo, createResource, createSignal } from 'solid-js';
import { Banner, Card, Switch, TextField, Skeleton } from '@adguard/ui';
import { ConfigApplyBar } from '../../app/ConfigApplyBar';
import { diffSets } from '../../app/configApply';
import { useConfigApply } from '../../app/useConfigApply';
import { api, type BlockedService } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import './BlockedServicesPage.css';

/** Ikon dikirim sebagai base64 SVG. Ubah jadi data URL supaya bisa dipakai di <img>. */
const iconSrc = (s: BlockedService) => `data:image/svg+xml;base64,${s.icon_svg}`;

/** Singkatan yang semestinya tetap huruf besar, selain itu dikapitalisasi biasa. */
const KNOWN_WORDS: Record<string, string> = { ai: 'AI', vpn: 'VPN', tv: 'TV' };

/** Nama grup dari id, misalnya "social_network" jadi "Social network". */
const groupLabel = (id: string) =>
  id
    .split('_')
    .map((w, i) => KNOWN_WORDS[w.toLowerCase()] ?? (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(' ');

/** Blokir layanan tertentu (misalnya YouTube, TikTok) untuk semua klien. */
export const BlockedServicesPage = () => {
  const [all] = createResource(() => api.blockedServicesAll());
  const [blocked, { refetch }] = createPolledResource(() => api.blockedServicesList(), 10000);
  const [search, setSearch] = createSignal('');
  // Pilihan yang belum diterapkan. null = sama dengan server.
  const [draft, setDraft] = createSignal<string[] | null>(null);

  const serverList = () => blocked() ?? [];
  const current = () => draft() ?? serverList();
  const isBlocked = (id: string) => current().includes(id);

  const toggle = (id: string, on: boolean) =>
    setDraft(on ? [...current().filter((x) => x !== id), id] : current().filter((x) => x !== id));

  const nameOf = (id: string) => all()?.blocked_services.find((s) => s.id === id)?.name ?? id;
  const changes = createMemo(() =>
    diffSets(serverList().map(nameOf), current().map(nameOf), { added: 'Now blocked', removed: 'No longer blocked' }),
  );

  const applier = useConfigApply(changes, async () => {
    await api.blockedServicesSet(current());
    await refetch();
    setDraft(null);

    return 'Blocked services updated.';
  });

  /** Grup dengan daftar layanannya, disaring oleh pencarian, grup kosong disembunyikan. */
  const groups = createMemo(() => {
    const q = search().trim().toLowerCase();
    const data = all();
    if (!data) return [];

    return data.groups
      .map((g) => ({
        group: g,
        services: data.blocked_services.filter(
          (s) => s.group_id === g.id && (!q || s.name.toLowerCase().includes(q)),
        ),
      }))
      .filter((g) => g.services.length > 0);
  });

  return (
    <div class="blocked">
      <Card title="Blocked services">
        <p class="blocked__hint">Blocks the chosen services for every client. Pick services, then review and apply.</p>
        <TextField
          label="Search services"
          leadingIcon="search"
          value={search()}
          onInput={(e) => setSearch(e.currentTarget.value)}
        />
        <Show when={blocked()}>
          {(list) => (
            <p class="blocked__count">
              {list().length} service{list().length === 1 ? '' : 's'} blocked
            </p>
          )}
        </Show>
      </Card>

      <Show when={all()} fallback={<Skeleton label="services" lines={4} />}>
        <Show when={groups().length > 0} fallback={<p class="blocked__empty">No services match “{search()}”.</p>}>
          <For each={groups()}>
            {(g) => (
              <section class="blocked__group">
                <h2 class="blocked__group-title">{groupLabel(g.group.id)}</h2>
                <div class="blocked__grid">
                  <For each={g.services}>
                    {(service) => (
                      <div class="blocked-tile">
                        <img class="blocked-tile__icon" src={iconSrc(service)} alt="" />
                        <span class="blocked-tile__name">{service.name}</span>
                        <Switch
                          label={`Block ${service.name}`}
                          checked={isBlocked(service.id)}
                                          onChange={(on) => toggle(service.id, on)}
                        />
                      </div>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </Show>
      </Show>

      <ConfigApplyBar
        phase={applier.phase()}
        changes={changes()}
        warnings={['Blocked services apply to every client, including devices that rely on them.']}
        error={applier.error()}
        note={applier.note()}
        onApply={applier.run}
        onDiscard={() => setDraft(null)}
      />
    </div>
  );
};
