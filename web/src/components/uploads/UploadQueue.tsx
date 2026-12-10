import { RotateCcw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { QueueStatus, UploadTask } from '../../hooks/useUploadQueue.js';
import { formatBytes } from '../../utils/format.js';
import { Button } from '../ui/Button.js';

interface UploadQueueProps {
  tasks: readonly UploadTask[];
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onDismiss: (localId: string) => void;
}

function isRowActive(status: QueueStatus): boolean {
  return (
    status === 'queued' ||
    status === 'uploading' ||
    status === 'retrying' ||
    status === 'finalizing'
  );
}

function computePercent(task: UploadTask): number {
  if (task.totalBytes === 0) {
    return task.status === 'success' || task.status === 'finalizing' ? 100 : 0;
  }
  return Math.min(100, Math.round((task.progressBytes / task.totalBytes) * 100));
}

function getStatusText(
  task: UploadTask,
  percent: number,
  t: (k: string, o?: Record<string, unknown>) => string,
): string {
  const map: Partial<Record<QueueStatus, string>> = {
    queued: t('uploads.queued'),
    uploading: t('uploads.uploading', { percent }),
    retrying: t('uploads.retrying', { attempt: task.attempt }),
    finalizing: t('uploads.finalizing'),
    success: t('uploads.success'),
    cancelled: t('uploads.cancelled'),
  };
  return map[task.status] ?? t(task.errorKey ?? 'errors.serviceUnavailable');
}

function getStatusTone(status: QueueStatus): string {
  if (status === 'error') return 'text-[var(--cb-danger)]';
  if (status === 'success') return 'text-[var(--cb-success)]';
  return 'text-[var(--cb-muted)]';
}

function UploadRow({
  task,
  onCancel,
  onRetry,
  onDismiss,
}: {
  task: UploadTask;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const percent = computePercent(task);
  const isActive = isRowActive(task.status);

  return (
    <li
      className="space-y-2 border-b border-[var(--cb-border)] py-3 last:border-b-0"
      data-testid="upload-row"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{task.file.name}</p>
          <p className="text-xs tabular-nums text-[var(--cb-muted)]">
            {formatBytes(task.totalBytes, i18n.language)}
          </p>
        </div>
        <div className="flex gap-1">
          {task.status === 'error' && (
            <Button variant="secondary" onClick={() => onRetry(task.localId)}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('uploads.retry')}
            </Button>
          )}
          {isActive ? (
            <Button variant="ghost" onClick={() => onCancel(task.localId)}>
              <X size={16} aria-hidden="true" />
              {t('uploads.cancel')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => onDismiss(task.localId)}
              aria-label={t('uploads.dismiss')}
            >
              <X size={16} />
            </Button>
          )}
        </div>
      </div>
      {isActive && (
        <progress
          value={percent}
          max={100}
          aria-label={task.file.name}
          className="h-2 w-full overflow-hidden rounded accent-[var(--cb-primary)]"
        />
      )}
      <p
        role={task.status === 'error' ? 'alert' : 'status'}
        className={`text-xs ${getStatusTone(task.status)}`}
      >
        {getStatusText(task, percent, t)}
      </p>
    </li>
  );
}

export function UploadQueue({ tasks, onCancel, onRetry, onDismiss }: UploadQueueProps) {
  const { t } = useTranslation();
  if (tasks.length === 0) return null;

  return (
    <section className="cb-card mt-4 p-4 sm:p-6" aria-labelledby="upload-queue-heading">
      <h3 id="upload-queue-heading" className="text-base font-semibold">
        {t('uploads.heading')}
      </h3>
      <ul className="mt-2">
        {tasks.map((task) => (
          <UploadRow
            key={task.localId}
            task={task}
            onCancel={onCancel}
            onRetry={onRetry}
            onDismiss={onDismiss}
          />
        ))}
      </ul>
    </section>
  );
}
