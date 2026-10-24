import { For, Show, createSignal } from 'solid-js';
import { Button, Card, Chip, TextField } from '@adguard/ui';

type Props = {
  /** "blocklist" atau "allowlist", untuk teks form. */
  kind: string;
  onAdd: (name: string, url: string) => Promise<void>;
  onCancel: () => void;
};

const HTTP_URL = /^https?:\/\/\S+$/i;

type Preset = { name: string; url: string };

/**
 * Daftar yang bisa langsung diisi, dikelompokkan per sumber. Alamat AdGuard dan
 * registry dipakai apa adanya; EasyList dan EasyPrivacy langsung dari easylist.to.
 * Pastikan server bisa mengakses alamatnya.
 */
const PRESET_GROUPS: { label: string; presets: Preset[] }[] = [
  {
    label: 'AdGuard',
    presets: [
      { name: 'AdGuard DNS filter', url: 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_1.txt' },
      { name: 'AdGuard Base', url: 'https://filters.adtidy.org/extension/ublock/filters/2.txt' },
      { name: 'AdGuard Mobile Ads', url: 'https://filters.adtidy.org/extension/ublock/filters/11.txt' },
      { name: 'AdGuard Tracking Protection', url: 'https://filters.adtidy.org/extension/ublock/filters/3.txt' },
      { name: 'AdGuard Annoyances', url: 'https://filters.adtidy.org/extension/ublock/filters/14.txt' },
    ],
  },
  {
    label: 'Third-party',
    presets: [
      { name: 'AdAway Default Blocklist', url: 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt' },
      { name: 'EasyList', url: 'https://easylist.to/easylist/easylist.txt' },
      { name: 'EasyPrivacy', url: 'https://easylist.to/easylist/easyprivacy.txt' },
      { name: 'OISD Big', url: 'https://big.oisd.nl' },
      { name: 'Steven Black Unified Hosts', url: 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts' },
    ],
  },
  {
    label: 'Indonesia',
    presets: [
      { name: 'IDN: ABPindo', url: 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_22.txt' },
    ],
  },
  {
    label: 'Security',
    presets: [
      { name: 'Malicious URL Blocklist (URLHaus)', url: 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_11.txt' },
      { name: 'Phishing URL Blocklist (PhishTank, OpenPhish)', url: 'https://adguardteam.github.io/HostlistsRegistry/assets/filter_30.txt' },
    ],
  },
];

/** Form untuk menambah daftar filter. URL harus http atau https. */
export const AddBlocklistForm = (props: Props) => {
  const [name, setName] = createSignal('');
  const [url, setUrl] = createSignal('');
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  const submit = async (e: SubmitEvent) => {
    e.preventDefault();
    if (!name().trim()) {
      setError('Give the list a name.');

      return;
    }
    if (!HTTP_URL.test(url().trim())) {
      setError('The address must start with http:// or https://.');

      return;
    }

    setBusy(true);
    setError('');
    try {
      await props.onAdd(name().trim(), url().trim());
    } catch {
      setError('Could not add the list. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={`Add ${props.kind}`}>
      <form class="add-blocklist" onSubmit={submit} novalidate>
        <Show when={props.kind === 'blocklist'}>
          <For each={PRESET_GROUPS}>
            {(group) => (
              <div class="add-blocklist__presets" role="group" aria-label={`Popular lists: ${group.label}`}>
                <span class="add-blocklist__group">{group.label}</span>
                <For each={group.presets}>
                  {(p) => (
                    <Chip selected={url() === p.url} onClick={() => { setName(p.name); setUrl(p.url); }}>
                      {p.name}
                    </Chip>
                  )}
                </For>
              </div>
            )}
          </For>
        </Show>
        <TextField id="blocklist-name" name="name" label="Name" value={name()} onInput={(e) => setName(e.currentTarget.value)} />
        <TextField
          id="blocklist-url"
          name="url"
          label="Address (https://…)"
          value={url()}
          onInput={(e) => setUrl(e.currentTarget.value)}
          error={error() || undefined}
        />
        <div class="add-blocklist__actions">
          <Button variant="text" onClick={props.onCancel} disabled={busy()}>Cancel</Button>
          <Button type="submit" variant="filled" loading={busy()} disabled={busy()}>{`Add ${props.kind}`}</Button>
        </div>
      </form>
    </Card>
  );
};
