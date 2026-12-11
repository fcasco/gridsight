import type {
  Annotation,
  CanvasAspectMode,
  CoordMode,
  GridSettings,
  IntersectionPoint,
  Point2D,
} from '../types/studio';

export interface CanvasDimensions {
  width: number;
  height: number;
}

/**
 * Computes canonical virtual canvas pixel dimensions based on source image
 * dimensions and selected aspect mode. Keeps coordinate precision high.
 */
export function getCanvasDimensions(
  imageWidth: number,
  imageHeight: number,
  aspectMode: CanvasAspectMode
): CanvasDimensions {
  const safeW = Math.max(100, imageWidth || 1000);
  const safeH = Math.max(100, imageHeight || 1000);
  const baseSize = 1000;

  switch (aspectMode) {
    case '1:1':
      return { width: baseSize, height: baseSize };
    case '16:9':
      return { width: 1280, height: 720 };
    case '4:3':
      return { width: 1200, height: 900 };
    case 'image':
    default: {
      const aspect = safeW / safeH;
      if (aspect >= 1) {
        return { width: baseSize, height: Math.round(baseSize / aspect) };
      }
      return { width: Math.round(baseSize * aspect), height: baseSize };
    }
  }
}

export function normToPx(p: Point2D, dims: CanvasDimensions): { x: number; y: number } {
  return {
    x: p.x * dims.width,
    y: p.y * dims.height,
  };
}

export function pxToNorm(x: number, y: number, dims: CanvasDimensions): Point2D {
  return {
    x: x / dims.width,
    y: y / dims.height,
  };
}

export function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

export function snapNormalizedPoint(p: Point2D, grid: GridSettings): Point2D {
  if (!grid.snapToGrid && !grid.snapToSubgrid) return p;
  const mult = grid.snapToSubgrid ? grid.subdivisions : 1;
  const stepsX = Math.max(1, grid.cols * mult);
  const stepsY = Math.max(1, grid.rows * mult);
  return {
    x: clamp01(Math.round(p.x * stepsX) / stepsX),
    y: clamp01(Math.round(p.y * stepsY) / stepsY),
  };
}

/**
 * Formats a normalized coordinate pair (nx, ny) into the selected coordinate mode.
 * Note: centered500 follows Forza / Xbox vinyl editor convention where center is (0, 0),
 * X goes -500 (left) to +500 (right), and Y goes +500 (top) to -500 (bottom).
 */
export function formatCoordPair(
  p: Point2D,
  coordMode: CoordMode,
  grid: GridSettings,
  dims: CanvasDimensions
): { xLabel: string; yLabel: string; summary: string } {
  switch (coordMode) {
    case 'centered500': {
      const cx = (p.x - 0.5) * 1000;
      const cy = (0.5 - p.y) * 1000;
      const xLabel = `${cx >= 0 ? '+' : ''}${cx.toFixed(0)}`;
      const yLabel = `${cy >= 0 ? '+' : ''}${cy.toFixed(0)}`;
      return { xLabel, yLabel, summary: `X ${xLabel}, Y ${yLabel}` };
    }
    case 'cells': {
      const gx = p.x * grid.cols;
      const gy = p.y * grid.rows;
      const xLabel = gx.toFixed(2);
      const yLabel = gy.toFixed(2);
      return { xLabel, yLabel, summary: `C ${xLabel}, R ${yLabel}` };
    }
    case 'pixels': {
      const px = p.x * dims.width;
      const py = p.y * dims.height;
      const xLabel = `${Math.round(px)}px`;
      const yLabel = `${Math.round(py)}px`;
      return { xLabel, yLabel, summary: `${Math.round(px)}, ${Math.round(py)} px` };
    }
    case 'percent':
    default: {
      const px = p.x * 100;
      const py = p.y * 100;
      const xLabel = `${px.toFixed(1)}%`;
      const yLabel = `${py.toFixed(1)}%`;
      return { xLabel, yLabel, summary: `${xLabel}, ${yLabel}` };
    }
  }
}

