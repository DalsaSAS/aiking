import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/cloud/config';
import type { PhotoRouteAnalysisPayload } from '@/utils/photo-route-import';

const GEMINI_MODEL = 'gemini-helium';
const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';
const GEMINI_API_REVISION = '2026-05-20';

const MAX_IMAGE_BASE64_CHARS = 8_000_000;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    routeName: {
      type: 'string',
      description:
        'Route title written on the paper margin if present, otherwise empty string.',
    },
    gradeFont: {
      type: 'string',
      description:
        'Primary Fontainebleau grade written on the sheet (e.g. "6B+", "6C", "7A"), or empty string if absent.',
    },
    secondaryGradeFont: {
      type: 'string',
      description:
        'Optional second grade if the route has two finishes (e.g. "7B" in "7A-7B"), otherwise empty string.',
    },
    setterName: {
      type: 'string',
      description:
        'Setter name if explicitly written separately from the route title, otherwise empty string.',
    },
    notes: {
      type: 'string',
      description:
        'Any extra handwritten beta or margin notes (e.g. holds behind an arete, foot rules), otherwise empty string.',
    },
    wallCorners: {
      type: 'object',
      description:
        'The 4 corners of the PRINTED climbing wall image inside Image 2 (the paper photo), matched to the upright orientation of Image 1 (the clean reference wall). Coordinates are x (0..1000 left-to-right of Image 2) and y (0..1000 top-to-bottom of Image 2). Note: Image 2 may be rotated 90, 180, or 270 degrees relative to Image 1!',
      properties: {
        topLeft: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
          required: ['x', 'y'],
        },
        topRight: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
          required: ['x', 'y'],
        },
        bottomRight: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
          required: ['x', 'y'],
        },
        bottomLeft: {
          type: 'object',
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
          required: ['x', 'y'],
        },
      },
      required: ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'],
    },
    detectedHolds: {
      type: 'array',
      description:
        'Every hand-circled, marked, or numbered climbing hold on Image 2 (the paper sheet photo).',
      items: {
        type: 'object',
        properties: {
          box_2d: {
            type: 'array',
            items: { type: 'integer' },
            description:
              'Tight 2D bounding box [ymin, xmin, ymax, xmax] normalized 0-1000 around the HOLD ITSELF inside Image 2 (not the handwritten number next to it).',
          },
          orders: {
            type: 'array',
            items: { type: 'integer' },
            description:
              'Integer move numbers written on/next to this hold (e.g. [4] or [18, 19] if labeled "18-19"). Use [] if unnumbered (e.g. plain START or TOP).',
          },
          label: {
            type: 'string',
            description:
              'Exact handwritten text near this hold (e.g. "START SX", "18-19", "TOP", "7A", "12").',
          },
          role: {
            type: 'string',
            enum: ['start', 'hand', 'finish', 'foot_only', 'kneebar'],
            description:
              'Role of the hold: "start" for START/partenza, "finish" for TOP/fine, "foot_only" if marked for feet only, "kneebar" if marked kneebar, otherwise "hand".',
          },
          limb: {
            type: 'string',
            enum: ['any', 'left', 'right'],
            description:
              '"left" if marked SX/L, "right" if marked DX/R, otherwise "any".',
          },
          topGrade: {
            type: 'string',
            description:
              'If role is "finish" and a Font grade (e.g. "7A") is written next to this finish hold, put it here, otherwise empty string.',
          },
        },
        required: ['box_2d', 'orders', 'label', 'role', 'limb'],
      },
    },
  },
  required: ['wallCorners', 'detectedHolds'],
};

