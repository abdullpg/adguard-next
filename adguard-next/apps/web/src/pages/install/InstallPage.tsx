import { Show, createEffect, createMemo, createSignal } from 'solid-js';
import { Button, Card, ProgressBar, TextField } from '@adguard/ui';
import { api, ApiError } from '@adguard/api-client';
import { passwordStrength } from './passwordStrength';
import './install.css';

type Props = { onFinish: () => void };

const STEPS = ['Admin account', 'Listen address'];
const ADDRESS = /^(\d{1,3}(\.\d{1,3}){3}|[^\s:]+):\d{1,5}$/;

/** Pisah "ip:port" menjadi bagian yang dipakai /install/configure. */
const splitAddress = (value: string) => {
  const idx = value.lastIndexOf(':');
  return { ip: value.slice(0, idx), port: Number(value.slice(idx + 1)) };
};

export const InstallPage = (props: Props) => {
  const [step, setStep] = createSignal(0);
  const [username, setUsername] = createSignal('admin');
  const [password, setPassword] = createSignal('');
  const [confirm, setConfirm] = createSignal('');
  const [web, setWeb] = createSignal('0.0.0.0:3000');
  const [dns, setDns] = createSignal('0.0.0.0:53');
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  const [submitError, setSubmitError] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  const strength = createMemo(() => passwordStrength(password()));

  // Isi alamat default dari server (IP dan port yang sebenarnya tersedia).
  createEffect(() => {
    api
      .installAddresses()
      .then((a) => {
        setWeb(`0.0.0.0:${a.web_port || 3000}`);
        setDns(`0.0.0.0:${a.dns_port || 53}`);
      })
      .catch(() => undefined);
  });

  const validateStep1 = () => {
    const next: Record<string, string> = {};
    if (!username().trim()) next.username = 'This field is required';
    if (password().length < 8) next.password = 'Use at least 8 characters';
    if (confirm() !== password()) next.confirm = 'Passwords do not match';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateStep2 = () => {
    const next: Record<string, string> = {};
    if (!ADDRESS.test(web().trim())) next.web = 'Use address:port, e.g. 0.0.0.0:3000';
    if (!ADDRESS.test(dns().trim())) next.dns = 'Use address:port, e.g. 0.0.0.0:53';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const finish = async () => {
    setBusy(true);
    setSubmitError('');
    try {
      await api.installConfigure({
        web: splitAddress(web().trim()),
        dns: splitAddress(dns().trim()),
        username: username().trim(),
        password: password(),
      });
      props.onFinish();
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Setup failed. Check the server log.');
    } finally {
      setBusy(false);
    }
  };

  const next = (e: SubmitEvent) => {
    e.preventDefault();
    if (step() === 0 && validateStep1()) setStep(1);
    else if (step() === 1 && validateStep2()) void finish();
  };

  return (
    <main class="install">
      <Card class="install__card">
        <header class="install__header">
          <span class="install__product">Sluice setup</span>
          <span class="install__step">
            Step {step() + 1} of {STEPS.length} · {STEPS[step()]}
          </span>
          <ProgressBar value={(step() + 1) / STEPS.length} label="Setup progress" />
        </header>

        <form class="install__form" novalidate onSubmit={next}>
          <Show when={step() === 0}>
            <TextField
              id="install-username"
              name="username"
              label="Username"
              value={username()}
              onInput={(e) => setUsername(e.currentTarget.value)}
              error={errors().username}
            />
            <TextField
              id="install-password"
              name="password"
              label="Password"
              type="password"
              autocomplete="new-password"
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
              error={errors().password}
            />
            <div class="install__strength">
              <ProgressBar value={strength().score} label="Password strength" tone={strength().score < 0.4 ? 'error' : 'primary'} />
              <span class="install__hint">Strength: {password() ? strength().label : '—'}</span>
            </div>
            <TextField
              id="install-confirm"
              name="confirm"
              label="Confirm password"
              type="password"
              autocomplete="new-password"
              value={confirm()}
              onInput={(e) => setConfirm(e.currentTarget.value)}
              error={errors().confirm}
            />
          </Show>

          <Show when={step() === 1}>
            <TextField
              id="install-web"
              name="web"
              label="Web interface address"
              value={web()}
              onInput={(e) => setWeb(e.currentTarget.value)}
              error={errors().web}
            />
            <TextField
              id="install-dns"
              name="dns"
              label="DNS server address"
              value={dns()}
              onInput={(e) => setDns(e.currentTarget.value)}
              error={errors().dns}
            />
            <span class="install__hint">Port 53 usually needs administrator rights on Linux.</span>
          </Show>

          <Show when={submitError()}>
            <span class="install__error" role="alert">{submitError()}</span>
          </Show>

          <div class="install__actions">
            <Show when={step() > 0}>
              <Button variant="text" onClick={() => setStep(step() - 1)} disabled={busy()}>
                Back
              </Button>
            </Show>
            <Button type="submit" variant="filled" loading={busy()} disabled={busy()}>
              {step() === STEPS.length - 1 ? 'Finish' : 'Next'}
            </Button>
          </div>
        </form>
      </Card>
    </main>
  );
};
