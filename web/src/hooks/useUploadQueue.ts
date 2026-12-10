import {
  computeTotalParts,
  LIMITS,
  type AllowedTtlSeconds,
  type ItemDetailDto,
} from '@clipbridge/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiClientError } from '../api/client.js';
import {
  computeRetryDelayMs,
  isRetryableError,
  sleepWithAbort,
  uploadPartXhr,
} from '../api/uploader.js';

export type QueueStatus =
  | 'queued'
  | 'uploading'
  | 'retrying'
  | 'finalizing'
  | 'success'
  | 'error'
  | 'cancelled';

export interface UploadTask {
  readonly localId: string;
  readonly file: File;
  readonly idempotencyKey: string;
  readonly ttlSeconds: AllowedTtlSeconds;
  readonly uploadId: string | null;
  readonly status: QueueStatus;
  readonly progressBytes: number;
  readonly totalBytes: number;
  readonly attempt: number;
  readonly errorKey: string | null;
  readonly createdItemId: string | null;
}

const MAX_RETRIES = 3;

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function isTaskActive(status: QueueStatus): boolean {
  return (
    status === 'queued' ||
    status === 'uploading' ||
    status === 'retrying' ||
    status === 'finalizing'
  );
}

async function uploadSinglePartWithRetry(params: {
  uploadId: string;
  partNo: number;
  chunk: Blob;
  confirmedBytes: number;
  signal: AbortSignal;
  onUpdate: (patch: Partial<UploadTask>) => void;
}): Promise<void> {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      await uploadPartXhr({
        uploadId: params.uploadId,
        partNo: params.partNo,
        chunk: params.chunk,
        signal: params.signal,
        onProgress: (loaded) => params.onUpdate({ progressBytes: params.confirmedBytes + loaded }),
      });
      return;
    } catch (err) {
      if (isAbortError(err) || attempt === MAX_RETRIES || !isRetryableError(err)) throw err;
      const retryAfter = err instanceof ApiClientError ? err.retryAfter : undefined;
      params.onUpdate({ status: 'retrying', attempt, progressBytes: params.confirmedBytes });
      await sleepWithAbort(computeRetryDelayMs(attempt, retryAfter), params.signal);
      params.onUpdate({ status: 'uploading' });
    }
  }
}

interface UploadSessionInfo {
  uploadId: string;
  partSize: number;
  totalParts: number;
  doneSet: Set<number>;
}

async function tryResumeExisting(task: UploadTask): Promise<UploadSessionInfo | null> {
  if (!task.uploadId) return null;
  try {
    const status = await api.getUploadStatus(task.uploadId);
    return {
      uploadId: task.uploadId,
      partSize: LIMITS.PART_SIZE_BYTES,
      totalParts: computeTotalParts(task.file.size),
      doneSet: new Set(status.doneParts),
    };
  } catch {
    return null;
  }
}

async function resolveUploadSession(
  task: UploadTask,
  onUpdate: (patch: Partial<UploadTask>) => void,
): Promise<UploadSessionInfo> {
  const resumed = await tryResumeExisting(task);
  if (resumed) return resumed;
  const created = await api.createUpload(
    {
      name: task.file.name,
      mime: task.file.type || null,
      sizeBytes: task.file.size,
      ttlSeconds: task.ttlSeconds,
    },
    task.idempotencyKey,
  );
  onUpdate({ uploadId: created.uploadId });
  return {
    uploadId: created.uploadId,
    partSize: created.partSize,
    totalParts: created.totalParts,
    doneSet: new Set(),
  };
}

async function uploadMissingParts(
  task: UploadTask,
  session: UploadSessionInfo,
  signal: AbortSignal,
  onUpdate: (patch: Partial<UploadTask>) => void,
): Promise<void> {
  let confirmed = 0;
  for (let partNo = 1; partNo <= session.totalParts; partNo++) {
    const start = (partNo - 1) * session.partSize;
    const end = Math.min(start + session.partSize, task.file.size);
    const partLen = end - start;
    if (!session.doneSet.has(partNo)) {
      await uploadSinglePartWithRetry({
        uploadId: session.uploadId,
        partNo,
        chunk: task.file.slice(start, end),
        confirmedBytes: confirmed,
        signal,
        onUpdate,
      });
    }
    confirmed += partLen;
    onUpdate({ progressBytes: confirmed });
  }
}

async function executeUploadTask(
  task: UploadTask,
  signal: AbortSignal,
  onUpdate: (patch: Partial<UploadTask>) => void,
): Promise<ItemDetailDto> {
  onUpdate({ status: 'uploading', errorKey: null, attempt: 0 });
  const session = await resolveUploadSession(task, onUpdate);
  await uploadMissingParts(task, session, signal, onUpdate);
  onUpdate({ status: 'finalizing', progressBytes: task.file.size });
  return api.completeUpload(session.uploadId);
}

