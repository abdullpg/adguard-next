import { createSignal } from 'solid-js';
import { derivePhase, errorText, signature, type FieldChange, type LastResult } from './configApply';

/**
 * Cabang reaktif dari pola draft/applying/applied/failed. `apply` harus menunggu jawaban backend dan
 * memuat ulang konfigurasi dasar sebelum selesai, supaya "applied" berarti server sudah memakainya.
 */
export const useConfigApply = (changes: () => FieldChange[], apply: () => Promise<string | void>) => {
  const [applying, setApplying] = createSignal(false);
  const [last, setLast] = createSignal<LastResult>(null);
  const [error, setError] = createSignal('');
  const [note, setNote] = createSignal('');

  const phase = () => derivePhase(changes(), applying(), last());

  /** true bila backend menerima perubahan. */
  const run = async () => {
    const sig = signature(changes());
    setApplying(true);
    setError('');
    try {
      setNote((await apply()) || 'Changes applied.');
      setLast({ kind: 'applied', sig });

      return true;
    } catch (err) {
      setError(errorText(err, 'The server rejected the change.'));
      setLast({ kind: 'failed', sig });

      return false;
    } finally {
      setApplying(false);
    }
  };

  return { phase, error, note, run };
};