export function formatLengthInCoordMode(
  dxNorm: number,
  dyNorm: number,
  coordMode: CoordMode,
  grid: GridSettings,
  dims: CanvasDimensions
): string {
  const pxLen = Math.hypot(dxNorm * dims.width, dyNorm * dims.height);
  switch (coordMode) {
    case 'centered500': {
      const units = Math.hypot(dxNorm * 1000, dyNorm * 1000);
      return `${units.toFixed(1)} u`;
    }
    case 'cells': {
      const cells = Math.hypot(dxNorm * grid.cols, dyNorm * grid.rows);
      return `${cells.toFixed(2)} cells`;
    }
    case 'pixels':
      return `${pxLen.toFixed(1)} px`;
    case 'percent':
    default: {
      // Relative to canvas width
      const pct = (pxLen / dims.width) * 100;
      return `${pct.toFixed(1)}%`;
    }
  }
}

/**
 * Computes segment length in canonical pixel space (relative to dims.width / dims.height)
 */
export function segmentLengthPx(p1: Point2D, p2: Point2D, dims: CanvasDimensions): number {
  const a = normToPx(p1, dims);
  const b = normToPx(p2, dims);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Returns angle in degrees in [0, 180) and axis alignment feedback
 * (how close the line is to horizontal 0°, vertical 90°, or 45° diagonal).
 */
export function analyzeLineOrientation(
  p1: Point2D,
  p2: Point2D,
  dims: CanvasDimensions
): {
  angleDeg: number;
  signedAngleDeg: number;
  nearestAxisLabel: string;
  axisDeltaDeg: number;
  isTrueAxisAligned: boolean;
} {
  const a = normToPx(p1, dims);
  const b = normToPx(p2, dims);
  const dx = b.x - a.x;
  const dy = -(b.y - a.y); // mathematical Y-up for intuitive angle readout
  const rawRad = Math.atan2(dy, dx);
  const signedAngleDeg = (rawRad * 180) / Math.PI;
  let angleDeg = signedAngleDeg % 180;
  if (angleDeg < 0) angleDeg += 180;

  const targets = [
    { deg: 0, label: 'Horizontal (0°)' },
    { deg: 45, label: '45° Diagonal' },
    { deg: 90, label: 'Vertical (90°)' },
    { deg: 135, label: '135° Diagonal' },
    { deg: 180, label: 'Horizontal (180°)' },
  ];

  let bestTarget = targets[0];
  let bestDelta = 180;
  for (const t of targets) {
    const delta = Math.abs(angleDeg - t.deg);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestTarget = t;
    }
  }

  return {
    angleDeg,
    signedAngleDeg,
    nearestAxisLabel: bestTarget.label,
    axisDeltaDeg: bestDelta,
    isTrueAxisAligned: bestDelta <= 0.35,
  };
}

/**
 * Clips an infinite line (or forward ray) passing through p1 and p2
 * to the rectangular workspace [0, width] x [0, height].
 */
export function clipLineToCanvas(
  p1: Point2D,
  p2: Point2D,
  dims: CanvasDimensions,
  extendBoth: boolean
): { start: { x: number; y: number }; end: { x: number; y: number } } | null {
  const a = normToPx(p1, dims);
  const b = normToPx(p2, dims);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return null;

  // Parametric line: P(t) = a + t * (dx, dy)
  let tMin = extendBoth ? -1e6 : 0;
  let tMax = 1e6;

  const checkBound = (p: number, q: number) => {
    if (Math.abs(p) < 1e-8) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > tMax) return false;
      if (r > tMin) tMin = r;
    } else {
      if (r < tMin) return false;
      if (r < tMax) tMax = r;
    }
    return true;
  };

  if (!checkBound(-dx, a.x)) return null;
  if (!checkBound(dx, dims.width - a.x)) return null;
  if (!checkBound(-dy, a.y)) return null;
  if (!checkBound(dy, dims.height - a.y)) return null;

  if (tMin > tMax) return null;

  return {
    start: { x: a.x + tMin * dx, y: a.y + tMin * dy },
    end: { x: a.x + tMax * dx, y: a.y + tMax * dy },
  };
}

