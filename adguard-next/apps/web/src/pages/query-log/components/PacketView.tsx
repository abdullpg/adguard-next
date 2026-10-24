import { For, Show, createMemo, createResource, createSignal } from 'solid-js';
import { Button, Chip, Icon } from '@adguard/ui';
import { api, type Packet, type PacketNode } from '@adguard/api-client';
import { fromBase64, hexRows, hexText } from './packet';
import './PacketView.css';

type Range = readonly [number, number];

const Tree = (props: { nodes: PacketNode[]; depth: number; selected: Range | null; onSelect: (r: Range) => void }) => (
  <ul class="packet__tree" role={props.depth === 0 ? 'tree' : 'group'}>
    <For each={props.nodes}>
      {(n) => {
        const isSel = () => props.selected?.[0] === n.start && props.selected?.[1] === n.end;
        const line = (
          <button type="button" class="packet__node" classList={{ 'is-selected': isSel() }} onClick={() => props.onSelect([n.start, n.end])}>
            {n.label}
          </button>
        );

        return (
          <li role="treeitem" aria-selected={isSel()}>
            <Show when={n.children?.length} fallback={line}>
              <details open={props.depth < 1}>
                <summary>{line}</summary>
                <Tree nodes={n.children!} depth={props.depth + 1} selected={props.selected} onSelect={props.onSelect} />
              </details>
            </Show>
          </li>
        );
      }}
    </For>
  </ul>
);

type Result = { p?: Packet; err?: string };

const EXPERT_ICON = { chat: 'chat', note: 'info', warning: 'warning' } as const;

/** Pesan DNS tersimpan satu query, dibaca seperti panel detail Wireshark: pohon, hex, dan catatan ahli. */
export const PacketView = (props: { time: string }) => {
  const [which, setWhich] = createSignal<'answer' | 'original'>('answer');
  const [sel, setSel] = createSignal<Range | null>(null);
  const [copied, setCopied] = createSignal(false);
  const [pkt] = createResource(which, (w) => api.queryPacket(props.time, w).then(
      (p): Result => ({ p }),
      (e: unknown): Result => ({ err: e instanceof Error ? e.message : 'Could not load the packet.' }),
    ),
  );

  const bytes = createMemo(() => {
    const r = pkt();

    return r?.p ? fromBase64(r.p.bytes) : new Uint8Array();
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hexText(bytes()));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Salin gagal tanpa izin clipboard; pengguna bisa memilih teks hex secara manual.
    }
  };

  return (
    <section class="packet" aria-label="DNS packet">
      <Show when={pkt()} fallback={<p class="packet__hint">Loading the stored response…</p>}>
        {(r) => (
          <Show when={r().p} fallback={<p class="packet__hint" role="alert">{r().err}</p>}>
            {(p) => (
              <>
                <div class="packet__meta">
                  <span>{p().length} bytes</span>
                  <span>{p().protocol || 'plain'}</span>
                  <Show when={p().upstream}><span>via {p().upstream}</span></Show>
                  <span>{p().cached ? 'cache' : `${p().elapsed_ms.toFixed(1)} ms`}</span>
                  <Show when={p().ecs}><span>ECS {p().ecs}</span></Show>
                </div>

                <Show when={p().has_original}>
                  <div class="packet__source" role="group" aria-label="Which response">
                    <Chip selected={which() === 'answer'} onClick={() => { setSel(null); setWhich('answer'); }}>Sent to client</Chip>
                    <Chip selected={which() === 'original'} onClick={() => { setSel(null); setWhich('original'); }}>From upstream</Chip>
                  </div>
                </Show>

                <Show when={p().expert.length > 0}>
                  <ul class="packet__expert" aria-label="Expert information">
                    <For each={p().expert}>
                      {(e) => (
                        <li class={`packet__expert-item is-${e.severity}`}>
                          <Icon name={EXPERT_ICON[e.severity]} size={18} />
                          <span class="packet__sev">{e.severity}</span> {e.summary}
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>

                <Tree nodes={p().tree} depth={0} selected={sel()} onSelect={setSel} />

                <div class="packet__hexhead">
                  <span>Bytes</span>
                  <Button variant="text" icon="content_copy" onClick={copy}>{copied() ? 'Copied' : 'Copy hex'}</Button>
                </div>
                <div class="packet__hex" role="img" aria-label={`${bytes().length} bytes of the DNS message in hexadecimal`}>
                  <For each={hexRows(bytes(), sel())}>
                    {(row) => (
                      <div class="packet__row">
                        <span class="packet__off">{row.offset}</span>
                        <span class="packet__cells">
                          <For each={row.cells}>{(c) => <span classList={{ 'is-selected': c.selected }}>{c.hex}</span>}</For>
                        </span>
                        <span class="packet__ascii">
                          <For each={row.cells}>{(c) => <span classList={{ 'is-selected': c.selected }}>{c.ascii}</span>}</For>
                        </span>
                      </div>
                    )}
                  </For>
                </div>
              </>
            )}
          </Show>
        )}
      </Show>
    </section>
  );
};
