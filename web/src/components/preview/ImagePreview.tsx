import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface ImagePreviewProps {
  itemId: string;
  filename: string;
}

export function ImagePreview({ itemId, filename }: ImagePreviewProps) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');

  useEffect(() => {
    setStatus('loading');
  }, [itemId]);

  if (status === 'failed') {
    return (
      <p
        role="status"
        data-testid="preview-unavailable"
        className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-4 text-center text-sm text-[var(--cb-muted)]"
      >
        {t('detail.previewUnavailable')}
      </p>
    );
  }

  return (
    <div className="rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-2">
      {status === 'loading' && (
        <p role="status" className="py-4 text-center text-xs text-[var(--cb-muted)]">
          {t('detail.previewLoading')}
        </p>
      )}
      <img
        src={`/api/items/${itemId}/preview`}
        alt={filename}
        data-testid="safe-image-preview"
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('failed')}
        className={`mx-auto max-h-[55vh] max-w-full rounded object-contain ${
          status === 'loaded' ? 'block' : 'hidden'
        }`}
      />
    </div>
  );
}
