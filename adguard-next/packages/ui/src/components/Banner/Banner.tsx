import { type JSX, Show } from 'solid-js';
import { Button } from '../Button/Button';
import { Icon } from '../Icon/Icon';
import './Banner.css';

export type BannerTone = 'info' | 'success' | 'warning' | 'error';

/** Ikon membedakan tingkat keparahan tanpa hanya mengandalkan warna. */
const ICONS: Record<BannerTone, string> = { info: 'info', success: 'check_circle', warning: 'warning', error: 'error' };

type Props = { message: string; tone?: BannerTone; action?: { label: string; onClick: () => void } };

/**
 * Nada bila tidak diberikan: pesan yang diawali kata galat ("Could not…", "Cannot…", "Failed…") dibaca
 * sebagai error, pesan yang diawali "Saved/Applied/Updated…" sebagai sukses, selain itu info netral.
 * Sebelumnya semua banner berwarna merah, sehingga pesan sukses dan "Loading…" tampak seperti galat.
 */
export const toneOf = (message: string): BannerTone => {
  if (/^(could not|cannot|can't|couldn't|failed|error|unable|unusual|validation failed|save failed)/i.test(message)) return 'error';
  if (/^(saved|updated|rolled back|applied|deleted|masked)\b|\b(saved|applied|updated|enabled|disabled|added|removed)\.?$/i.test(message)) return 'success';

  return 'info';
};

/** Pesan status di area konten, misalnya koneksi ke server terputus. */
export const Banner = (props: Props): JSX.Element => {
  const tone = () => props.tone ?? toneOf(props.message);

  return (
    <div class={`banner banner--${tone()}`} role={tone() === 'error' ? 'alert' : 'status'}>
      <Icon name={ICONS[tone()]} />
      <span class="banner__message">{props.message}</span>
      <Show when={props.action}>
        {(action) => (
          <Button variant="text" onClick={action().onClick}>
            {action().label}
          </Button>
        )}
      </Show>
    </div>
  );
};
