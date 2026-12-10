import {
  LIMITS,
  type AllowedTtlSeconds,
  type ItemDetailDto,
  type ItemSummaryDto,
  type SessionInfoDto,
} from '@clipbridge/shared';
import { LogOut, Settings } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, ApiClientError } from '../api/client.js';
import { TextComposer } from '../components/composer/TextComposer.js';
import { InboxPanel } from '../components/inbox/InboxPanel.js';
import { ItemDetailModal } from '../components/inbox/ItemDetailModal.js';
import { SettingsDialog } from '../components/settings/SettingsDialog.js';
import { Button } from '../components/ui/Button.js';
import { UploadQueue } from '../components/uploads/UploadQueue.js';
import { useInbox } from '../hooks/useInbox.js';
import type { ThemePreference } from '../hooks/useTheme.js';
import { useUploadQueue } from '../hooks/useUploadQueue.js';

interface WorkspaceProps {
  session: SessionInfoDto;
  pendingItemId: string | null;
  theme: ThemePreference;
  onThemeChange: (next: ThemePreference) => void;
  onClearPendingItem: () => void;
  onUnauthorised: () => void;
  onLogout: () => Promise<void>;
  onRevokeAll: () => Promise<void>;
}

function WorkspaceHeader({
  onOpenSettings,
  onLogout,
}: {
  onOpenSettings: () => void;
  onLogout: () => void;
}) {
  const { t } = useTranslation();
  return (
    <header className="border-b border-[var(--cb-border)] bg-[var(--cb-surface)]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-tight">{t('app.name')}</h1>
          <p className="hidden text-xs text-[var(--cb-muted)] sm:block">{t('app.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onOpenSettings}>
            <Settings size={16} aria-hidden="true" />
            <span>{t('nav.settings')}</span>
          </Button>
          <Button variant="ghost" onClick={onLogout} className="hidden sm:inline-flex">
            <LogOut size={16} aria-hidden="true" />
            <span>{t('auth.logout')}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

function useItemSelection(
  onUnauthorised: () => void,
  onItemsChanged: (updater: (prev: ItemSummaryDto[]) => ItemSummaryDto[]) => void,
  onRefreshQuota: () => void,
) {
  const [selectedItem, setSelectedItem] = useState<ItemDetailDto | null>(null);
  const [codeErrorKey, setCodeErrorKey] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);

  const openById = useCallback(
    async (id: string) => {
      try {
        setSelectedItem(await api.getItem(id));
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) return onUnauthorised();
        setCodeErrorKey(err instanceof ApiClientError ? err.messageKey : 'errors.notFound');
      }
    },
    [onUnauthorised],
  );

  const lookupCode = async (code: string) => {
    setCodeErrorKey(null);
    try {
      setSelectedItem(await api.getItemByCode(code));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) return onUnauthorised();
      setCodeErrorKey(err instanceof ApiClientError ? err.messageKey : 'errors.notFound');
    }
  };

  const generateCode = async (id: string) => {
    setBusyCode(true);
    try {
      const { code } = await api.generateCode(id);
      setSelectedItem((prev) => (prev && prev.id === id ? { ...prev, code } : prev));
      onItemsChanged((prev) => prev.map((item) => (item.id === id ? { ...item, code } : item)));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onUnauthorised();
    } finally {
      setBusyCode(false);
    }
  };

  const deleteSelected = async (id: string) => {
    setBusyDelete(true);
    try {
      await api.deleteItem(id);
      setSelectedItem(null);
      onItemsChanged((prev) => prev.filter((item) => item.id !== id));
      onRefreshQuota();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onUnauthorised();
    } finally {
      setBusyDelete(false);
    }
  };

  return {
    selectedItem,
    setSelectedItem,
    codeErrorKey,
    busyCode,
    busyDelete,
    openById,
    lookupCode,
    generateCode,
    deleteSelected,
  };
}

function MobileTabBar({
  mobileTab,
  onChange,
}: {
  mobileTab: 'send' | 'inbox';
  onChange: (next: 'send' | 'inbox') => void;
}) {
  const { t } = useTranslation();
  return (
    <nav className="mb-4 flex gap-2 min-[900px]:hidden" aria-label={t('app.name')}>
      <Button
        variant={mobileTab === 'send' ? 'primary' : 'secondary'}
        onClick={() => onChange('send')}
        className="flex-1"
      >
        {t('nav.sendTab')}
      </Button>
      <Button
        variant={mobileTab === 'inbox' ? 'primary' : 'secondary'}
        onClick={() => onChange('inbox')}
        className="flex-1"
      >
        {t('nav.inboxTab')}
      </Button>
    </nav>
  );
}

function WorkspaceGrid({
  mobileTab,
  draft,
  ttlSeconds,
  stagedFiles,
  inbox,
  sel,
  queue,
  onDraftChange,
  onTtlChange,
  onAddFiles,
  onClearStaged,
  onSendFiles,
  onRefresh,
  onSwitchToSend,
  onUnauthorised,
}: {
  mobileTab: 'send' | 'inbox';
  draft: string;
  ttlSeconds: AllowedTtlSeconds;
  stagedFiles: readonly File[];
  inbox: ReturnType<typeof useInbox>;
  sel: ReturnType<typeof useItemSelection>;
  queue: ReturnType<typeof useUploadQueue>;
  onDraftChange: (v: string) => void;
  onTtlChange: (v: AllowedTtlSeconds) => void;
  onAddFiles: (files: readonly File[]) => void;
  onClearStaged: () => void;
  onSendFiles: () => void;
  onRefresh: () => void;
  onSwitchToSend: () => void;
  onUnauthorised: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 min-[900px]:grid-cols-[minmax(340px,440px)_minmax(0,1fr)]">
      <div className={mobileTab === 'send' ? 'block' : 'hidden min-[900px]:block'}>
        <TextComposer
          draft={draft}
          ttlSeconds={ttlSeconds}
          stagedFiles={stagedFiles}
          onDraftChange={onDraftChange}
          onTtlChange={onTtlChange}
          onAddFiles={onAddFiles}
          onClearStaged={onClearStaged}
          onSendFiles={onSendFiles}
          onSent={onRefresh}
          onUnauthorised={onUnauthorised}
        />
        <UploadQueue
          tasks={queue.tasks}
          onCancel={queue.cancelTask}
          onRetry={queue.retryTask}
          onDismiss={queue.dismissTask}
        />
      </div>
      <div className={mobileTab === 'inbox' ? 'block' : 'hidden min-[900px]:block'}>
        <InboxPanel
          items={inbox.items}
          filter={inbox.filter}
          loading={inbox.loading}
          loadingMore={inbox.loadingMore}
          hasMore={inbox.nextCursor !== null}
          errorKey={inbox.errorKey}
          codeErrorKey={sel.codeErrorKey}
          activeUploadCount={queue.activeCount}
          onFilterChange={inbox.setFilter}
          onRefresh={onRefresh}
          onLoadMore={() => void inbox.loadMore()}
          onOpenItem={(id) => void sel.openById(id)}
          onLookupCode={(code) => void sel.lookupCode(code)}
          onSwitchToSend={onSwitchToSend}
        />
      </div>
    </div>
  );
}

function usePasteImageListener(onImageFiles: (files: File[]) => void): void {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const images = items
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null);
      if (images.length > 0) onImageFiles(images);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onImageFiles]);
}