function buildQueuedTasks(files: readonly File[], ttlSeconds: AllowedTtlSeconds): UploadTask[] {
  return files.map((file, idx) => {
    const errorKey =
      idx >= LIMITS.MAX_FILES_PER_BATCH
        ? 'composer.batchLimitExceeded'
        : file.size > LIMITS.MAX_FILE_BYTES
          ? 'errors.fileTooLarge'
          : null;
    return {
      localId: crypto.randomUUID(),
      file,
      idempotencyKey: crypto.randomUUID(),
      ttlSeconds,
      uploadId: null,
      status: errorKey ? 'error' : 'queued',
      progressBytes: 0,
      totalBytes: file.size,
      attempt: 0,
      errorKey,
      createdItemId: null,
    };
  });
}

function useBeforeUnloadGuard(hasActive: boolean): void {
  useEffect(() => {
    if (!hasActive) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [hasActive]);
}

function handleTaskFailure(
  err: unknown,
  localId: string,
  patchTask: (id: string, patch: Partial<UploadTask>) => void,
  onUnauthorised: () => void,
): void {
  if (isAbortError(err)) {
    patchTask(localId, { status: 'cancelled' });
    return;
  }
  if (err instanceof ApiClientError && err.status === 401) {
    patchTask(localId, { status: 'error', errorKey: err.messageKey });
    onUnauthorised();
    return;
  }
  const key = err instanceof ApiClientError ? err.messageKey : 'errors.serviceUnavailable';
  patchTask(localId, { status: 'error', errorKey: key });
}

function useQueueScheduler(
  tasks: readonly UploadTask[],
  controllersRef: React.RefObject<Map<string, AbortController>>,
  activeCountRef: React.RefObject<number>,
  runTask: (task: UploadTask) => Promise<void>,
): void {
  useEffect(() => {
    const slots = LIMITS.MAX_CONCURRENT_FILE_UPLOADS - activeCountRef.current;
    if (slots <= 0) return;
    const next = tasks
      .filter((t) => t.status === 'queued' && !controllersRef.current.has(t.localId))
      .slice(0, slots);
    for (const task of next) void runTask(task);
  }, [tasks, controllersRef, activeCountRef, runTask]);
}

function useTaskRunner(
  tasks: readonly UploadTask[],
  patchTask: (id: string, patch: Partial<UploadTask>) => void,
  onItemReady: () => void,
  onUnauthorised: () => void,
) {
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const activeCountRef = useRef(0);

  const runTask = useCallback(
    async (task: UploadTask) => {
      const ctrl = new AbortController();
      controllersRef.current.set(task.localId, ctrl);
      activeCountRef.current += 1;
      try {
        const item = await executeUploadTask(task, ctrl.signal, (p) => patchTask(task.localId, p));
        patchTask(task.localId, { status: 'success', createdItemId: item.id, errorKey: null });
        onItemReady();
      } catch (err) {
        handleTaskFailure(err, task.localId, patchTask, onUnauthorised);
      } finally {
        controllersRef.current.delete(task.localId);
        activeCountRef.current = Math.max(0, activeCountRef.current - 1);
      }
    },
    [onItemReady, onUnauthorised, patchTask],
  );

  useQueueScheduler(tasks, controllersRef, activeCountRef, runTask);
  return controllersRef;
}

export function useUploadQueue(onItemReady: () => void, onUnauthorised: () => void) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const patchTask = useCallback((localId: string, patch: Partial<UploadTask>) => {
    setTasks((prev) => prev.map((t) => (t.localId === localId ? { ...t, ...patch } : t)));
  }, []);
  const controllersRef = useTaskRunner(tasks, patchTask, onItemReady, onUnauthorised);
  const activeCount = tasks.filter((t) => isTaskActive(t.status)).length;
  useBeforeUnloadGuard(activeCount > 0);

  const enqueueFiles = useCallback((files: readonly File[], ttlSeconds: AllowedTtlSeconds) => {
    setTasks((prev) => [...buildQueuedTasks(files, ttlSeconds), ...prev]);
  }, []);

  const cancelTask = useCallback(
    (localId: string) => {
      controllersRef.current.get(localId)?.abort();
      const target = tasks.find((t) => t.localId === localId);
      patchTask(localId, { status: 'cancelled' });
      if (target?.uploadId) void api.cancelUpload(target.uploadId).catch(() => undefined);
    },
    [tasks, patchTask, controllersRef],
  );

  const retryTask = useCallback(
    (localId: string) => patchTask(localId, { status: 'queued', errorKey: null }),
    [patchTask],
  );
  const dismissTask = useCallback(
    (localId: string) => setTasks((prev) => prev.filter((t) => t.localId !== localId)),
    [],
  );
  return { tasks, activeCount, enqueueFiles, cancelTask, retryTask, dismissTask };
}