const ANALYSIS_PROMPT = `You are an expert climbing-wall computer-vision analyzer.

You are given TWO images:
- Image 1: The CLEAN, UPRIGHT reference photo of the climbing wall (no pen drawings).
- Image 2: A photograph of a PRINTED PAPER SHEET of that same climbing wall with a climbing route drawn by hand in pen/marker (circles around holds, move numbers 1..50+, START, TOP, SX/DX, title/grade/notes in the margins).

Your task:
1. ORIENTATION & WALL CORNERS ("wallCorners"):
   - Image 2 may be rotated 90° clockwise, 90° counterclockwise, 180°, or slightly tilted in perspective!
   - Compare big visual landmarks between Image 1 and Image 2 (e.g. large green elongated volume, blue donut hold, pink spiral hold, black triangular volume, purple triangle, wooden round logos) to determine the TRUE orientation of the climbing wall in Image 2.
   - Return the 4 corners of the PRINTED WALL PHOTO inside Image 2 corresponding to Image 1's upright corners:
     * topLeft: where Image 1's top-left corner appears in Image 2
     * topRight: where Image 1's top-right corner appears in Image 2
     * bottomRight: where Image 1's bottom-right corner appears in Image 2
     * bottomLeft: where Image 1's bottom-left corner appears in Image 2
   - Express each corner as { x, y } in 0..1000 relative to Image 2's pixel frame (x = left-to-right of Image 2, y = top-to-bottom of Image 2).

2. DETECT EVERY ANNOTATED HOLD ("detectedHolds"):
   - Carefully scan the entire printed wall in Image 2 for EVERY hand-drawn circle, outline, dot, or numbered mark indicating a hold used in the route.
   - Routes can be long circuits with 10 to 50+ numbered holds — be thorough and do NOT skip small holds or thin pen circles!
   - For each marked hold, output box_2d = [ymin, xmin, ymax, xmax] (0..1000 in Image 2) tightly framing the HOLD ITSELF inside the drawn circle (NOT the number written beside it).
   - Read the handwritten number(s) associated with each circled hold:
     * Single number (e.g. "7") -> orders: [7]
     * Double/repeated move on the same hold (e.g. "18-19", "18/19", "21,22") -> orders: [18, 19]
     * "START" without a number -> role: "start", orders: []
     * "TOP" without a number -> role: "finish", orders: []
     * If "SX" is written -> limb: "left"; if "DX" is written -> limb: "right".

3. MARGIN METADATA:
   - Extract routeName, gradeFont (Fontainebleau grade like 6A, 6B+, 6C, 7A), optional secondaryGradeFont, and any extra handwritten margin notes (notes).

Return ONLY valid JSON matching the schema.`;

interface AnalyzeRequestBody {
  sessionToken?: unknown;
  paperPhotoBase64?: unknown;
  paperPhotoMimeType?: unknown;
  referenceWallBase64?: unknown;
  referenceWallMimeType?: unknown;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function stripDataUrlPrefix(value: string): string {
  const idx = value.indexOf('base64,');
  return idx >= 0 ? value.slice(idx + 7).trim() : value.trim();
}

function sanitizeMimeType(value: unknown): string {
  if (typeof value !== 'string') return 'image/jpeg';
  const lower = value.trim().toLowerCase();
  if (lower === 'image/png' || lower === 'image/webp' || lower === 'image/jpeg') {
    return lower;
  }
  if (lower === 'image/jpg') {
    return 'image/jpeg';
  }
  return 'image/jpeg';
}

async function verifySessionWithSupabase(
  sessionToken: string
): Promise<'admin' | 'friend' | 'invalid'> {
  const baseUrl = SUPABASE_URL.trim().replace(/\/+$/, '');
  const key = SUPABASE_ANON_KEY.trim();
  const headers: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }

