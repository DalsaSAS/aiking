import type { ImportedRouteDraft } from '@/utils/photo-route-import';

let pendingDraft: ImportedRouteDraft | null = null;

export function setPendingImportedRouteDraft(draft: ImportedRouteDraft): void {
  pendingDraft = draft;
}

export function consumePendingImportedRouteDraft(): ImportedRouteDraft | null {
  const current = pendingDraft;
  pendingDraft = null;
  return current;
}
