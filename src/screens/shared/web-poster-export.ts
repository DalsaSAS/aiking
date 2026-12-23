import {
  DIMMING_OVERLAY_OPACITY,
  FOOT_RULE_LABELS,
  MATCH_RULE_SYMBOLS,
  ROUTE_TYPE_LABELS,
  STEP_LIMB_TAGS,
  WALL_LEFT_ID,
  WALL_SECONDARY_ID,
} from '@/constants';
import { HOLD_ROLE_COLORS } from '@/theme';
import type {
  Hold,
  HoldGeometry,
  NormalizedPoint,
  RouteStep,
  RouteWithSteps,
  Wall,
} from '@/types/climbing';
import { formatRouteGrade } from '@/utils/font-grades';
import {
  computeWallHoldScale,
  getGeometryCentroid,
  groupStepsByHoldId,
  layoutHoldBadges,
  type RectBox,
} from '@/utils/geometry';

export interface WebPosterExportInput {
  wall: Wall;
  leftWall?: Wall | null;
  secondaryWall?: Wall | null;
  holds: Hold[];
  route: RouteWithSteps;
  dimmingEnabled?: boolean;
}

interface PanelRect {
  x: number;
  width: number;
  height: number;
}

const POSTER_WIDTH = 720;
const EXPORT_SCALE = 2; // crisp 1440px wide PNG
const WALL_GAP_PX = 3;

const LEGEND_ITEMS: ReadonlyArray<{
  key: string;
  label: string;
  color?: string;
  symbol?: string;
}> = [
  { key: 'start', label: 'Partenza', color: HOLD_ROLE_COLORS.start },
  { key: 'hand', label: 'Intermedia', color: HOLD_ROLE_COLORS.hand },
  { key: 'finish', label: 'Fine', color: HOLD_ROLE_COLORS.finish },
  { key: 'foot_only', label: 'Solo Piede', color: HOLD_ROLE_COLORS.foot_only },
  { key: 'kneebar', label: 'Kneebar', color: HOLD_ROLE_COLORS.kneebar },
  { key: 'match', label: 'Accoppio', symbol: '=' },
  { key: 'no_match', label: 'No Accoppio', symbol: '≠' },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeFilename(input: string): string {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 48) : 'tracciato';
}

function loadHtmlImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    if (/^https?:\/\//i.test(uri)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossibile caricare la foto del muro per esportare PNG.'));
    img.src = uri;
  });
}

function buildBadgeLabel(holdSteps: readonly RouteStep[]): string {
  const tokens: string[] = [];
  for (const step of holdSteps) {
    if (step.role === 'finish' && step.topGrade) {
      tokens.push(step.topGrade);
    } else if (step.stepOrder > 0) {
      tokens.push(String(step.stepOrder));
    }
  }
  const orderText = tokens.join(' · ');
  const extras: string[] = [];
  for (const step of holdSteps) {
    const limbTag = STEP_LIMB_TAGS[step.limb];
    const matchSym = MATCH_RULE_SYMBOLS[step.matchRule];
    if (limbTag && !extras.includes(limbTag)) extras.push(limbTag);
    if (matchSym && !extras.includes(matchSym)) extras.push(matchSym);
  }
  const extrasText = extras.join(' ');
  if (orderText && extrasText) return `${orderText} ${extrasText}`;
  return orderText || extrasText;
}

function getGeometryRect(geometry: HoldGeometry, rect: PanelRect): RectBox {
  const centroid = getGeometryCentroid(geometry);
  const cx = rect.x + centroid.x * rect.width;
  const cy = centroid.y * rect.height;

  if (geometry.type === 'circle') {
    const rx = geometry.r * rect.width;
    const ry = geometry.r * rect.height;
    return { left: cx - rx, top: cy - ry, right: cx + rx, bottom: cy + ry };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of geometry.points) {
    const px = rect.x + point.x * rect.width;
    const py = point.y * rect.height;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { left: cx, top: cy, right: cx, bottom: cy };
  }
  return { left: minX, top: minY, right: maxX, bottom: maxY };
}

