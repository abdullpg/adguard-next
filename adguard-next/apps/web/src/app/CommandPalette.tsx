import { For, Show, createMemo, createSignal } from 'solid-js';
import { Button, Dialog, Icon } from '@adguard/ui';
import { filterCommands, type Command } from './commands';
import './command-palette.css';

type Props = {
  open: boolean;
  onClose: () => void;
  commands: Command[];
};

/** Ctrl/Cmd+K. Navigasi dan aksi bertipe; aksi yang mengubah proteksi meminta konfirmasi. */
export const CommandPalette = (props: Props) => {
  const [query, setQuery] = createSignal('');
  const [active, setActive] = createSignal(0);
  const [pending, setPending] = createSignal<Command | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const results = createMemo(() => filterCommands(props.commands, query()));

  const close = () => {
    setQuery('');
    setActive(0);
    setPending(null);
    setError('');
    props.onClose();
  };

  // Dialog ditutup hanya setelah backend menjawab; gagal = tetap terbuka dengan pesan.
  const execute = async (c: Command) => {
    setBusy(true);
    setError('');
    try {
      await c.run();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The action failed.');
    } finally {
      setBusy(false);
    }
  };

  const choose = (c: Command) => {
    if (c.confirm) setPending(c);
    else void execute(c);
  };

  const onKey = (e: KeyboardEvent) => {
    const n = results().length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (n ? (i + 1) % n : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (n ? (i - 1 + n) % n : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const c = results()[active()];
      if (c) choose(c);
    }
  };

  return (
    <Dialog open={props.open} onClose={close} title="Command palette">
      <Show when={props.open}>
        <Show
          when={pending()}
          fallback={
            <div class="palette" onKeyDown={onKey}>
              <label class="palette__field">
                <Icon name="search" size={20} />
                <input
                  class="palette__input"
                  type="text"
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="palette-list"
                  aria-activedescendant={results()[active()] ? `palette-${results()[active()].id}` : undefined}
                  aria-label="Search pages and actions"
                  placeholder="Search pages and actions"
                  autocomplete="off"
                  autofocus
                  value={query()}
                  onInput={(e) => {
                    setQuery(e.currentTarget.value);
                    setActive(0);
                  }}
                />
              </label>
              <Show when={error()}>
                <p class="palette__error" role="alert">{error()}</p>
              </Show>
              <ul class="palette__list" id="palette-list" role="listbox">
                <For each={results()} fallback={<li class="palette__empty">No matching page or action.</li>}>
                  {(c, i) => (
                    <li
                      id={`palette-${c.id}`}
                      role="option"
                      aria-selected={i() === active()}
                      class="palette__item"
                      classList={{ 'is-active': i() === active() }}
                      onMouseMove={() => setActive(i())}
                      onClick={() => choose(c)}
                    >
                      <Icon name={c.icon} size={20} />
                      <span class="palette__label">{c.label}</span>
                      <span class="palette__section">{c.section}</span>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          }
        >
          {(c) => (
            <div class="palette palette--confirm">
              <h3 class="palette__confirm-title">{c().label}?</h3>
              <p>{c().confirm}</p>
              <Show when={error()}>
                <p class="palette__error" role="alert">{error()}</p>
              </Show>
              <div class="palette__actions">
                <Button variant="text" onClick={() => setPending(null)} disabled={busy()}>Cancel</Button>
                <Button onClick={() => void execute(c())} disabled={busy()}>{busy() ? 'Applying…' : 'Confirm'}</Button>
              </div>
            </div>
          )}
        </Show>
      </Show>
    </Dialog>
  );
};
