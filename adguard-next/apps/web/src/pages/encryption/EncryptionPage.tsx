import { Show, createEffect, createMemo, createResource, createSignal, on } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, TextField, Skeleton, Snackbar, StatusPill } from '@adguard/ui';
import { api, type TlsConfig } from '@adguard/api-client';
import { ConfigApplyBar } from '../../app/ConfigApplyBar';
import { diffFields } from '../../app/configApply';
import { useConfigApply } from '../../app/useConfigApply';
import { Qr } from './Qr';
import { certDaysLeft } from './expiry';
import './encryption.css';

type Form = {
  enabled: boolean;
  server_name: string;
  force_https: boolean;
  port_https: string;
  certificate_path: string;
  private_key_path: string;
};

const toForm = (c: TlsConfig): Form => ({
  enabled: c.enabled,
  server_name: c.server_name,
  force_https: c.force_https,
  port_https: String(c.port_https),
  certificate_path: c.certificate_path,
  private_key_path: c.private_key_path,
});

/** Halaman enkripsi: DoH di /dns-query lewat HTTPS. DoT dan DoQ dimatikan di UI ini. */
export const EncryptionPage = () => {
  const [tls, { refetch }] = createResource(() => api.tlsStatus());
  const [form, setForm] = createSignal<Form | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');

  createEffect(on(tls, (c) => c && setForm(toForm(c))));

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => (f ? { ...f, [key]: value } : f));

  /** Gabungkan status server dengan isian form. Field yang tidak ada di form dikirim apa adanya. */
  const payload = (): TlsConfig | null => {
    const base = tls();
    const f = form();
    if (!base || !f) return null;
    return { ...base, ...f, port_https: Number(f.port_https) || 0 };
  };

  const validate = async () => {
    const p = payload();
    if (!p) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await api.tlsValidate(p);
      setMessage(res.warning_validation || 'Certificate and key are valid.');
    } catch {
      setError('Validation failed. Check the file paths and try again.');
    } finally {
      setBusy(false);
    }
  };

  const yn = (v: boolean) => (v ? 'On' : 'Off');
  const view = (f: Form) => ({ ...f, enabled: yn(f.enabled), force_https: yn(f.force_https) });
  const changes = createMemo(() => {
    const c = tls();
    const f = form();
    if (!c || !f) return [];

    return diffFields(view(toForm(c)), view(f), {
      enabled: 'DNS-over-HTTPS',
      force_https: 'Redirect HTTP to HTTPS',
      server_name: 'Server name',
      port_https: 'HTTPS port',
      certificate_path: 'Certificate file path',
      private_key_path: 'Private key file path',
    });
  });

  const problems = () => {
    const f = form();
    const out: string[] = [];
    if (!f || !f.enabled) return out;
    const port = Number(f.port_https);
    if (!Number.isInteger(port) || port < 1 || port > 65535) out.push('HTTPS port must be between 1 and 65535.');
    if (!f.certificate_path.trim()) out.push('Certificate file path is required.');
    if (!f.private_key_path.trim()) out.push('Private key file path is required.');

    return out;
  };

  const warnings = () => {
    const f = form();
    const out: string[] = [];
    if (f?.force_https && changes().some((c) => c.label === 'Redirect HTTP to HTTPS')) {
      out.push('Redirecting to HTTPS sends the admin panel to the HTTPS port. If the certificate is not trusted by your browser, you may not be able to open the panel until you turn this off in the config file.');
    }
    if (changes().length > 0) out.push('Restart Sluice after applying for DNS-over-HTTPS changes to take effect.');

    return out;
  };

  const applier = useConfigApply(changes, async () => {
    const p = payload();
    if (!p) throw new Error('Settings are not loaded yet.');
    const res = await api.tlsConfigure(p);
    await refetch();

    return res.warning_validation || 'Saved. Restart Sluice for DNS-over-HTTPS changes to take effect.';
  });

  const discard = () => {
    const c = tls();
    if (c) setForm(toForm(c));
  };

  const dohUrl = () => {
    const f = form();
    if (!f) return '';
    const host = f.server_name || '127.0.0.1';
    const port = Number(f.port_https) || 443;
    return port === 443 ? `https://${host}/dns-query` : `https://${host}:${port}/dns-query`;
  };

  const [generating, setGenerating] = createSignal(false);
  const [caPath, setCaPath] = createSignal('');
  const generate = async () => {
    const name = form()?.server_name.trim().toLowerCase() ?? '';
    setError('');
    if (!name) {
      setError('Enter a server name first, such as sluice.lan.');

      return;
    }
    setGenerating(true);
    try {
      const made = await api.tlsGenerate(name);
      setForm((f) => (f ? { ...f, server_name: name, certificate_path: made.certificate_path, private_key_path: made.private_key_path, enabled: true } : f));
      setCaPath(made.ca_path);
      setMessage('Certificate created. Review the changes below and apply them.');
    } catch {
      setError('Could not create the certificate. Use a plain name such as sluice.lan.');
    } finally {
      setGenerating(false);
    }
  };

  const daysLeft = () => certDaysLeft(tls()?.not_after);
  // Ponsel tidak bisa membuka alamat loopback komputer ini.
  const loopbackOnly = () => ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const profileUrl = () => {
    const host = tls()?.server_name;

    return host ? `${location.origin}/apple/doh.mobileconfig?host=${encodeURIComponent(host)}` : '';
  };

  return (
    <div class="encryption">
      <Show when={form()} fallback={<Skeleton label="encryption settings" lines={4} />}>
        {(f) => (
          <>
            <Show when={daysLeft() !== null && daysLeft()! < 30}>
              <Banner tone="warning" message={daysLeft()! < 0 ? 'The certificate has expired. Devices will refuse encrypted DNS until you replace it.' : `The certificate expires in ${daysLeft()} days. Create or install a new one before then.`} />
            </Show>

            <Card title="Encrypted DNS" action={<StatusPill tone={tls()?.enabled ? 'on' : 'off'} label={tls()?.enabled ? 'On' : 'Off'} />}>
              <p class="encryption__address">{dohUrl()}</p>
              <p class="encryption__hint">
                Put this address in the secure DNS setting of a browser.
                <Show when={daysLeft() !== null && daysLeft()! >= 0}> The certificate is valid for {daysLeft()} more days.</Show>
              </p>
              <div>
                <Button variant="text" icon="content_copy" onClick={() => void navigator.clipboard.writeText(dohUrl()).then(() => setMessage('Address copied.'), () => setError('Could not copy.'))}>Copy address</Button>
              </div>
              <ListItem
                headline="DNS-over-HTTPS"
                supporting="Takes effect after you apply and restart Sluice."
                trailing={<Switch label="Enable encryption" checked={f().enabled} onChange={(v) => set('enabled', v)} />}
              />
              <ListItem
                headline="Redirect HTTP to HTTPS"
                supporting="Send web admin traffic to HTTPS as soon as the certificate is in place."
                trailing={<Switch label="Force HTTPS" checked={f().force_https} onChange={(v) => set('force_https', v)} />}
              />
            </Card>

            <Card title="Set it up" hint="Three steps for a certificate on your own network.">
              <ol class="encryption__steps">
                <li>
                  <strong>Name the server and create the certificate</strong>
                  <div class="encryption__row">
                    <TextField id="tls-name" label="Server name" placeholder="sluice.lan" value={f().server_name} onInput={(e) => set('server_name', e.currentTarget.value)} />
                    <Button variant="filled" loading={generating()} disabled={generating()} onClick={() => void generate()}>Create certificate</Button>
                  </div>
                </li>
                <li>
                  <strong>Apply the changes, then restart Sluice</strong>
                  <p class="encryption__hint">The new file paths are filled in for you.</p>
                </li>
                <li>
                  <strong>Trust the certificate on each device</strong>
                  <p class="encryption__hint">
                    Download it and install it as a trusted root. It only works for this server name and this computer's addresses.
                    <Show when={caPath()}> Saved on the server as <code>{caPath()}</code>.</Show>
                  </p>
                  <a class="encryption__link" href="/control/tls/ca" download="sluice-ca.crt">Download certificate</a>
                </li>
              </ol>
            </Card>

            <Card title="Phones">
              <Show when={tls()?.enabled && profileUrl()} fallback={<p class="encryption__hint">Turn encrypted DNS on and set a server name to get the setup code.</p>}>
                <Show when={!loopbackOnly()} fallback={<p class="encryption__hint">You opened this panel on a loopback address, which a phone cannot reach. Make the panel listen on your network address and open it that way to get a code that works.</p>}>
                  <div class="encryption__phone">
                    <Qr text={profileUrl()} label="Setup profile for iPhone and iPad" />
                    <div>
                      <p><strong>iPhone and iPad.</strong> Scan the code, then install the profile in Settings. Install and trust the certificate first.</p>
                      <p><strong>Android.</strong> Its Private DNS setting needs DNS-over-TLS with a publicly trusted certificate, so it does not work with a local certificate. Use a browser with the address above instead.</p>
                    </div>
                  </div>
                </Show>
              </Show>
            </Card>

            <details class="encryption__advanced">
              <summary>Advanced: use your own certificate files</summary>
              <Card title="Server and certificate">
                <div class="encryption__fields">
                  <TextField id="tls-port" label="HTTPS port" value={f().port_https} onInput={(e) => set('port_https', e.currentTarget.value)} />
                  <TextField id="tls-cert" label="Certificate file path" value={f().certificate_path} onInput={(e) => set('certificate_path', e.currentTarget.value)} />
                  <TextField id="tls-key" label="Private key file path" value={f().private_key_path} onInput={(e) => set('private_key_path', e.currentTarget.value)} />
                </div>
                <p class="encryption__hint">Certificates are read from files on the server, so the private key never travels through the browser.</p>
                <div class="encryption__actions">
                  <Button variant="outlined" disabled={busy()} onClick={validate}>Validate</Button>
                </div>
              </Card>
            </details>

            <Show when={tls()}>
              {(c) => (
                <Card title="Certificate status">
                  <ListItem headline="Subject" trailing={<span>{c().subject || '—'}</span>} />
                  <ListItem headline="Issuer" trailing={<span>{c().issuer || '—'}</span>} />
                  <ListItem headline="Valid until" trailing={<span>{c().not_after && !c().not_after!.startsWith('0001-') ? new Date(c().not_after!).toLocaleString() : '—'}</span>} />
                  <ListItem
                    headline="Names"
                    trailing={<span>{c().dns_names && c().dns_names!.length > 0 ? c().dns_names!.join(', ') : '—'}</span>}
                  />
                </Card>
              )}
            </Show>
          </>
        )}
      </Show>

      <Show when={form()}>
        <ConfigApplyBar
          phase={applier.phase()}
          changes={changes()}
          problems={problems()}
          warnings={warnings()}
          error={applier.error()}
          note={applier.note()}
          onApply={applier.run}
          onDiscard={discard}
        />
        <Show when={problems().length > 0 && changes().length > 0}>
          <Banner message={problems().join(' ')} />
        </Show>
      </Show>

      <Show when={message()}>
        <Snackbar message={message()} />
      </Show>
      <Show when={error()}>
        <Banner message={error()} />
      </Show>
    </div>
  );
};
