import { LIMITS } from '@clipbridge/shared';
import type { Env } from '../env.js';
import type { ItemRow } from '../repositories/itemRepository.js';
import { deleteFileItemWithTombstone, markItemDeleting } from '../repositories/uploadRepository.js';

export async function deleteR2ObjectAndFinalize(
  env: Env,
  item: ItemRow,
  now: number,
): Promise<boolean> {
  if (!env.FILES) return false;
  const objectKey = `objects/${item.id}`;
  try {
    await env.FILES.delete(objectKey);
    const check = await env.FILES.head(objectKey);
    if (check) return false;
    await deleteFileItemWithTombstone(env.DB, item, now + LIMITS.TOMBSTONE_TTL_SECONDS);
    return true;
  } catch {
    return false;
  }
}

export async function deleteFileItem(
  env: Env,
  item: ItemRow,
  now: number,
): Promise<{ status: 204 | 202 }> {
  await markItemDeleting(env.DB, item.id);
  const cleaned = await deleteR2ObjectAndFinalize(env, item, now);
  return { status: cleaned ? 204 : 202 };
}