export interface BestFitLineResult {
  mean: { x: number; y: number };
  dir: { x: number; y: number };
  p1Norm: Point2D;
  p2Norm: Point2D;
  projections: Array<{
    originalPx: { x: number; y: number };
    projectedPx: { x: number; y: number };
    deviationPx: number;
  }>;
  maxDeviationPx: number;
  maxDeviationPct: number;
  rmsDeviationPx: number;
  angleDeg: number;
  verdict: 'True Straight' | 'Near Straight' | 'Curved / Misaligned';
}

/**
 * Total Least Squares (orthogonal distance regression) best-fit line for 2+ points.
 * Handles vertical, horizontal, and arbitrary diagonal lines accurately.
 */
export function fitBestStraightLine(
  points: Point2D[],
  dims: CanvasDimensions
): BestFitLineResult | null {
  if (points.length < 2) return null;
  const pts = points.map((p) => normToPx(p, dims));
  const n = pts.length;
  const meanX = pts.reduce((s, p) => s + p.x, 0) / n;
  const meanY = pts.reduce((s, p) => s + p.y, 0) / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  // Principal eigenvector of 2x2 covariance matrix
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);

  const projections = pts.map((p) => {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    const proj = dx * ux + dy * uy;
    const px = meanX + proj * ux;
    const py = meanY + proj * uy;
    const dev = Math.hypot(p.x - px, p.y - py);
    return {
      originalPx: p,
      projectedPx: { x: px, y: py },
      deviationPx: dev,
    };
  });

  const maxDeviationPx = projections.reduce((m, pr) => Math.max(m, pr.deviationPx), 0);
  const rmsDeviationPx = Math.sqrt(
    projections.reduce((s, pr) => s + pr.deviationPx * pr.deviationPx, 0) / n
  );
  const diag = Math.hypot(dims.width, dims.height);
  const maxDeviationPct = (maxDeviationPx / diag) * 100;

  let verdict: BestFitLineResult['verdict'] = 'True Straight';
  if (maxDeviationPct > 1.0) {
    verdict = 'Curved / Misaligned';
  } else if (maxDeviationPct > 0.35) {
    verdict = 'Near Straight';
  }

  const p1Norm = pxToNorm(meanX - ux * 100, meanY - uy * 100, dims);
  const p2Norm = pxToNorm(meanX + ux * 100, meanY + uy * 100, dims);

  let angleDeg = ((-Math.atan2(uy, ux) * 180) / Math.PI) % 180;
  if (angleDeg < 0) angleDeg += 180;

  return {
    mean: { x: meanX, y: meanY },
    dir: { x: ux, y: uy },
    p1Norm,
    p2Norm,
    projections,
    maxDeviationPx,
    maxDeviationPct,
    rmsDeviationPx,
    angleDeg,
    verdict,
  };
}

/**
 * Finds all intersections inside [0, 1]^2 between visible Sightlines and Straightness axes.
 */
export function computeSightlineIntersections(
  annotations: Annotation[],
  dims: CanvasDimensions
): IntersectionPoint[] {
  interface LineSeg {
    id: string;
    name: string;
    a: { x: number; y: number };
    b: { x: number; y: number };
  }

  const lines: LineSeg[] = [];
  for (const ann of annotations) {
    if (!ann.visible) continue;
    if (ann.type === 'sightline') {
      lines.push({
        id: ann.id,
        name: ann.name,
        a: normToPx(ann.p1, dims),
        b: normToPx(ann.p2, dims),
      });
    } else if (ann.type === 'straightness' && ann.points.length >= 2) {
      const fit = fitBestStraightLine(ann.points, dims);
      if (fit) {
        lines.push({
          id: ann.id,
          name: ann.name,
          a: normToPx(fit.p1Norm, dims),
          b: normToPx(fit.p2Norm, dims),
        });
      }
    }
  }

  const results: IntersectionPoint[] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const l1 = lines[i];
      const l2 = lines[j];
      const x1 = l1.a.x, y1 = l1.a.y;
      const x2 = l1.b.x, y2 = l1.b.y;
      const x3 = l2.a.x, y3 = l2.a.y;
      const x4 = l2.b.x, y4 = l2.b.y;

      const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
      if (Math.abs(denom) < 1e-4) continue; // parallel

      const ix = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / denom;
      const iy = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / denom;

      const normPt = pxToNorm(ix, iy, dims);
      if (normPt.x >= -0.02 && normPt.x <= 1.02 && normPt.y >= -0.02 && normPt.y <= 1.02) {
        results.push({
          id: `${l1.id}__${l2.id}`,
          lineAId: l1.id,
          lineBId: l2.id,
          lineAName: l1.name,
          lineBName: l2.name,
          point: normPt,
        });
      }
    }
  }

  return results;
}

