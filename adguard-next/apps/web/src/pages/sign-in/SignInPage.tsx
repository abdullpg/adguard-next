import { createSignal } from 'solid-js';
import { api, ApiError } from '@adguard/api-client';
import { Banner, Dialog } from '@adguard/ui';
import { SignInForm, type SignInValues } from './SignInForm';
import './sign-in.css';

type Props = { onSignedIn: () => void };

const failureText = (err: unknown) => {
  if (err instanceof ApiError && err.status === 429) return 'Too many attempts. Wait a few minutes before trying again.';
  if (err instanceof ApiError) return 'Invalid username or password.';

  return 'Cannot reach the server. Check that Sluice is running.';
};

export const SignInPage = (props: Props) => {
  const [message, setMessage] = createSignal('');
  const [forgotOpen, setForgotOpen] = createSignal(false);

  const handleSubmit = async (values: SignInValues) => {
    setMessage('');
    try {
      await api.login(values.username, values.password);
      props.onSignedIn();
    } catch (err) {
      setMessage(failureText(err));
    }
  };

  return (
    <main class="sign-in">
      <section class="sign-in__card">
        <header class="sign-in__brand">
          <div class="sign-in__logo material-symbols-rounded" aria-hidden="true">shield</div>
          <h1 class="sign-in__title">Sign in to Sluice</h1>
          <p class="sign-in__sub">Use the administrator account of this server.</p>
        </header>
        <div class="sign-in__alert">
          {message() && <Banner message={message()} tone="error" />}
        </div>
        <SignInForm onSubmit={handleSubmit} onForgot={() => setForgotOpen(true)} onEdit={() => setMessage('')} />
      </section>

      <Dialog open={forgotOpen()} onClose={() => setForgotOpen(false)} title="Forgot your password?">
        <p class="sign-in__help">
          Sluice has no email reset: there is no mail service, and the password is stored only as a hash on the server.
          Someone with access to the server's files can set a new one.
        </p>
        <ol class="sign-in__steps">
          <li>Stop the Sluice service.</li>
          <li>
            Create a bcrypt hash of the new password, for example <code>htpasswd -B -n -b USERNAME NEWPASSWORD</code>.
            Keep the part after the colon.
          </li>
          <li>
            Open <code>AdGuardHome.yaml</code> in the working directory Sluice was started with, and replace the
            <code>password</code> value of your user under <code>users:</code> with that hash.
          </li>
          <li>Start the service and sign in.</li>
        </ol>
        <p class="sign-in__help">
          After repeated wrong passwords, sign-in is blocked for a while (the block_auth_min setting, 15 minutes by default). Waiting is enough; nothing needs to be reset.
        </p>
      </Dialog>
    </main>
  );
};
