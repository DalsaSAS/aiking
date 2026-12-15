import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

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
  dialogTitle: string
): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error('La condivisione file non è disponibile su questo dispositivo.');
  }

  const safeBase = sanitizeFileSegment(filenameBase);
  const file = new File(Paths.cache, `${safeBase}-${Date.now()}.json`);
  file.create({ intermediates: true, overwrite: true });
  await file.write(jsonContent);

  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    dialogTitle,
    UTI: 'public.json',
  });
}
