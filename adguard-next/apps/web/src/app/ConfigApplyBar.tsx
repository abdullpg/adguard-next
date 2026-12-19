import { For, Show, createSignal, type JSX } from 'solid-js';
import { Button, Dialog, Snackbar, StatusPill, type PillTone } from '@adguard/ui';
import { PHASE_LABEL, type ApplyPhase, type FieldChange } from './configApply';
import './config-apply.css';

const TONE: Record<ApplyPhase, PillTone> = {
  clean: 'off',
  draft: 'warning',
  applying: 'allowed',
  applied: 'on',
  failed: 'blocked',
};

const ICON: Record<ApplyPhase, string> = {
  clean: 'check',
  draft: 'edit',
  applying: 'sync',
  applied: 'check_circle',
  failed: 'error',
};

type Props = {
  phase: ApplyPhase;
  changes: FieldChange[];
  /** Masalah validasi yang harus dibereskan sebelum bisa diterapkan. */
  problems?: string[];
  /** Peringatan yang ditampilkan di dialog tinjauan, misalnya risiko terkunci dari panel. */
  warnings?: string[];
  /** Galat dari backend untuk percobaan terakhir. */
  error?: string;
  /** Catatan hasil sukses dari backend. */
  note?: string;
  onApply: () => Promise<boolean>;
  onDiscard: () => void;
  /** Dipanggil saat dialog tinjauan dibuka, misalnya untuk memuat analisis dampak. */
  onReview?: () => void;
  /** Konten tambahan di dialog tinjauan, di bawah daftar perubahan. */
  children?: JSX.Element;
};

/**
 * Bilah di bawah form: status, ringkasan perubahan, dan tombol Review. Dialog tinjauan menampilkan
 * sebelum -> sesudah dan hanya menutup setelah backend menjawab sukses; bila gagal tetap terbuka
 * dengan pesan galat, dan konfigurasi sebelumnya tetap berlaku.
 */
export const ConfigApplyBar = (props: Props) => {
  const [open, setOpen] = createSignal(false);

  const confirm = async () => {
    if (await props.onApply()) setOpen(false);
  };

  const blocked = () => (props.problems?.length ?? 0) > 0;

  return (
    <>
      <Show when={props.phase === 'applied' && props.note}>
        <Snackbar message={props.note!} />
      </Show>
      <Show when={props.phase !== 'clean' && props.phase !== 'applied'}>
        <footer class="apply-bar" aria-live="polite">
          <StatusPill tone={TONE[props.phase]} label={PHASE_LABEL[props.phase]} icon={ICON[props.phase]} />
          <span class="apply-bar__text">
            {props.changes.length} {props.changes.length === 1 ? 'change' : 'changes'}
            <Show when={props.phase === 'failed' && props.error}>
              <span class="apply-bar__error"> {props.error}</span>
            </Show>
          </span>
          <Show when={props.phase === 'draft' || props.phase === 'failed'}>
            <Button variant="text" onClick={props.onDiscard}>Discard</Button>
            <Button variant="filled" disabled={blocked()} onClick={() => { setOpen(true); props.onReview?.(); }}>Review &amp; apply</Button>
          </Show>
        </footer>
      </Show>

      <Dialog open={open()} onClose={() => props.phase !== 'applying' && setOpen(false)} title="Review changes">
        <Show when={open()}>
          <div class="apply-review">
            <ul class="apply-review__list">
              <For each={props.changes}>
                {(c) => (
                  <li>
                    <span class="apply-review__label">{c.label}</span>
                    <span class="apply-review__before">{c.before}</span>
                    <span class="apply-review__after">{c.after}</span>
                  </li>
                )}
              </For>
            </ul>
            {props.children}
            <For each={props.warnings ?? []}>{(w) => <p class="apply-review__warn">{w}</p>}</For>
            <Show when={props.phase === 'failed' && props.error}>
              <p class="apply-review__error" role="alert">
                {props.error} Your previous settings are still active.
              </p>
            </Show>
            <div class="apply-review__actions">
              <Button variant="text" disabled={props.phase === 'applying'} onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="filled" loading={props.phase === 'applying'} disabled={props.phase === 'applying'} onClick={() => void confirm()}>
                {props.phase === 'applying' ? 'Applying…' : 'Apply changes'}
              </Button>
            </div>
          </div>
        </Show>
      </Dialog>
    </>
  );
};