function traceGeometrySubpath(
  ctx: CanvasRenderingContext2D,
  geometry: HoldGeometry,
  rect: PanelRect
): void {
  if (geometry.type === 'circle') {
    if (geometry.r <= 0) return;
    const cx = rect.x + geometry.cx * rect.width;
    const cy = geometry.cy * rect.height;
    const rx = geometry.r * rect.width;
    const ry = geometry.r * rect.height;
    ctx.moveTo(cx + rx, cy);
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }

  const { points } = geometry;
  if (points.length === 0) return;
  points.forEach((pt, idx) => {
    const px = rect.x + pt.x * rect.width;
    const py = pt.y * rect.height;
    if (idx === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  });
  ctx.closePath();
}

function traceFreehandSubpath(
  ctx: CanvasRenderingContext2D,
  points: readonly NormalizedPoint[],
  rect: PanelRect,
  close: boolean
): void {
  if (points.length === 0) return;
  points.forEach((pt, idx) => {
    const px = rect.x + pt.x * rect.width;
    const py = pt.y * rect.height;
    if (idx === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  });
  if (close && points.length >= 3) {
    ctx.closePath();
  }
}

function measureBadgeSize(label: string, scale: number): { width: number; height: number } {
  const height = 8.2 * scale;
  const charWidth = 3.7 * scale;
  const width = Math.max(8 * scale, label.length * charWidth + 3 * scale);
  return { width, height };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized || maxWidth <= 0) return [];
  const words = normalized.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 1 && ctx.measureText(clipped).width > maxWidth) {
          clipped = `${clipped.slice(0, -2)}…`;
        }
        lines.push(clipped);
        return lines;
      }
    }
  }
  if (current) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function exportRoutePosterWeb({
  wall,
  leftWall = null,
  secondaryWall = null,
  holds,
  route,
  dimmingEnabled = true,
}: WebPosterExportInput): Promise<'shared' | 'downloaded'> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('Esportazione PNG Web non disponibile in questo ambiente.');
  }

  const hasLeft = Boolean(leftWall?.imageUri);
  const hasSecondary = Boolean(secondaryWall?.imageUri);

  const [leftImg, primaryImg, secondaryImg] = await Promise.all([
    hasLeft && leftWall?.imageUri ? loadHtmlImage(leftWall.imageUri) : Promise.resolve(null),
    loadHtmlImage(wall.imageUri),
    hasSecondary && secondaryWall?.imageUri
      ? loadHtmlImage(secondaryWall.imageUri)
      : Promise.resolve(null),
  ]);

  const aspectLeft =
    leftImg && leftWall
      ? leftWall.imageWidth > 0 && leftWall.imageHeight > 0
        ? leftWall.imageWidth / leftWall.imageHeight
        : leftImg.naturalWidth / Math.max(1, leftImg.naturalHeight)
      : 0;
  const aspect1 =
    wall.imageWidth > 0 && wall.imageHeight > 0
      ? wall.imageWidth / wall.imageHeight
      : primaryImg.naturalWidth / Math.max(1, primaryImg.naturalHeight) || 4 / 3;
  const aspect2 =
    secondaryImg && secondaryWall
      ? secondaryWall.imageWidth > 0 && secondaryWall.imageHeight > 0
        ? secondaryWall.imageWidth / secondaryWall.imageHeight
        : secondaryImg.naturalWidth / Math.max(1, secondaryImg.naturalHeight)
      : 0;

  const gapLeft = leftImg ? WALL_GAP_PX : 0;
  const gapRight = secondaryImg ? WALL_GAP_PX : 0;
  const totalAspect = aspectLeft + aspect1 + aspect2;
  const imageHeight = Math.round((POSTER_WIDTH - gapLeft - gapRight) / totalAspect);
  const wLeft = leftImg ? Math.max(1, Math.round(imageHeight * aspectLeft)) : 0;
  const w1 = secondaryImg
    ? Math.max(1, Math.round(imageHeight * aspect1))
    : Math.max(1, POSTER_WIDTH - wLeft - gapLeft);
  const x1 = wLeft + gapLeft;
  const x2 = x1 + w1 + gapRight;
  const w2 = secondaryImg ? Math.max(1, POSTER_WIDTH - x2) : 0;

  const leftRect: PanelRect | null = leftImg && wLeft > 0 ? { x: 0, width: wLeft, height: imageHeight } : null;
  const primaryRect: PanelRect = { x: x1, width: w1, height: imageHeight };
  const secondaryRect: PanelRect | null =
    secondaryImg && w2 > 0 ? { x: x2, width: w2, height: imageHeight } : null;

  const resolveWallRect = (wallId?: number): PanelRect | null => {
    if (wallId === WALL_LEFT_ID) return leftRect;
    if (wallId === WALL_SECONDARY_ID) return secondaryRect;
    return primaryRect;
  };

  // Measure banner height dynamically before creating final canvas
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    throw new Error('Impossibile inizializzare il renderer PNG.');
  }

  const fontStack =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const bannerPadX = 20;
  const bannerPadY = 16;
  const gradeLabel = formatRouteGrade(route.gradeFont, route.secondaryGradeFont);
  mctx.font = `800 18px ${fontStack}`;
  const gradePillWidth = Math.max(52, Math.ceil(mctx.measureText(gradeLabel).width) + 28);
  const titleMaxWidth = POSTER_WIDTH - bannerPadX * 2 - 12 - gradePillWidth;

  mctx.font = `700 22px ${fontStack}`;
  const nameLines = wrapTextLines(mctx, route.name, titleMaxWidth, 2);

  const metaLine = `${ROUTE_TYPE_LABELS[route.type]} · ${FOOT_RULE_LABELS[route.footRule]}${
    route.setterName ? ` · Tracciatore: ${route.setterName}` : ''
  }`;
  mctx.font = `500 14px ${fontStack}`;
  const metaLines = wrapTextLines(mctx, metaLine, titleMaxWidth, 2);

  const notesLines = route.notes?.trim()
    ? (() => {
        mctx.font = `400 13px ${fontStack}`;
        return wrapTextLines(mctx, route.notes.trim(), POSTER_WIDTH - bannerPadX * 2, 3);
      })()
    : [];

  const headerHeight = Math.max(
    36,
    nameLines.length * 26 + 4 + metaLines.length * 18
  );
  const notesHeight = notesLines.length > 0 ? 10 + notesLines.length * 18 : 0;
  const legendTopGap = 10;
  const legendDividerPad = 8;
  const legendRowHeight = 20;
  const bannerHeight =
    bannerPadY +
    headerHeight +
    notesHeight +
    legendTopGap +
    legendDividerPad +
    legendRowHeight +
    bannerPadY;

  const totalHeight = imageHeight + bannerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH * EXPORT_SCALE;
  canvas.height = totalHeight * EXPORT_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossibile creare il contesto grafico per esportare PNG.');
  }

  ctx.scale(EXPORT_SCALE, EXPORT_SCALE);

  // Background
  ctx.fillStyle = '#0B0F17';
  ctx.fillRect(0, 0, POSTER_WIDTH, totalHeight);

  // 1. Wall photos
  if (leftImg && leftRect) {
    ctx.drawImage(leftImg, leftRect.x, 0, leftRect.width, leftRect.height);
  }
  ctx.drawImage(primaryImg, primaryRect.x, 0, primaryRect.width, primaryRect.height);
  if (secondaryImg && secondaryRect) {
    ctx.drawImage(secondaryImg, secondaryRect.x, 0, secondaryRect.width, secondaryRect.height);
  }

  // 2. Overlay geometry (matching HoldOverlay 1:1)
  const holdMap = new Map<string, Hold>();
  for (const hold of holds) {
    holdMap.set(hold.id, hold);
  }
  const groupedSteps = groupStepsByHoldId(route.steps);
  const freehandSteps = route.steps.filter(
    (step) => !step.holdId && step.freehandPath && step.freehandPath.length >= 2
  );

  const badgeScale = primaryRect.width > 0 ? clamp(primaryRect.width / 380, 0.8, 1.25) : 1;
  const baseFactor = computeWallHoldScale(holds).strokeFactor;
  const widthFactor = primaryRect.width > 0 ? clamp(primaryRect.width / 380, 0.75, 1.35) : 1;
  const effectiveStrokeScale = clamp(baseFactor * widthFactor, 0.38, 1.35);
  const activeHaloWidth = Math.max(1.3, 1.9 * effectiveStrokeScale);
  const activeStrokeWidth = Math.max(0.85, 1.25 * effectiveStrokeScale);

  // Clip overlay strictly to image stage
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, POSTER_WIDTH, imageHeight);
  ctx.clip();

  // 2a. Dimming evenodd mask
  if (dimmingEnabled) {
    ctx.beginPath();
    ctx.rect(0, 0, POSTER_WIDTH, imageHeight);
    for (const holdId of Object.keys(groupedSteps)) {
      const hold = holdMap.get(holdId);
      if (!hold) continue;
      const rect = resolveWallRect(hold.wallId);
      if (!rect) continue;
      traceGeometrySubpath(ctx, hold.geometry, rect);
    }
    for (const step of freehandSteps) {
      if (step.freehandPath && step.freehandPath.length >= 3) {
        const rect = resolveWallRect(step.wallId);
        if (!rect) continue;
        traceFreehandSubpath(ctx, step.freehandPath, rect, true);
      }
    }
    ctx.fillStyle = `rgba(0, 0, 0, ${DIMMING_OVERLAY_OPACITY})`;
    ctx.fill('evenodd');
  }

  // 2b. Active mapped hold outlines
  const obstacles: RectBox[] = [];
  const draftBadges: Array<{
    key: string;
    anchorBounds: RectBox;
    width: number;
    height: number;
    label: string;
  }> = [];

  for (const [holdId, holdSteps] of Object.entries(groupedSteps)) {
    const hold = holdMap.get(holdId);
    if (!hold || holdSteps.length === 0) continue;
    const rect = resolveWallRect(hold.wallId);
    if (!rect) continue;
    const color = HOLD_ROLE_COLORS[holdSteps[0]?.role ?? 'hand'];

    ctx.beginPath();
    traceGeometrySubpath(ctx, hold.geometry, rect);
    ctx.strokeStyle = HOLD_ROLE_COLORS.halo;
    ctx.lineWidth = activeHaloWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.beginPath();
    traceGeometrySubpath(ctx, hold.geometry, rect);
    ctx.strokeStyle = color;
    ctx.lineWidth = activeStrokeWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();

    const bounds = getGeometryRect(hold.geometry, rect);
    obstacles.push(bounds);
    const label = buildBadgeLabel(holdSteps);
    if (label) {
      const size = measureBadgeSize(label, badgeScale);
      draftBadges.push({
        key: `badge-${holdId}`,
        anchorBounds: bounds,
        width: size.width,
        height: size.height,
        label,
      });
    }
  }

  // 2c. Freehand outlines
  for (const step of freehandSteps) {
    const points = step.freehandPath!;
    const rect = resolveWallRect(step.wallId);
    if (!rect) continue;
    const color = HOLD_ROLE_COLORS[step.role];

    ctx.beginPath();
    traceFreehandSubpath(ctx, points, rect, points.length >= 3);
    ctx.strokeStyle = HOLD_ROLE_COLORS.halo;
    ctx.lineWidth = activeHaloWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.beginPath();
    traceFreehandSubpath(ctx, points, rect, points.length >= 3);
    ctx.strokeStyle = color;
    ctx.lineWidth = activeStrokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    const bounds = getGeometryRect({ type: 'polygon', points: [...points] }, rect);
    obstacles.push(bounds);
    const label = buildBadgeLabel([step]);
    if (label) {
      const size = measureBadgeSize(label, badgeScale);
      draftBadges.push({
        key: `freehand-badge-${step.id}`,
        anchorBounds: bounds,
        width: size.width,
        height: size.height,
        label,
      });
    }
  }

  // 2d. Badges
  const laidOut = layoutHoldBadges(
    draftBadges,
    obstacles,
    POSTER_WIDTH,
    imageHeight,
    1.1 * badgeScale,
    2 * badgeScale
  );
  const posMap = new Map(laidOut.map((p) => [p.key, p]));
  const badgeFontSize = 6.2 * badgeScale;
  ctx.font = `800 ${badgeFontSize}px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  for (const b of draftBadges) {
    const pos = posMap.get(b.key);
    const bx = pos?.x ?? (b.anchorBounds.left + b.anchorBounds.right) / 2;
    const by = pos?.y ?? b.anchorBounds.top;
    ctx.strokeStyle = HOLD_ROLE_COLORS.halo;
    ctx.lineWidth = Math.max(1.6, 2.2 * badgeScale);
    ctx.strokeText(b.label, bx, by);
    ctx.fillStyle = HOLD_ROLE_COLORS.haloLight;
    ctx.fillText(b.label, bx, by);
  }
  ctx.restore();

  // 3. Bottom Banner
  ctx.fillStyle = '#0B0F17';
  ctx.fillRect(0, imageHeight, POSTER_WIDTH, bannerHeight);
  ctx.strokeStyle = '#273248';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, imageHeight + 0.5);
  ctx.lineTo(POSTER_WIDTH, imageHeight + 0.5);
  ctx.stroke();

  let cursorY = imageHeight + bannerPadY;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Route name
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `700 22px ${fontStack}`;
  for (const line of nameLines) {
    ctx.fillText(line, bannerPadX, cursorY);
    cursorY += 26;
  }

  // Meta text
  cursorY += 4;
  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 14px ${fontStack}`;
  for (const line of metaLines) {
    ctx.fillText(line, bannerPadX, cursorY);
    cursorY += 18;
  }

  // Grade pill on the right of header block
  const pillH = 34;
  const pillX = POSTER_WIDTH - bannerPadX - gradePillWidth;
  const pillY = imageHeight + bannerPadY + Math.max(0, (headerHeight - pillH) / 2);
  drawRoundedRect(ctx, pillX, pillY, gradePillWidth, pillH, pillH / 2);
  ctx.fillStyle = '#38BDF8';
  ctx.fill();
  ctx.fillStyle = '#0B0F17';
  ctx.font = `800 18px ${fontStack}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(gradeLabel, pillX + gradePillWidth / 2, pillY + pillH / 2 + 0.5);

  // Notes
  let sectionY = imageHeight + bannerPadY + headerHeight;
  if (notesLines.length > 0) {
    sectionY += 10;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `400 13px ${fontStack}`;
    for (const line of notesLines) {
      ctx.fillText(line, bannerPadX, sectionY);
      sectionY += 18;
    }
  }

  // Legend divider & row
  sectionY += legendTopGap;
  ctx.strokeStyle = '#1C2536';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(bannerPadX, sectionY + 0.5);
  ctx.lineTo(POSTER_WIDTH - bannerPadX, sectionY + 0.5);
  ctx.stroke();

  sectionY += legendDividerPad + 10;
  let legendX = bannerPadX;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const item of LEGEND_ITEMS) {
    if (item.color) {
      ctx.beginPath();
      ctx.arc(legendX + 5, sectionY, 5, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
      legendX += 15;
    } else if (item.symbol) {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 13px ${fontStack}`;
      ctx.fillText(item.symbol, legendX, sectionY);
      legendX += Math.ceil(ctx.measureText(item.symbol).width) + 5;
    }
    ctx.fillStyle = '#E2E8F0';
    ctx.font = `600 12px ${fontStack}`;
    ctx.fillText(item.label, legendX, sectionY);
    legendX += Math.ceil(ctx.measureText(item.label).width) + 14;
  }

  // Export blob
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Impossibile generare il file PNG dal canvas.'));
        }
      },
      'image/png',
      1
    );
  });

  const filename = `${sanitizeFilename(route.name)}.png`;
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };

  if (typeof File !== 'undefined' && typeof nav.share === 'function') {
    const file = new File([blob], filename, { type: 'image/png' });
    if (!nav.canShare || nav.canShare({ files: [file] })) {
      try {
        await nav.share({
          files: [file],
          title: `${route.name} · ${gradeLabel}`,
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'shared';
        }
        // Fallback to download below if browser rejects share
      }
    }
  }

  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
  return 'downloaded';
}