export function computeThreePointAngle(
  p1: Point2D,
  vertex: Point2D,
  p2: Point2D,
  dims: CanvasDimensions
): { angleDeg: number; startRad: number; endRad: number; anticlockwise: boolean } {
  const a = normToPx(p1, dims);
  const v = normToPx(vertex, dims);
  const b = normToPx(p2, dims);

  const a1 = Math.atan2(a.y - v.y, a.x - v.x);
  const a2 = Math.atan2(b.y - v.y, b.x - v.x);

  let diff = a2 - a1;
  while (diff <= -Math.PI) diff += 2 * Math.PI;
  while (diff > Math.PI) diff -= 2 * Math.PI;

  const angleDeg = (Math.abs(diff) * 180) / Math.PI;
  return {
    angleDeg,
    startRad: a1,
    endRad: a2,
    anticlockwise: diff < 0,
  };
}

/**
 * Approximates a positive ratio (e.g. 0.502 -> "1/2", 1.618 -> "8/5") with small denominator.
 */
export function approxFraction(value: number, maxDenom = 12): string {
  if (!isFinite(value) || value <= 0) return '';
  let bestNum = 1;
  let bestDen = 1;
  let bestErr = Math.abs(value - 1);

  for (let den = 1; den <= maxDenom; den++) {
    const num = Math.round(value * den);
    if (num === 0) continue;
    const err = Math.abs(value - num / den);
    if (err < bestErr - 1e-5) {
      bestErr = err;
      bestNum = num;
      bestDen = den;
    }
  }

  if (bestErr / value > 0.04) return '';
  if (bestDen === 1) return `${bestNum}:1`;
  return `${bestNum}/${bestDen}`;
}

export function applyShiftAngleSnap(anchor: Point2D, cursor: Point2D, dims: CanvasDimensions): Point2D {
  const a = normToPx(anchor, dims);
  const c = normToPx(cursor, dims);
  const dx = c.x - a.x;
  const dy = c.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4) return cursor;
  const rawAngle = Math.atan2(dy, dx);
  const step = Math.PI / 12; // 15 deg increments
  const snappedAngle = Math.round(rawAngle / step) * step;
  const sx = a.x + Math.cos(snappedAngle) * dist;
  const sy = a.y + Math.sin(snappedAngle) * dist;
  return {
    x: clamp01(sx / dims.width),
    y: clamp01(sy / dims.height),
  };
}

/**
 * Generates vertices in unrotated local space centered at (0, 0) with half-extents (rxPx, ryPx)
 * for a regular polygon of `sides` sides (top vertex pointing upward at -90 deg).
 */
export function getRegularPolygonLocalVertices(
  rxPx: number,
  ryPx: number,
  sides: number
): Array<{ x: number; y: number }> {
  const n = Math.max(3, Math.min(12, Math.round(sides)));
  const pts: Array<{ x: number; y: number }> = [];
  const startAngle = -Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const theta = startAngle + (i * 2 * Math.PI) / n;
    pts.push({
      x: Math.cos(theta) * rxPx,
      y: Math.sin(theta) * ryPx,
    });
  }
  return pts;
}

export function localToCanvasPx(
  cx: number,
  cy: number,
  lx: number,
  ly: number,
  rotationDeg: number
): { x: number; y: number } {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  };
}

export function canvasPxToLocal(
  px: number,
  py: number,
  cx: number,
  cy: number,
  rotationDeg: number
): { x: number; y: number } {
  const dx = px - cx;
  const dy = py - cy;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}