  const res = await fetch(`${baseUrl}/rest/v1/rpc/verify_session`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_token: sessionToken }),
  });

  if (!res.ok) {
    throw new Error(`Verifica sessione Supabase fallita (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    valid?: unknown;
    user?: { role?: unknown } | null;
  } | null;
  if (
    data?.valid === true &&
    (data.user?.role === 'admin' || data.user?.role === 'friend')
  ) {
    return data.user.role;
  }
  return 'invalid';
}

function extractInteractionOutputText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const obj = payload as {
    output_text?: unknown;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
    outputs?: Array<{ type?: string; text?: string }>;
  };

  if (typeof obj.output_text === 'string' && obj.output_text.trim().length > 0) {
    return obj.output_text.trim();
  }

  if (Array.isArray(obj.steps)) {
    const texts: string[] = [];
    for (let i = obj.steps.length - 1; i >= 0; i -= 1) {
      const step = obj.steps[i];
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const part of step.content) {
          if (part?.type === 'text' && typeof part.text === 'string') {
            texts.push(part.text);
          }
        }
        if (texts.length > 0) {
          return texts.join('').trim();
        }
      }
    }
  }

  if (Array.isArray(obj.outputs)) {
    const texts = obj.outputs
      .filter((o) => o?.type === 'text' && typeof o.text === 'string')
      .map((o) => o.text as string);
    if (texts.length > 0) {
      return texts.join('').trim();
    }
  }

  return null;
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return jsonResponse(
        {
          error:
            'Chiave GEMINI_API_KEY non configurata sul server EAS Hosting.',
        },
        503
      );
    }

    const body = (await request.json().catch(() => null)) as
      | AnalyzeRequestBody
      | null;
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Richiesta JSON non valida.' }, 400);
    }

    const sessionToken =
      typeof body.sessionToken === 'string' ? body.sessionToken.trim() : '';
    if (!sessionToken) {
      return jsonResponse(
        {
          error:
            'Accesso richiesto. Accedi o registrati nella tab Home per usare questa funzione.',
        },
        403
      );
    }

    const role = await verifySessionWithSupabase(sessionToken);
    if (role !== 'friend' && role !== 'admin') {
      return jsonResponse(
        {
          error:
            'Accesso richiesto. Accedi o registrati nella tab Home per usare questa funzione.',
        },
        403
      );
    }

    const rawPaper =
      typeof body.paperPhotoBase64 === 'string'
        ? stripDataUrlPrefix(body.paperPhotoBase64)
        : '';
    if (!rawPaper || rawPaper.length < 100) {
      return jsonResponse({ error: 'Foto del foglio mancante.' }, 400);
    }
    if (rawPaper.length > MAX_IMAGE_BASE64_CHARS) {
      return jsonResponse(
        {
          error:
            'Immagine troppo pesante. Riprova con una foto leggermente più leggera.',
        },
        413
      );
    }

    const rawReference =
      typeof body.referenceWallBase64 === 'string'
        ? stripDataUrlPrefix(body.referenceWallBase64)
        : '';

    const inputParts: Array<Record<string, unknown>> = [
      { type: 'text', text: ANALYSIS_PROMPT },
    ];

    if (rawReference && rawReference.length <= MAX_IMAGE_BASE64_CHARS) {
      inputParts.push({
        type: 'text',
        text: 'Image 1 (Clean upright reference photo of the primary climbing wall):',
      });
      inputParts.push({
        type: 'image',
        data: rawReference,
        mime_type: sanitizeMimeType(body.referenceWallMimeType),
        resolution: 'medium',
      });
    }

    inputParts.push({
      type: 'text',
      text: 'Image 2 (Photographed paper sheet with hand-drawn route annotations):',
    });
    inputParts.push({
      type: 'image',
      data: rawPaper,
      mime_type: sanitizeMimeType(body.paperPhotoMimeType),
      resolution: 'high',
    });

    const geminiResponse = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
        'Api-Revision': GEMINI_API_REVISION,
      },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        store: false,
        input: inputParts,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_SCHEMA,
        },
      }),
    });

    const geminiText = await geminiResponse.text();
    let geminiJson: unknown = null;
    try {
      geminiJson = JSON.parse(geminiText);
    } catch {
      geminiJson = null;
    }

    if (!geminiResponse.ok) {
      const apiErr =
        geminiJson && typeof geminiJson === 'object'
          ? (geminiJson as { error?: { message?: string } })?.error?.message
          : null;
      return jsonResponse(
        {
          error:
            apiErr ??
            `Errore Gemini API (HTTP ${geminiResponse.status}). Riprova tra poco.`,
        },
        502
      );
    }

    const outputText = extractInteractionOutputText(geminiJson);
    if (!outputText) {
      return jsonResponse(
        {
          error:
            'Risposta vuota dall’AI. Prova con una foto più nitida e ben illuminata.',
        },
        502
      );
    }

    let analysis: PhotoRouteAnalysisPayload;
    try {
      analysis = JSON.parse(outputText) as PhotoRouteAnalysisPayload;
    } catch {
      return jsonResponse(
        { error: 'Impossibile interpretare il JSON restituito dall’AI.' },
        502
      );
    }

    if (!analysis || !Array.isArray(analysis.detectedHolds)) {
      return jsonResponse(
        { error: 'Nessuna presa rilevata nella risposta AI.' },
        502
      );
    }

    return jsonResponse({
      model: GEMINI_MODEL,
      analysis,
    });
  } catch (error) {
    console.error('analyze-route-photo API error:', error);
    const message =
      error instanceof Error
        ? error.message
        : 'Errore interno durante l’analisi della foto.';
    return jsonResponse({ error: message }, 500);
  }
}
