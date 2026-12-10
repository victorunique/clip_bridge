import type { SessionInfoDto } from '@clipbridge/shared';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiClientError } from '../../api/client.js';
import { Button } from '../ui/Button.js';
import { LanguageSelect } from '../ui/LanguageSelect.js';

interface UnlockPageProps {
  initialReasonKey?: string;
  onUnlocked: (session: SessionInfoDto) => void;
}

function useUnlockSubmit(onUnlocked: (session: SessionInfoDto) => void) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const submit = async (password: string, remember: boolean): Promise<boolean> => {
    setBusy(true);
    setErrorText(null);
    try {
      onUnlocked(await api.unlock(password, remember));
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 429 && err.retryAfter) {
        setErrorText(t('auth.rateLimitedWait', { seconds: err.retryAfter }));
      } else {
        setErrorText(
          t(err instanceof ApiClientError ? err.messageKey : 'errors.serviceUnavailable'),
        );
      }
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, errorText, submit };
}

function PasswordInputRow({
  value,
  show,
  hasError,
  onChange,
  onToggle,
}: {
  value: string;
  show: boolean;
  hasError: boolean;
  onChange: (v: string) => void;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      <label htmlFor="master-password" className="block text-sm font-medium">
        {t('auth.passwordLabel')}
      </label>
      <div className="mt-1 flex gap-2">
        <input
          id="master-password"
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="current-password"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? 'unlock-error' : undefined}
          className="cb-input min-w-0 flex-1 px-3 py-2 text-base"
        />
        <Button
          variant="secondary"
          onClick={onToggle}
          aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
        >
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </Button>
      </div>
    </div>
  );
}

function RememberCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-5 w-5 accent-[var(--cb-primary)]"
      />
      <span>
        <span className="block font-medium">{t('auth.rememberLabel')}</span>
        <span className="block text-xs text-[var(--cb-muted)]">{t('auth.rememberHint')}</span>
      </span>
    </label>
  );
}

export function UnlockPage({ initialReasonKey, onUnlocked }: UnlockPageProps) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const { busy, errorText, submit } = useUnlockSubmit(onUnlocked);
  const displayError = errorText ?? (initialReasonKey ? t(initialReasonKey) : null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    if (await submit(password, remember)) setPassword('');
  };

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="cb-card w-full max-w-[420px] p-6">
        <div className="flex items-center gap-2 text-[var(--cb-primary)]">
          <Lock size={20} aria-hidden="true" />
          <span className="text-sm font-semibold">{t('app.name')}</span>
        </div>
        <h1 className="mt-3 text-2xl font-semibold leading-tight">{t('auth.title')}</h1>
        <p className="mt-2 text-sm text-[var(--cb-muted)]">{t('auth.description')}</p>
        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <PasswordInputRow
            value={password}
            show={showPassword}
            hasError={Boolean(displayError)}
            onChange={setPassword}
            onToggle={() => setShowPassword((prev) => !prev)}
          />
          <RememberCheckbox checked={remember} onChange={setRemember} />
          {displayError && (
            <div
              id="unlock-error"
              role="alert"
              className="rounded-lg border border-[var(--cb-danger)] p-3 text-sm text-[var(--cb-danger)]"
            >
              {displayError}
            </div>
          )}
          <Button type="submit" variant="primary" busy={busy} className="w-full">
            {busy ? t('auth.unlockingButton') : t('auth.unlockButton')}
          </Button>
        </form>
        <div className="mt-6 border-t border-[var(--cb-border)] pt-4">
          <LanguageSelect id="unlock-lang-select" />
        </div>
      </div>
    </main>
  );
}
