import { createSignal } from 'solid-js';
import { Button, IconButton, TextField } from '@adguard/ui';

export type SignInValues = { username: string; password: string };

type Props = {
  onSubmit: (values: SignInValues) => Promise<void> | void;
  onForgot: () => void;
  /** Dipanggil saat pengguna mengubah isian, supaya pesan gagal sebelumnya hilang. */
  onEdit?: () => void;
};
type Errors = Partial<Record<keyof SignInValues, string>>;

const REQUIRED = 'This field is required';

export const SignInForm = (props: Props) => {
  const [values, setValues] = createSignal<SignInValues>({ username: '', password: '' });
  const [errors, setErrors] = createSignal<Errors>({});
  const [showPassword, setShowPassword] = createSignal(false);
  const [loading, setLoading] = createSignal(false);

  // validateOn: 'input' — cek setiap kali nilai berubah
  const handleInput = (name: keyof SignInValues, value: string) => {
    props.onEdit?.();
    setValues((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: value.trim() ? undefined : REQUIRED }));
  };

  const handleSubmit = async (e: SubmitEvent) => {
    e.preventDefault();
    const current = values();
    const next: Errors = {
      username: current.username.trim() ? undefined : REQUIRED,
      password: current.password ? undefined : REQUIRED,
    };
    setErrors(next);
    if (next.username || next.password) {
      document.getElementById(next.username ? 'username' : 'password')?.focus();
      return;
    }

    setLoading(true);
    try {
      await props.onSubmit(current);
    } finally {
      setLoading(false);
    }
  };

  return (
    <form class="sign-in__form" novalidate autocomplete="on" onSubmit={handleSubmit}>
      <TextField
        id="username"
        name="username"
        label="Username"
        placeholder="Username"
        leadingIcon="person"
        autocomplete="username"
        autocapitalize="none"
        autofocus
        spellcheck={false}
        value={values().username}
        onInput={(e) => handleInput('username', e.currentTarget.value)}
        error={errors().username}
      />

      <TextField
        id="password"
        name="password"
        label="Password"
        placeholder="Password"
        leadingIcon="lock"
        type={showPassword() ? 'text' : 'password'}
        autocomplete="current-password"
        value={values().password}
        onInput={(e) => handleInput('password', e.currentTarget.value)}
        error={errors().password}
        trailing={
          <IconButton
            icon={showPassword() ? 'visibility_off' : 'visibility'}
            label={showPassword() ? 'Hide password' : 'Show password'}
            pressed={showPassword()}
            onClick={() => setShowPassword((s) => !s)}
          />
        }
      />

      <div class="sign-in__actions">
        <Button type="submit" variant="filled" class="sign-in__submit" loading={loading()}>
          Sign in
        </Button>
        <Button variant="text" class="sign-in__forgot" onClick={props.onForgot}>
          Forgot password?
        </Button>
      </div>
    </form>
  );
};
