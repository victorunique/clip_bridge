import { useTranslation } from 'react-i18next';
import { UnlockPage } from '../components/auth/UnlockPage.js';
import { Button } from '../components/ui/Button.js';
import { useSession } from '../hooks/useSession.js';
import { useTheme } from '../hooks/useTheme.js';
import { Workspace } from './Workspace.js';

function UnavailableView({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      <p role="alert" className="text-sm text-[var(--cb-danger)]">
        {t('errors.serviceUnavailable')}
      </p>
      <Button variant="primary" onClick={onRetry}>
        {t('app.retry')}
      </Button>
    </main>
  );
}

export function App() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const session = useSession();

  if (session.state.status === 'checking') {
    return (
      <main className="flex min-h-screen items-center justify-center p-4">
        <p role="status" className="text-sm text-[var(--cb-muted)]">
          {t('app.loading')}
        </p>
      </main>
    );
  }
  if (session.state.status === 'unavailable') {
    return <UnavailableView onRetry={() => void session.probe()} />;
  }
  if (session.state.status === 'locked') {
    return (
      <UnlockPage
        initialReasonKey={session.state.reasonKey}
        onUnlocked={session.markAuthenticated}
      />
    );
  }
  return (
    <Workspace
      session={session.state.session}
      pendingItemId={session.pendingItemId}
      theme={theme}
      onThemeChange={setTheme}
      onClearPendingItem={session.clearPendingItemId}
      onUnauthorised={session.handleUnauthorised}
      onLogout={session.logout}
      onRevokeAll={session.revokeAll}
    />
  );
}
