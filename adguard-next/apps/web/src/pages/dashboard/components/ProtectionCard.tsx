import { Button, Card, StatusPill } from '@adguard/ui';

type Props = {
  enabled: boolean;
  /** Sisa durasi jeda dalam ms, 0 jika tidak dijeda. */
  pausedMs: number;
  onPause: () => void;
  onResume: () => void;
  updatedAt: string;
};

export const ProtectionCard = (props: Props) => (
  <Card class="protection">
    <div class="protection__row">
      <div class="protection__text">
        <StatusPill
          tone={props.enabled ? 'on' : 'off'}
          label={props.enabled ? 'Protection is on' : 'Protection is paused'}
          icon={props.enabled ? 'check_circle' : 'pause_circle'}
        />
        <span class="protection__meta">{props.updatedAt}</span>
      </div>
      {props.enabled ? (
        <Button variant="outlined" icon="pause" onClick={props.onPause}>
          Pause for 30 min
        </Button>
      ) : (
        <Button variant="filled" icon="play_arrow" onClick={props.onResume}>
          Resume now
        </Button>
      )}
    </div>
  </Card>
);
