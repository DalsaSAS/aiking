import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { PHOTO_IMPORT_API_BASE_URL } from '@/cloud/config';
import type { PhotoRouteAnalysisPayload } from '@/utils/photo-route-import';

const ANALYZE_TIMEOUT_MS = 75_000;

export interface AnalyzeRoutePhotoInput {
  sessionToken: string;
  paperPhotoUri: string;
  paperPhotoBase64?: string | null;
  paperPhotoMimeType?: string | null;
  referenceWallUri?: string | null;
}

function stripDataUrl(raw: string): { base64: string; mimeType: string } {
  const match = raw.match(/^data:([^;]+);base64,(.*)$/s);
  if (match) {
    return {
      mimeType: match[1].trim() || 'image/jpeg',
      base64: match[2].trim(),
    };
  }
  return { mimeType: 'image/jpeg', base64: raw.trim() };
}

function guessMimeTypeFromUri(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function downscaleWebImageToJpegBase64(
  uri: string,
  maxDimension = 1600,
  quality = 0.8
): Promise<{ base64: string; mimeType: string } | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return null;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossibile decodificare immagine web.'));
      el.src = uri;
    });
    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return stripDataUrl(dataUrl);
  } catch {
    return null;
  }
}

async function readUriAsBase64(
  uri: string
): Promise<{ base64: string; mimeType: string }> {
  if (uri.startsWith('data:')) {
    return stripDataUrl(uri);
  }
  if (Platform.OS === 'web') {
    const resized = await downscaleWebImageToJpegBase64(uri, 1600, 0.8);
    if (resized) {
      return resized;
    }
    const resp = await fetch(uri);
    const blob = await resp.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Lettura immagine web fallita.'));
        }
      };
      reader.onerror = () => reject(new Error('Errore lettura immagine web.'));
      reader.readAsDataURL(blob);
    });
    return stripDataUrl(dataUrl);
  }

  const base64 = await new File(uri).base64();
  return {
    base64,
    mimeType: guessMimeTypeFromUri(uri),
  };
}

function getAnalyzeEndpointUrl(): string {
  if (Platform.OS === 'web') {
    return '/api/analyze-route-photo';
  }
  return `${PHOTO_IMPORT_API_BASE_URL.replace(/\/+$/, '')}/api/analyze-route-photo`;
}

export async function analyzeRoutePhotoWithAi(
  input: AnalyzeRoutePhotoInput
): Promise<PhotoRouteAnalysisPayload> {
  let paperBase64 = input.paperPhotoBase64?.trim() ?? '';
  let paperMimeType = input.paperPhotoMimeType?.trim() || 'image/jpeg';

  if (Platform.OS === 'web') {
    const resized = await downscaleWebImageToJpegBase64(
      input.paperPhotoUri,
      1600,
      0.8
    );
    if (resized) {
      paperBase64 = resized.base64;
      paperMimeType = resized.mimeType;
    } else if (!paperBase64) {
      const read = await readUriAsBase64(input.paperPhotoUri);
      paperBase64 = read.base64;
      paperMimeType = read.mimeType;
    }
  } else if (!paperBase64) {
    const read = await readUriAsBase64(input.paperPhotoUri);
    paperBase64 = read.base64;
    paperMimeType = read.mimeType;
  } else if (paperBase64.startsWith('data:')) {
    const stripped = stripDataUrl(paperBase64);
    paperBase64 = stripped.base64;
    paperMimeType = stripped.mimeType;
  }

  let referenceWallBase64: string | undefined;
  let referenceWallMimeType: string | undefined;
  if (input.referenceWallUri) {
    try {
      const ref = await readUriAsBase64(input.referenceWallUri);
      referenceWallBase64 = ref.base64;
      referenceWallMimeType = ref.mimeType;
    } catch {
      // Optional reference image; proceed even if reading local reference fails
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);

  try {
    const response = await fetch(getAnalyzeEndpointUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sessionToken: input.sessionToken,
        paperPhotoBase64: paperBase64,
        paperPhotoMimeType: paperMimeType,
        ...(referenceWallBase64
          ? {
              referenceWallBase64,
              referenceWallMimeType: referenceWallMimeType ?? 'image/jpeg',
            }
          : {}),
      }),
      signal: controller.signal,
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const errMsg =
        parsed &&
        typeof parsed === 'object' &&
        typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : `Errore server analisi foto (HTTP ${response.status}).`;
      throw new Error(errMsg);
    }

    const analysis =
      parsed && typeof parsed === 'object'
        ? (parsed as { analysis?: PhotoRouteAnalysisPayload }).analysis
        : undefined;
    if (!analysis || !Array.isArray(analysis.detectedHolds)) {
      throw new Error('Risposta non valida dal server di analisi foto.');
    }

    return analysis;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(
        'L’analisi AI ha impiegato troppo tempo (timeout). Riprova con una foto leggermente più vicina o nitida.'
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
