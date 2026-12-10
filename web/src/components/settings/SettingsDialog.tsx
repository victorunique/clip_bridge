import type { QuotaResponseDto, SessionInfoDto } from '@clipbridge/shared';
import { LogOut, ShieldAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import type { ThemePreference } from '../../hooks/useTheme.js';
import { formatBytes, formatLocalDateTime } from '../../utils/format.js';
import { Button } from '../ui/Button.js';
import { ConfirmDialog } from '../ui/ConfirmDialog.js';
import { LanguageSelect } from '../ui/LanguageSelect.js';

interface SettingsDialogProps {
  open: boolean;
  session: SessionInfoDto;
  quota: QuotaResponseDto | null;
  theme: ThemePreference;
  onThemeChange: (next: ThemePreference) => void;
  onClose: () => void;
  onLogout: () => Promise<void>;
  onRevokeAll: () => Promise<void>;
}

function QuotaSummarySection({ quota }: { quota: QuotaResponseDto | null }) {
  const { t, i18n } = useTranslation();
  const fileRatio =
    quota && quota.fileCap > 0 ? (quota.fileUsed + quota.fileReserved) / quota.fileCap : 0;
  const textRatio = quota && quota.textCap > 0 ? quota.textUsed / quota.textCap : 0;
  const isHigh = fileRatio >= 0.8 || textRatio >= 0.8;

  return (
    <section className="space-y-1 border-t border-[var(--cb-border)] pt-4 text-sm">
      <h3 className="font-semibold">{t('settings.quotaHeading')}</h3>
      {quota ? (
        <>
          <p className="tabular-nums text-[var(--cb-muted)]">
            {t('settings.quotaFile', {
              used: formatBytes(quota.fileUsed, i18n.language),
              reserved: formatBytes(quota.fileReserved, i18n.language),
              cap: formatBytes(quota.fileCap, i18n.language),
            })}
          </p>
          <p className="tabular-nums text-[var(--cb-muted)]">
            {t('settings.quotaText', {
              used: formatBytes(quota.textUsed, i18n.language),
              cap: formatBytes(quota.textCap, i18n.language),
            })}
          </p>
          <p className="text-xs tabular-nums text-[var(--cb-muted)]">
            {t('settings.quotaOps', {
              month: quota.operationBudget.monthUtc,
              aUsed: quota.operationBudget.classAAttempted,
              aCap: quota.operationBudget.classALimit,
              bUsed: quota.operationBudget.classBAttempted,
              bCap: quota.operationBudget.classBLimit,
            })}
          </p>
          {isHigh && (
            <p className="text-xs font-medium text-[var(--cb-warning)]">
              {t('settings.quotaHighWarning')}
            </p>
          )}
        </>
      ) : (
        <p className="text-[var(--cb-muted)]">{t('settings.quotaUnavailable')}</p>
      )}
      <p className="text-xs text-[var(--cb-muted)]">{t('settings.quotaNote')}</p>
    </section>
  );
}

function SettingsContent({
  session,
  quota,
  theme,
  busy,
  onThemeChange,
  onLogout,
  onAskRevoke,
}: {
  session: SessionInfoDto;
  quota: QuotaResponseDto | null;
  theme: ThemePreference;
  busy: boolean;
  onThemeChange: (next: ThemePreference) => void;
  onLogout: () => void;
  onAskRevoke: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
      <div className="space-y-3">
        <LanguageSelect id="settings-lang-select" />
        <div className="flex items-center gap-2 text-sm text-[var(--cb-muted)]">
          <label htmlFor="theme-select">{t('settings.theme')}</label>
          <select
            id="theme-select"
            value={theme}
            onChange={(e) => onThemeChange(e.target.value as ThemePreference)}
            className="cb-input px-2 py-1 text-sm"
          >
            <option value="system">{t('settings.themeSystem')}</option>
            <option value="light">{t('settings.themeLight')}</option>
            <option value="dark">{t('settings.themeDark')}</option>
          </select>
        </div>
      </div>
      <QuotaSummarySection quota={quota} />
      <section className="space-y-2 border-t border-[var(--cb-border)] pt-4 text-sm">
        <h3 className="font-semibold">{t('settings.sessionHeading')}</h3>
        <p className="tabular-nums text-[var(--cb-muted)]">
          {t('settings.sessionExpires', {
            time: formatLocalDateTime(session.expiresAt, i18n.language),
          })}
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button variant="secondary" busy={busy} onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" />
            {t('auth.logout')}
          </Button>
          <Button variant="danger" busy={busy} onClick={onAskRevoke}>
            <ShieldAlert size={16} aria-hidden="true" />
            {t('auth.revokeAll')}
          </Button>
        </div>
      </section>
      <section className="space-y-1 border-t border-[var(--cb-border)] pt-4 text-xs text-[var(--cb-muted)]">
        <h3 className="text-sm font-semibold text-[var(--cb-fg)]">
          {t('settings.privacyHeading')}
        </h3>
        <p>{t('settings.privacyNote')}</p>
      </section>
    </div>
  );
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { t } = useTranslation();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const { open, onClose } = props;
  useModalFocus(open && !confirmRevoke, dialogRef);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmRevoke) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, confirmRevoke, onClose]);

  if (!props.open) return null;

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
    >
      <div
        ref={dialogRef}
        className="cb-card flex h-full w-full flex-col overflow-hidden rounded-none sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-[12px]"
      >
        <header className="flex items-center justify-between border-b border-[var(--cb-border)] px-4 py-3">
          <h2 id="settings-dialog-title" className="text-lg font-semibold">
            {t('settings.heading')}
          </h2>
          <Button variant="ghost" onClick={props.onClose} aria-label={t('app.close')}>
            <X size={20} />
          </Button>
        </header>
        <SettingsContent
          session={props.session}
          quota={props.quota}
          theme={props.theme}
          busy={busy}
          onThemeChange={props.onThemeChange}
          onLogout={() => void runAction(props.onLogout)}
          onAskRevoke={() => setConfirmRevoke(true)}
        />
      </div>
      <ConfirmDialog
        open={confirmRevoke}
        title={t('auth.revokeAllConfirmTitle')}
        body={t('auth.revokeAllConfirmBody')}
        confirmLabel={t('auth.revokeAll')}
        busy={busy}
        onCancel={() => setConfirmRevoke(false)}
        onConfirm={() => void runAction(props.onRevokeAll)}
      />
    </div>
  );
}
