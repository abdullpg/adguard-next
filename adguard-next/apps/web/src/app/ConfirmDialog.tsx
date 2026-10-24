import { Show, createSignal } from 'solid-js';
import { Button, Dialog } from '@adguard/ui';
import { errorText } from './configApply';

type Props = {
  open: boolean;
  title: string;
  /** Apa yang akan terjadi, dan apa yang tidak bisa dibatalkan. */
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onClose: () => void;
  /** Dipanggil saat dikonfirmasi. Dialog menutup hanya bila ini selesai tanpa melempar galat. */
  onConfirm: () => Promise<void>;
};

/** Konfirmasi tindakan berdampak. Tetap terbuka dengan pesan galat bila backend menolak. */
export const ConfirmDialog = (props: Props) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await props.onConfirm();
      props.onClose();
    } catch (err) {
      setError(errorText(err, 'The server did not accept this.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={props.open} onClose={() => !busy() && props.onClose()} title={props.title}>
      <Show when={props.open}>
        <div class="apply-review">
          <p>{props.body}</p>
          <Show when={error()}>
            <p class="apply-review__error" role="alert">{error()}</p>
          </Show>
          <div class="apply-review__actions">
            <Button variant="text" disabled={busy()} onClick={props.onClose}>Cancel</Button>
            <Button variant={props.danger ? 'danger' : 'filled'} loading={busy()} disabled={busy()} onClick={() => void confirm()}>
              {busy() ? 'Working…' : props.confirmLabel}
            </Button>
          </div>
        </div>
      </Show>
    </Dialog>
  );
};
