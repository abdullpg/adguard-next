import { Button } from '@adguard/ui';

type Props = {
  enabled: boolean;
  /** Sisa durasi jeda dalam ms, 0 jika tidak dijeda. */
  pausedMs: number;
  onPause: () => void;
  onResume: () => void;
  updatedAt: string;
};

/** Kontrol jeda di header kartu modul; status "on" sudah tampil di app bar. */
export const ProtectionCard = (props: Props) => (
  <div class="protection__row">
    {props.enabled ? (
      <Button variant="text" icon="pause" onClick={props.onPause}>
        Pause for 30 min
      </Button>
    ) : (
      <>
        <span class="protection__meta">{props.updatedAt}</span>
        <Button variant="filled" icon="play_arrow" onClick={props.onResume}>
          Resume now
        </Button>
      </>
    )}
  </div>
);
