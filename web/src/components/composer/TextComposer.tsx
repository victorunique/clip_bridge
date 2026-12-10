import {
  LIMITS,
  utf8ByteLength,
  type AllowedTtlSeconds,
  type ItemDetailDto,
} from '@clipbridge/shared';
import { Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiClientError } from '../../api/client.js';
import { Button } from '../ui/Button.js';
import { FileDropZone } from './FileDropZone.js';

interface TextComposerProps {
  draft: string;
  ttlSeconds: AllowedTtlSeconds;
  stagedFiles: readonly File[];
  onDraftChange: (value: string) => void;
  onTtlChange: (value: AllowedTtlSeconds) => void;
  onAddFiles: (files: readonly File[]) => void;
  onClearStaged: () => void;
  onSendFiles: () => void;
  onSent: (item: ItemDetailDto) => void;
  onUnauthorised: () => void;
}

type ComposerStatus = { kind: 'ok' | 'err'; text: string } | null;

function useTextSubmit(props: TextComposerProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ComposerStatus>(null);

  const submit = async (byteSize: number) => {
    if (props.draft.length === 0)
      return setStatus({ kind: 'err', text: t('composer.textEmptyError') });
    if (byteSize > LIMITS.MAX_TEXT_BYTES)
      return setStatus({ kind: 'err', text: t('composer.textTooLargeError') });
    setBusy(true);
    setStatus(null);
    try {
      const created = await api.createText(props.draft, props.ttlSeconds, crypto.randomUUID());
      props.onDraftChange('');
      setStatus({ kind: 'ok', text: t('composer.sentSuccess') });
      props.onSent(created);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) return props.onUnauthorised();
      setStatus({
        kind: 'err',
        text: t(err instanceof ApiClientError ? err.messageKey : 'errors.serviceUnavailable'),
      });
    } finally {
      setBusy(false);
    }
  };
  return { busy, status, submit };
}

function TtlControls({
  ttlSeconds,
  busy,
  onTtlChange,
}: {
  ttlSeconds: AllowedTtlSeconds;
  busy: boolean;
  onTtlChange: (v: AllowedTtlSeconds) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-[140px] flex-1">
        <label htmlFor="ttl-select" className="block text-sm font-medium">
          {t('composer.ttlLabel')}
        </label>
        <select
          id="ttl-select"
          value={ttlSeconds}
          onChange={(e) => onTtlChange(Number(e.target.value) as AllowedTtlSeconds)}
          className="cb-input mt-1 w-full px-3 py-2 text-sm"
        >
          <option value={LIMITS.TTL_1H_SECONDS}>{t('composer.ttl1h')}</option>
          <option value={LIMITS.TTL_24H_SECONDS}>{t('composer.ttl24h')}</option>
          <option value={LIMITS.TTL_7D_SECONDS}>{t('composer.ttl7d')}</option>
        </select>
      </div>
      <Button type="submit" variant="primary" busy={busy} className="w-full sm:w-auto">
        <Send size={16} aria-hidden="true" />
        {busy ? t('composer.sendingButton') : t('composer.sendButton')}
      </Button>
    </div>
  );
}

export function TextComposer(props: TextComposerProps) {
  const { t } = useTranslation();
  const { busy, status, submit } = useTextSubmit(props);
  const byteSize = utf8ByteLength(props.draft);
  const overLimit = byteSize > LIMITS.MAX_TEXT_BYTES;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void submit(byteSize);
  };

  return (
    <section className="cb-card min-w-0 p-4 sm:p-6" aria-labelledby="composer-heading">
      <h2 id="composer-heading" className="text-lg font-semibold">
        {t('composer.heading')}
      </h2>
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="text-composer-input" className="block text-sm font-medium">
            {t('composer.textLabel')}
          </label>
          <textarea
            id="text-composer-input"
            rows={7}
            value={props.draft}
            onChange={(e) => props.onDraftChange(e.target.value)}
            placeholder={t('composer.textPlaceholder')}
            aria-invalid={overLimit || undefined}
            className="cb-input mt-1 w-full resize-y p-3 font-mono text-sm leading-relaxed"
          />
          <p
            className={`mt-1 text-xs tabular-nums ${overLimit ? 'font-medium text-[var(--cb-danger)]' : 'text-[var(--cb-muted)]'}`}
          >
            {t('composer.byteCount', {
              used: (byteSize / 1024).toFixed(1),
              max: LIMITS.MAX_TEXT_BYTES / 1024,
            })}
          </p>
        </div>
        <TtlControls ttlSeconds={props.ttlSeconds} busy={busy} onTtlChange={props.onTtlChange} />
        {status && (
          <div
            role={status.kind === 'err' ? 'alert' : 'status'}
            aria-live="polite"
            className={`rounded-lg border p-3 text-sm ${status.kind === 'err' ? 'border-[var(--cb-danger)] text-[var(--cb-danger)]' : 'border-[var(--cb-success)] text-[var(--cb-success)]'}`}
          >
            {status.text}
          </div>
        )}
      </form>
      <FileDropZone
        stagedFiles={props.stagedFiles}
        onAddFiles={props.onAddFiles}
        onClearStaged={props.onClearStaged}
        onSendFiles={props.onSendFiles}
      />
    </section>
  );
}
