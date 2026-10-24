import { createMemo, createSignal } from 'solid-js';
import { Card } from '@adguard/ui';
import { RuleImpactPanel, type ImpactState } from './RuleImpactPanel';
import { api } from '@adguard/api-client';
import { ConfigApplyBar } from '../../../app/ConfigApplyBar';
import { diffSets } from '../../../app/configApply';
import { useConfigApply } from '../../../app/useConfigApply';
import './CustomRulesCard.css';

type Props = {
  /** Aturan yang tersimpan di server. */
  rules: string[];
  /** Mengambil ulang data halaman; ditunggu supaya "applied" berarti server sudah memakainya. */
  onSaved: () => unknown;
};

const parse = (text: string) => text.split('\n').map((r) => r.trim()).filter((r) => r.length > 0);

/** Edit aturan kustom. Satu aturan per baris. Menerapkan mengganti seluruh daftar di server, jadi ditinjau dulu. */
export const CustomRulesCard = (props: Props) => {
  const [text, setText] = createSignal(props.rules.join('\n'));

  const [impact, setImpact] = createSignal<ImpactState>({ status: 'idle' });
  // Analisis hanya membaca. Dijalankan saat dialog tinjauan dibuka, untuk teks yang sedang ditinjau.
  const analyze = async () => {
    setImpact({ status: 'loading' });
    try {
      setImpact({ status: 'ready', data: await api.ruleImpact(parse(text())) });
    } catch (err) {
      setImpact({ status: 'error', message: err instanceof Error ? err.message.slice(0, 200) : '' });
    }
  };

  const changes = createMemo(() =>
    diffSets(parse(props.rules.join('\n')), parse(text()), { added: 'Rule added', removed: 'Rule removed' }),
  );

  const applier = useConfigApply(changes, async () => {
    const rules = parse(text());
    await api.filteringSetRules(rules);
    await props.onSaved();

    return `Saved ${rules.length} rule${rules.length === 1 ? '' : 's'}.`;
  });

  return (
    <Card title="Custom rules">
      <p class="rules__hint">Adblock and hosts syntax. One rule per line. Lines starting with ! are comments.</p>
      <textarea
        class="rules__input"
        spellcheck={false}
        aria-label="Custom user rules"
        rows={10}
        value={text()}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <details class="rules__syntax">
        <summary>Syntax reference</summary>
        <ul>
          <li><code>||domain^</code> block domain and subdomains</li>
          <li><code>@@||domain^</code> unblock (exception)</li>
          <li><code>! comment</code> ignored remark</li>
        </ul>
      </details>
      <ConfigApplyBar
        phase={applier.phase()}
        changes={changes()}
        warnings={['This replaces the whole rule list on the server. A rule such as ||example.org^ blocks that domain for every client at once.']}
        error={applier.error()}
        note={applier.note()}
        onApply={applier.run}
        onDiscard={() => setText(props.rules.join('\n'))}
        onReview={() => void analyze()}
      >
        <RuleImpactPanel state={impact()} />
      </ConfigApplyBar>
    </Card>
  );
};
