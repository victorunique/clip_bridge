import { Upload } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { formatBytes } from '../../utils/format.js';
import { Button } from '../ui/Button.js';

interface FileDropZoneProps {
  stagedFiles: readonly File[];
  onAddFiles: (files: readonly File[]) => void;
  onClearStaged: () => void;
  onSendFiles: () => void;
}

export function FileDropZone({
  stagedFiles,
  onAddFiles,
  onClearStaged,
  onSendFiles,
}: FileDropZoneProps) {
  const { t, i18n } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) onAddFiles(list);
  };

  return (
    <div className="mt-5 border-t border-[var(--cb-border)] pt-4">
      <input
        ref={inputRef}
        type="file"
        multiple
        aria-label={t('composer.chooseFiles')}
        data-testid="file-picker-input"
        className="sr-only"
        onChange={(e) => {
          const list = Array.from(e.target.files ?? []);
          if (list.length > 0) onAddFiles(list);
          e.target.value = '';
        }}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
          dragging
            ? 'border-[var(--cb-primary)] bg-[var(--cb-bg)]'
            : 'border-[var(--cb-control-border)]'
        }`}
      >
        <Button variant="secondary" onClick={() => inputRef.current?.click()}>
          <Upload size={16} aria-hidden="true" />
          {t('composer.chooseFiles')}
        </Button>
        <p className="mt-2 text-xs text-[var(--cb-muted)]">{t('composer.dropOrPaste')}</p>
      </div>

      {stagedFiles.length > 0 && (
        <div className="mt-3 space-y-2 rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">
              {t('composer.stagedFiles', { count: stagedFiles.length })}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClearStaged}>
                {t('composer.clearStaged')}
              </Button>
              <Button variant="primary" onClick={onSendFiles} data-testid="send-files-btn">
                {t('composer.sendButton')}
              </Button>
            </div>
          </div>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs tabular-nums text-[var(--cb-muted)]">
            {stagedFiles.map((f, idx) => (
              <li key={`${f.name}-${idx}`} className="flex justify-between gap-2 truncate">
                <span className="truncate">{f.name}</span>
                <span>{formatBytes(f.size, i18n.language)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
