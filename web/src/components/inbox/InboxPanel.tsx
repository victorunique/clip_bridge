import { isValidLocatorCode, type ItemFilter, type ItemSummaryDto } from '@clipbridge/shared';
import { RefreshCw, Search } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBytes, formatLocalDateTime } from '../../utils/format.js';
import { Button } from '../ui/Button.js';

interface InboxPanelProps {
  items: readonly ItemSummaryDto[];
  filter: ItemFilter;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  errorKey: string | null;
  codeErrorKey: string | null;
  activeUploadCount: number;
  onFilterChange: (next: ItemFilter) => void;
  onRefresh: () => void;
  onLoadMore: () => void;
  onOpenItem: (id: string) => void;
  onLookupCode: (code: string) => void;
  onSwitchToSend: () => void;
}

function InboxRow({
  item,
  locale,
  onOpen,
}: {
  item: ItemSummaryDto;
  locale: string;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <li className="border-b border-[var(--cb-border)] py-3 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{item.name || item.id}</p>
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--cb-muted)]">
            <span>{formatBytes(item.sizeBytes, locale)}</span>
            <span>
              {t('inbox.createdAt', { time: formatLocalDateTime(item.createdAt, locale) })}
            </span>
            <span>
              {t('inbox.expiresAt', { time: formatLocalDateTime(item.expiresAt, locale) })}
            </span>
            {item.code && <span className="font-mono font-semibold">#{item.code}</span>}
          </p>
        </div>
        <Button variant="secondary" onClick={() => onOpen(item.id)}>
          {t('inbox.openDetails')}
        </Button>
      </div>
    </li>
  );
}

function CodeLookupForm({
  codeErrorKey,
  onLookupCode,
}: {
  codeErrorKey: string | null;
  onLookupCode: (code: string) => void;
}) {
  const { t } = useTranslation();
  const [codeInput, setCodeInput] = useState('');
  const [localErr, setLocalErr] = useState<string | null>(null);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!isValidLocatorCode(trimmed)) {
      setLocalErr(t('errors.badRequest'));
      return;
    }
    setLocalErr(null);
    onLookupCode(trimmed);
  };

  const errText = localErr ?? (codeErrorKey ? t(codeErrorKey) : null);

  return (
    <>
      <form onSubmit={handleSubmit} className="mt-4 flex flex-wrap gap-2">
        <label htmlFor="pickup-code-input" className="sr-only">
          {t('inbox.codeLabel')}
        </label>
        <input
          id="pickup-code-input"
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={codeInput}
          onChange={(e) => setCodeInput(e.target.value)}
          placeholder={t('inbox.codePlaceholder')}
          className="cb-input min-w-0 flex-1 px-3 py-2 font-mono text-sm"
        />
        <Button type="submit" variant="secondary">
          <Search size={16} aria-hidden="true" />
          {t('inbox.findButton')}
        </Button>
      </form>
      {errText && (
        <p role="alert" className="mt-2 text-sm text-[var(--cb-danger)]">
          {errText}
        </p>
      )}
    </>
  );
}

function InboxBody(props: {
  items: readonly ItemSummaryDto[];
  filter: ItemFilter;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  errorKey: string | null;
  onLoadMore: () => void;
  onOpenItem: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  if (props.errorKey) {
    return (
      <div
        role="alert"
        className="mt-4 rounded-lg border border-[var(--cb-danger)] p-3 text-sm text-[var(--cb-danger)]"
      >
        {t(props.errorKey)}
      </div>
    );
  }
  if (!props.loading && props.items.length === 0) {
    return (
      <p className="mt-6 text-center text-sm text-[var(--cb-muted)]">
        {props.filter === 'all' ? t('inbox.emptyTitle') : t('inbox.filterEmptyTitle')}
      </p>
    );
  }
  return (
    <>
      <ul className="mt-4 divide-y divide-[var(--cb-border)]">
        {props.items.map((item) => (
          <InboxRow key={item.id} item={item} locale={i18n.language} onOpen={props.onOpenItem} />
        ))}
      </ul>
      {props.hasMore && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" busy={props.loadingMore} onClick={props.onLoadMore}>
            {props.loadingMore ? t('inbox.loadingMore') : t('inbox.loadMore')}
          </Button>
        </div>
      )}
    </>
  );
}

const FILTER_TABS: ReadonlyArray<{ kind: ItemFilter; labelKey: string }> = [
  { kind: 'all', labelKey: 'inbox.filterAll' },
  { kind: 'text', labelKey: 'inbox.filterText' },
  { kind: 'image', labelKey: 'inbox.filterImage' },
  { kind: 'file', labelKey: 'inbox.filterFile' },
];

export function InboxPanel(props: InboxPanelProps) {
  const { t } = useTranslation();
  return (
    <section className="cb-card min-w-0 p-4 sm:p-6" aria-labelledby="inbox-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="inbox-heading" className="text-lg font-semibold">
          {t('inbox.heading')}
        </h2>
        <div className="flex items-center gap-2">
          {props.activeUploadCount > 0 && (
            <Button
              variant="secondary"
              onClick={props.onSwitchToSend}
              className="min-[900px]:hidden"
            >
              {t('uploads.activeSummary', { count: props.activeUploadCount })}
            </Button>
          )}
          <Button variant="secondary" onClick={props.onRefresh} busy={props.loading}>
            <RefreshCw size={16} aria-hidden="true" />
            {t('inbox.refresh')}
          </Button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label={t('inbox.heading')}>
        {FILTER_TABS.map(({ kind, labelKey }) => (
          <Button
            key={kind}
            role="tab"
            aria-selected={props.filter === kind}
            variant={props.filter === kind ? 'primary' : 'secondary'}
            onClick={() => props.onFilterChange(kind)}
          >
            {t(labelKey)}
          </Button>
        ))}
      </div>
      <CodeLookupForm codeErrorKey={props.codeErrorKey} onLookupCode={props.onLookupCode} />
      <InboxBody
        items={props.items}
        filter={props.filter}
        loading={props.loading}
        loadingMore={props.loadingMore}
        hasMore={props.hasMore}
        errorKey={props.errorKey}
        onLoadMore={props.onLoadMore}
        onOpenItem={props.onOpenItem}
      />
    </section>
  );
}
