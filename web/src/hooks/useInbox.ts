import {
  LIMITS,
  type ItemFilter,
  type ItemSummaryDto,
  type QuotaResponseDto,
} from '@clipbridge/shared';
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { api, ApiClientError } from '../api/client.js';

function resolveErrorKey(err: unknown): string {
  return err instanceof ApiClientError ? err.messageKey : 'errors.serviceUnavailable';
}

function useQuotaLoader(onUnauthorised: () => void) {
  const [quota, setQuota] = useState<QuotaResponseDto | null>(null);
  const loadQuota = useCallback(async () => {
    try {
      setQuota(await api.getQuota());
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) onUnauthorised();
    }
  }, [onUnauthorised]);
  return { quota, loadQuota };
}

function useFirstPageLoader(
  onUnauthorised: () => void,
  setItems: Dispatch<SetStateAction<ItemSummaryDto[]>>,
  setNextCursor: (c: string | null) => void,
  setErrorKey: (k: string | null) => void,
) {
  const [loading, setLoading] = useState(false);
  const loadFirstPage = useCallback(
    async (activeFilter: ItemFilter) => {
      setLoading(true);
      setErrorKey(null);
      try {
        const res = await api.listItems({ kind: activeFilter, limit: LIMITS.DEFAULT_PAGE_LIMIT });
        setItems([...res.items]);
        setNextCursor(res.nextCursor);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) return onUnauthorised();
        setErrorKey(resolveErrorKey(err));
      } finally {
        setLoading(false);
      }
    },
    [onUnauthorised, setItems, setNextCursor, setErrorKey],
  );
  return { loading, loadFirstPage };
}

function useLoadMore(
  filter: ItemFilter,
  nextCursor: string | null,
  onUnauthorised: () => void,
  setItems: Dispatch<SetStateAction<ItemSummaryDto[]>>,
  setNextCursor: (c: string | null) => void,
  setErrorKey: (k: string | null) => void,
) {
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.listItems({
        kind: filter,
        limit: LIMITS.DEFAULT_PAGE_LIMIT,
        cursor: nextCursor,
      });
      setItems((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) return onUnauthorised();
      setErrorKey(resolveErrorKey(err));
    } finally {
      setLoadingMore(false);
    }
  }, [filter, nextCursor, loadingMore, onUnauthorised, setItems, setNextCursor, setErrorKey]);
  return { loadingMore, loadMore };
}

function useInboxCoreState() {
  const [items, setItems] = useState<ItemSummaryDto[]>([]);
  const [filter, setFilter] = useState<ItemFilter>('all');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  return { items, setItems, filter, setFilter, nextCursor, setNextCursor, errorKey, setErrorKey };
}

export function useInbox(onUnauthorised: () => void) {
  const core = useInboxCoreState();
  const { quota, loadQuota } = useQuotaLoader(onUnauthorised);
  const { loading, loadFirstPage } = useFirstPageLoader(
    onUnauthorised,
    core.setItems,
    core.setNextCursor,
    core.setErrorKey,
  );
  const more = useLoadMore(
    core.filter,
    core.nextCursor,
    onUnauthorised,
    core.setItems,
    core.setNextCursor,
    core.setErrorKey,
  );

  useEffect(() => {
    void loadFirstPage(core.filter);
    void loadQuota();
  }, [core.filter, loadFirstPage, loadQuota]);

  return { ...core, quota, loadQuota, loading, loadFirstPage, ...more };
}
