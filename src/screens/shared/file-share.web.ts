function sanitizeFileSegment(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 48) : 'export';
}

export async function shareJsonFile(
  filenameBase: string,
  jsonContent: string,
  _dialogTitle: string
): Promise<void> {
  const safeBase = sanitizeFileSegment(filenameBase);
  const fileName = `${safeBase}-${Date.now()}.json`;

  if (typeof document === 'undefined' || typeof Blob === 'undefined') {
    throw new Error('Download non disponibile in questo ambiente.');
  }

  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
