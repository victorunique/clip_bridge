export function formatLocalDateTime(unixSeconds: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(unixSeconds * 1000));
}

export function formatBytes(bytes: number, locale: string): string {
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${nf.format(bytes)} B`;
  if (bytes < 1_048_576) return `${nf.format(bytes / 1024)} KiB`;
  if (bytes < 1_000_000_000) return `${nf.format(bytes / 1_048_576)} MiB`;
  return `${nf.format(bytes / 1_000_000_000)} GB`;
}
