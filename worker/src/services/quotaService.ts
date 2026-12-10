import { LIMITS, type QuotaResponseDto } from '@clipbridge/shared';
import { getOperationBudgets, getQuotaRow } from '../repositories/itemRepository.js';

export function formatUtcMonth(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export async function getQuotaSummary(db: D1Database, now: number): Promise<QuotaResponseDto> {
  const monthUtc = formatUtcMonth(now);
  const [quota, ops] = await Promise.all([getQuotaRow(db), getOperationBudgets(db, monthUtc)]);
  const classA = ops.find((row) => row.class === 'A');
  const classB = ops.find((row) => row.class === 'B');
  return {
    fileUsed: quota.file_used,
    fileReserved: quota.file_reserved,
    fileCap: quota.cap_bytes,
    textUsed: quota.text_used,
    textCap: quota.text_cap_bytes,
    operationBudget: {
      monthUtc,
      classAAttempted: classA?.attempted ?? 0,
      classALimit: classA?.limit_count ?? LIMITS.DEFAULT_CLASS_A_LIMIT,
      classBAttempted: classB?.attempted ?? 0,
      classBLimit: classB?.limit_count ?? LIMITS.DEFAULT_CLASS_B_LIMIT,
    },
  };
}
