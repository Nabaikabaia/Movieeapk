import type { DownloadItem } from './Downloads';

export function toggleDownloadSelection(
  currentIds: readonly string[],
  targetIds: readonly string[],
): string[] {
  const targets = [...new Set(targetIds.filter(Boolean))];
  if (targets.length === 0) return [...currentIds];

  const selected = new Set(currentIds);
  const shouldDeselect = targets.every((id) => selected.has(id));
  if (shouldDeselect) {
    targets.forEach((id) => selected.delete(id));
  } else {
    targets.forEach((id) => selected.add(id));
  }
  return [...selected];
}

export function selectAllDownloadIds(
  currentIds: readonly string[],
  targetIds: readonly string[],
): string[] {
  return [...new Set([...currentIds, ...targetIds].filter(Boolean))];
}

export function getSelectedDownloadItems(
  items: readonly DownloadItem[],
  selectedIds: readonly string[],
): DownloadItem[] {
  const selected = new Set(selectedIds);
  return items.filter((item) => selected.has(item.id));
}
