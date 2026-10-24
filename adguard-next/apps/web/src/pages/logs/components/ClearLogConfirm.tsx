import { Button } from '@adguard/ui';

type Props = { onConfirm: () => void; onCancel: () => void };

/** Konfirmasi sebaris untuk aksi destruktif. Tidak memakai modal agar tetap sederhana. */
export const ClearLogConfirm = (props: Props) => (
  <div class="logs__confirm" role="alertdialog" aria-label="Confirm clear query log">
    <span>Delete all query log entries? This cannot be undone.</span>
    <div class="logs__confirm-actions">
      <Button variant="text" onClick={props.onCancel}>Cancel</Button>
      <Button variant="danger" onClick={props.onConfirm}>Clear log</Button>
    </div>
  </div>
);
