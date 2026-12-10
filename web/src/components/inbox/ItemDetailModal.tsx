import type { ItemDetailDto } from '@clipbridge/shared';
import { Check, Copy, Download, Hash, Link2, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import { formatBytes, formatLocalDateTime } from '../../utils/format.js';
import { ImagePreview } from '../preview/ImagePreview.js';
import { Button } from '../ui/Button.js';
import { ConfirmDialog } from '../ui/ConfirmDialog.js';

interface ItemDetailModalProps {
  item: ItemDetailDto | null;
  busyCode: boolean;
  busyDelete: boolean;
  onClose: () => void;
  onGenerateCode: (id: string) => void;
  onDelete: (id: string) => void;
}

function DetailActions({
  item,
  busyCode,
  onCopy,
  onDownloadStarted,
  onGenerateCode,
  onAskDelete,
}: {
  item: ItemDetailDto;
  busyCode: boolean;
  onCopy: (value: string) => void;
  onDownloadStarted: () => void;
  onGenerateCode: (id: string) => void;
  onAskDelete: () => void;
}) {
  const { t } = useTranslation();
  const privateLink = `${window.location.origin}/?item=${item.id}`;
  return (
    <div className="flex flex-wrap gap-2">
      {item.text !== undefined && (
        <Button variant="primary" onClick={() => onCopy(item.text ?? '')}>
          <Copy size={16} aria-hidden="true" />
          {t('detail.copyButton')}
        </Button>
      )}
      {item.kind === 'file' && (
        <a
          href={`/api/items/${item.id}/file`}
          download={item.name}
          onClick={onDownloadStarted}
          data-testid="download-file-link"
          className="cb-touch inline-flex items-center justify-center gap-2 rounded-[8px] border border-transparent bg-[var(--cb-primary)] px-4 py-2 text-sm font-medium text-[var(--cb-on-primary)] transition-opacity hover:opacity-90"
        >
          <Download size={16} aria-hidden="true" />
          {t('detail.downloadFile')}
        </a>
      )}
      <Button variant="secondary" onClick={() => onCopy(privateLink)}>
        <Link2 size={16} aria-hidden="true" />
        {t('detail.copyPrivateLink')}
      </Button>
      {!item.code && (
        <Button variant="secondary" busy={busyCode} onClick={() => onGenerateCode(item.id)}>
          <Hash size={16} aria-hidden="true" />
          {t('detail.generateCode')}
        </Button>
      )}
      <Button variant="secondary" onClick={onAskDelete}>
        <Check size={16} aria-hidden="true" />
        {t('detail.pickedUpAndDelete')}
      </Button>
      <Button variant="danger" onClick={onAskDelete}>
        <Trash2 size={16} aria-hidden="true" />
        {t('detail.deleteButton')}
      </Button>
    </div>
  );
}

function DetailFeedback({
  copyState,
  downloadStarted,
}: {
  copyState: 'idle' | 'ok' | 'manual';
  downloadStarted: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      {copyState === 'ok' && (
        <p role="status" className="text-sm text-[var(--cb-success)]">
          {t('detail.copied')}
        </p>
      )}
      {copyState === 'manual' && (
        <p role="alert" className="text-sm text-[var(--cb-warning)]">
          {t('detail.copyFailed')}
        </p>
      )}
      {downloadStarted && (
        <p role="status" className="text-sm text-[var(--cb-success)]">
          {t('detail.downloadStarted')}
        </p>
      )}
    </>
  );
}

function DetailBody({
  item,
  copyState,
  downloadStarted,
  busyCode,
  onCopy,
  onDownloadStarted,
  onGenerateCode,
  onAskDelete,
}: {
  item: ItemDetailDto;
  copyState: 'idle' | 'ok' | 'manual';
  downloadStarted: boolean;
  busyCode: boolean;
  onCopy: (value: string) => void;
  onDownloadStarted: () => void;
  onGenerateCode: (id: string) => void;
  onAskDelete: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-[var(--cb-muted)]">
        <span>{formatBytes(item.sizeBytes, i18n.language)}</span>
        <span>
          {t('inbox.createdAt', { time: formatLocalDateTime(item.createdAt, i18n.language) })}
        </span>
        <span>
          {t('inbox.expiresAt', { time: formatLocalDateTime(item.expiresAt, i18n.language) })}
        </span>
      </p>
      {item.kind === 'file' && item.mime?.startsWith('image/') && (
        <ImagePreview itemId={item.id} filename={item.name || item.id} />
      )}
      {item.text !== undefined && (
        <pre
          data-testid="item-detail-text"
          className="max-h-[45vh] overflow-auto rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-3 font-mono text-sm whitespace-pre-wrap break-words select-all"
        >
          {item.text}
        </pre>
      )}
      <DetailFeedback copyState={copyState} downloadStarted={downloadStarted} />
      <DetailActions
        item={item}
        busyCode={busyCode}
        onCopy={onCopy}
        onDownloadStarted={onDownloadStarted}
        onGenerateCode={onGenerateCode}
        onAskDelete={onAskDelete}
      />
      {item.code && (
        <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-3">
          <p className="text-xs text-[var(--cb-muted)]">{t('detail.pickupCode')}</p>
          <p
            data-testid="item-pickup-code"
            className="mt-1 font-mono text-2xl font-bold tracking-widest"
          >
            {item.code}
          </p>
        </div>
      )}
      <p className="text-xs text-[var(--cb-muted)]">{t('detail.privateLinkHint')}</p>
    </div>
  );
}

export function ItemDetailModal(props: ItemDetailModalProps) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState<'idle' | 'ok' | 'manual'>('idle');
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const { item, onClose } = props;
  useModalFocus(Boolean(item) && !confirmOpen, dialogRef);

  useEffect(() => {
    setCopyState('idle');
    setDownloadStarted(false);
    setConfirmOpen(false);
  }, [item?.id]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, confirmOpen, onClose]);

  if (!props.item) return null;

  const copyText = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState('ok');
    } catch {
      setCopyState('manual');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-dialog-title"
    >
      <div
        ref={dialogRef}
        className="cb-card flex h-full w-full flex-col overflow-hidden rounded-none sm:h-auto sm:max-h-[90vh] sm:max-w-[720px] sm:rounded-[12px]"
      >
        <header className="flex items-center justify-between border-b border-[var(--cb-border)] px-4 py-3">
          <h2 id="detail-dialog-title" className="truncate text-lg font-semibold">
            {props.item.name || t('detail.heading')}
          </h2>
          <Button variant="ghost" onClick={props.onClose} aria-label={t('app.close')}>
            <X size={20} />
          </Button>
        </header>
        <DetailBody
          item={props.item}
          copyState={copyState}
          downloadStarted={downloadStarted}
          busyCode={props.busyCode}
          onCopy={(v) => void copyText(v)}
          onDownloadStarted={() => setDownloadStarted(true)}
          onGenerateCode={props.onGenerateCode}
          onAskDelete={() => setConfirmOpen(true)}
        />
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title={t('detail.deleteConfirmTitle')}
        body={t('detail.deleteConfirmBody')}
        confirmLabel={t('detail.deleteButton')}
        busy={props.busyDelete}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => props.onDelete(props.item!.id)}
      />
    </div>
  );
}
