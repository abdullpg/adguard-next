import { Show, createSignal } from 'solid-js';
import { api } from '@adguard/api-client';
import { Button, Card, TextField } from '@adguard/ui';
import { RuleImpactPanel, type ImpactState } from './RuleImpactPanel';

/** Uji sebuah daftar terhadap query 7 hari terakhir sebelum menambahkannya. */
export const ListTestCard = (props: { onAdd: (name: string, url: string) => Promise<void> }) => {
  const [url, setUrl] = createSignal('');
  const [state, setState] = createSignal<ImpactState>({ status: 'idle' });
  const [adding, setAdding] = createSignal(false);
  const valid = () => /^https?:\/\/\S+$/.test(url().trim());

  const test = async (e: Event) => {
    e.preventDefault();
    if (!valid()) return;
    const tested = url().trim();
    setState({ status: 'loading' });
    try {
      const data = await api.listImpact(tested);
      if (url().trim() === tested) setState({ status: 'ready', data });
    } catch {
      setState({ status: 'error', message: 'Check that the address is a filter list and that this server can reach it.' });
    }
  };

  const add = async () => {
    setAdding(true);
    try {
      await props.onAdd(new URL(url().trim()).pathname.split('/').pop() || new URL(url().trim()).host, url().trim());
      setUrl('');
      setState({ status: 'idle' });
    } catch {
      setState({ status: 'error', message: 'The list could not be added. It may already be there.' });
    } finally {
      setAdding(false);
    }
  };

  return (
    <Card title="Test a list before adding it" hint="Nothing changes. Sluice downloads the list and checks what it would have blocked in the last 7 days.">
      <form class="filters__test" onSubmit={test}>
        <TextField id="list-test-url" label="List address" placeholder="https://example.com/list.txt" value={url()} onInput={(e) => { setUrl(e.currentTarget.value); setState({ status: 'idle' }); }} />
        <Button type="submit" variant="tonal" loading={state().status === 'loading'} disabled={!valid() || state().status === 'loading'}>Test</Button>
      </form>
      <Show when={state().status !== 'idle'}>
        <RuleImpactPanel state={state()} />
      </Show>
      <Show when={state().status === 'ready'}>
        <div>
          <Button variant="filled" icon="add" loading={adding()} disabled={adding()} onClick={() => void add()}>Add this list</Button>
        </div>
      </Show>
    </Card>
  );
};
