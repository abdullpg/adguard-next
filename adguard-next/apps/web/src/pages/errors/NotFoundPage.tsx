import { Button } from '@adguard/ui';
import { navigate } from '../../app/router';
import './errors.css';

export const NotFoundPage = () => (
  <section class="empty">
    <h2 class="empty__title">This page does not exist.</h2>
    <Button variant="tonal" onClick={() => navigate('dashboard')}>
      Go to dashboard
    </Button>
  </section>
);