function usePendingItemEffect(
  pendingItemId: string | null,
  openById: (id: string) => Promise<void>,
  onClearPendingItem: () => void,
): void {
  useEffect(() => {
    if (!pendingItemId) return;
    void openById(pendingItemId);
    onClearPendingItem();
  }, [pendingItemId, openById, onClearPendingItem]);
}

export function Workspace(props: WorkspaceProps) {
  const { t } = useTranslation();
  const inbox = useInbox(props.onUnauthorised);
  const sel = useItemSelection(props.onUnauthorised, inbox.setItems, () => void inbox.loadQuota());
  const { filter, loadFirstPage, loadQuota } = inbox;
  const refreshAll = useCallback(() => {
    void loadFirstPage(filter);
    void loadQuota();
  }, [filter, loadFirstPage, loadQuota]);
  const queue = useUploadQueue(refreshAll, props.onUnauthorised);
  const [mobileTab, setMobileTab] = useState<'send' | 'inbox'>('inbox');
  const [draft, setDraft] = useState('');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [ttlSeconds, setTtlSeconds] = useState<AllowedTtlSeconds>(LIMITS.DEFAULT_TTL_SECONDS);
  const [settingsOpen, setSettingsOpen] = useState(false);

  usePendingItemEffect(props.pendingItemId, sel.openById, props.onClearPendingItem);
  usePasteImageListener(
    useCallback((files: File[]) => {
      setStagedFiles((prev) => [...prev, ...files]);
      setMobileTab('send');
    }, []),
  );

  const handleSendFiles = () => {
    if (stagedFiles.length === 0) return;
    queue.enqueueFiles(stagedFiles, ttlSeconds);
    setStagedFiles([]);
  };

  return (
    <div className="min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-[var(--cb-primary)] focus:px-4 focus:py-2 focus:text-[var(--cb-on-primary)]"
      >
        {t('app.skipToContent')}
      </a>
      <WorkspaceHeader
        onOpenSettings={() => setSettingsOpen(true)}
        onLogout={() => void props.onLogout()}
      />
      <main id="main-content" className="mx-auto max-w-[1440px] px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        <MobileTabBar mobileTab={mobileTab} onChange={setMobileTab} />
        <WorkspaceGrid
          mobileTab={mobileTab}
          draft={draft}
          ttlSeconds={ttlSeconds}
          stagedFiles={stagedFiles}
          inbox={inbox}
          sel={sel}
          queue={queue}
          onDraftChange={setDraft}
          onTtlChange={setTtlSeconds}
          onAddFiles={(files) => setStagedFiles((prev) => [...prev, ...files])}
          onClearStaged={() => setStagedFiles([])}
          onSendFiles={handleSendFiles}
          onRefresh={refreshAll}
          onSwitchToSend={() => setMobileTab('send')}
          onUnauthorised={props.onUnauthorised}
        />
      </main>
      <ItemDetailModal
        item={sel.selectedItem}
        busyCode={sel.busyCode}
        busyDelete={sel.busyDelete}
        onClose={() => sel.setSelectedItem(null)}
        onGenerateCode={(id) => void sel.generateCode(id)}
        onDelete={(id) => void sel.deleteSelected(id)}
      />
      <SettingsDialog
        open={settingsOpen}
        session={props.session}
        quota={inbox.quota}
        theme={props.theme}
        onThemeChange={props.onThemeChange}
        onClose={() => setSettingsOpen(false)}
        onLogout={props.onLogout}
        onRevokeAll={props.onRevokeAll}
      />
    </div>
  );
}
