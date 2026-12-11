import type { StudioProject } from '../types/studio';
import {
  analyzeLineOrientation,
  approxFraction,
  clipLineToCanvas,
  computeSightlineIntersections,
  computeThreePointAngle,
  fitBestStraightLine,
  formatCoordPair,
  formatLengthInCoordMode,
  getCanvasDimensions,
  getRegularPolygonLocalVertices,
  normToPx,
  segmentLengthPx,
} from './geometry';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const attempt = (withCors: boolean) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      if (withCors) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        if (withCors) {
          attempt(false);
        } else {
          reject(new Error('Could not load image for export'));
        }
      };
      img.src = src;
    };
    attempt(!src.startsWith('data:'));
  });
}

/**
 * Generates an edge-detected (Sobel) canvas from an HTMLImageElement
 * so faint contours in logos stand out sharply.
 */
export function buildEdgeDetectCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1000, img.naturalHeight || 1000));
  const w = Math.max(1, Math.round((img.naturalWidth || 1000) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1000) * scale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return srcCanvas;

  sctx.drawImage(img, 0, 0, w, h);
  let srcData: ImageData;
  try {
    srcData = sctx.getImageData(0, 0, w, h);
  } catch {
    return srcCanvas;
  }
  const d = srcData.data;

  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    gray[i] = 0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2];
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d');
  if (!octx) return srcCanvas;
  const out = octx.createImageData(w, h);
  const od = out.data;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx =
        -gray[i - w - 1] +
        gray[i - w + 1] -
        2 * gray[i - 1] +
        2 * gray[i + 1] -
        gray[i + w - 1] +
        gray[i + w + 1];
      const gy =
        -gray[i - w - 1] -
        2 * gray[i - w] -
        gray[i - w + 1] +
        gray[i + w - 1] +
        2 * gray[i + w] +
        gray[i + w + 1];
      const mag = Math.min(255, Math.hypot(gx, gy) * 1.15);
      const oidx = i * 4;
      const val = mag > 26 ? Math.min(255, mag * 1.35) : 0;
      od[oidx] = val;
      od[oidx + 1] = val;
      od[oidx + 2] = val;
      od[oidx + 3] = 255;
    }
  }
  octx.putImageData(out, 0, 0);
  return outCanvas;
}

export async function exportAnnotatedBlueprint(
  project: StudioProject,
  darkTheme: boolean
): Promise<void> {
  const baseDims = getCanvasDimensions(project.imageWidth, project.imageHeight, project.aspectMode);
  const exportScale = 2;
  const dims = {
    width: baseDims.width * exportScale,
    height: baseDims.height * exportScale,
  };

  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background
  ctx.fillStyle = darkTheme ? '#0B1120' : '#F8FAFC';
  ctx.fillRect(0, 0, dims.width, dims.height);

  // Reference Image
  if (project.imageDataUrl) {
    const img = await loadImageElement(project.imageDataUrl);
    const source: CanvasImageSource = project.adjustments.edgeDetect
      ? buildEdgeDetectCanvas(img)
      : img;

    const imgAspect = (img.naturalWidth || project.imageWidth) / (img.naturalHeight || project.imageHeight);
    const canvasAspect = dims.width / dims.height;
    let drawW = dims.width;
    let drawH = dims.height;
    if (imgAspect > canvasAspect) {
      drawH = dims.width / imgAspect;
    } else {
      drawW = dims.height * imgAspect;
    }

    ctx.save();
    ctx.globalAlpha = project.adjustments.opacity;
    const filters: string[] = [];
    if (project.adjustments.grayscale) filters.push('grayscale(100%)');
    if (project.adjustments.contrast !== 100) filters.push(`contrast(${project.adjustments.contrast}%)`);
    if (project.adjustments.invert) filters.push('invert(100%)');
    if (filters.length > 0) ctx.filter = filters.join(' ');

    ctx.translate(
      dims.width / 2 + project.adjustments.offsetX * dims.width,
      dims.height / 2 + project.adjustments.offsetY * dims.height
    );
    ctx.rotate((project.adjustments.rotationDeg * Math.PI) / 180);
    ctx.scale(
      project.adjustments.scale * (project.adjustments.flipX ? -1 : 1),
      project.adjustments.scale * (project.adjustments.flipY ? -1 : 1)
    );
    ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  // Grid Overlay
  const { grid } = project;
  if (grid.visible) {
    ctx.save();
    ctx.strokeStyle = grid.color;

    // Subgrid
    if (grid.subdivisions > 1) {
      ctx.globalAlpha = grid.opacity * 0.38;
      ctx.lineWidth = Math.max(1, grid.lineWidth * 0.8);
      const subCols = grid.cols * grid.subdivisions;
      const subRows = grid.rows * grid.subdivisions;
      for (let i = 1; i < subCols; i++) {
        if (i % grid.subdivisions === 0) continue;
        const x = (i / subCols) * dims.width;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, dims.height);
        ctx.stroke();
      }
      for (let j = 1; j < subRows; j++) {
        if (j % grid.subdivisions === 0) continue;
        const y = (j / subRows) * dims.height;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(dims.width, y);
        ctx.stroke();
      }
    }

    // Major grid
    ctx.globalAlpha = grid.opacity;
    ctx.lineWidth = grid.lineWidth * 1.4;
    for (let i = 0; i <= grid.cols; i++) {
      const x = (i / grid.cols) * dims.width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, dims.height);
      ctx.stroke();
    }
    for (let j = 0; j <= grid.rows; j++) {
      const y = (j / grid.rows) * dims.height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dims.width, y);
      ctx.stroke();
    }

    // Rule of thirds
    if (grid.showThirds) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, grid.opacity * 1.25);
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 8]);
      for (const t of [1 / 3, 2 / 3]) {
        ctx.beginPath();
        ctx.moveTo(t * dims.width, 0);
        ctx.lineTo(t * dims.width, dims.height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, t * dims.height);
        ctx.lineTo(dims.width, t * dims.height);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Diagonals
    if (grid.showDiagonals) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, grid.opacity * 1.1);
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 10]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(dims.width, dims.height);
      ctx.moveTo(dims.width, 0);
      ctx.lineTo(0, dims.height);
      ctx.stroke();
      ctx.restore();
    }

    // Center Crosshair
    if (grid.showCenterCrosshair) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, grid.opacity * 1.45);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(dims.width / 2, 0);
      ctx.lineTo(dims.width / 2, dims.height);
      ctx.moveTo(0, dims.height / 2);
      ctx.lineTo(dims.width, dims.height / 2);
      ctx.stroke();
      ctx.restore();
    }

    // Labels
    if (grid.showLabels) {
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.font = '600 18px "JetBrains Mono", monospace';
      const step = Math.max(1, Math.ceil(grid.cols / 16));
      for (let i = 0; i <= grid.cols; i += step) {
        const nx = i / grid.cols;
        const x = nx * dims.width;
        const label = formatCoordPair({ x: nx, y: 0 }, grid.coordMode, grid, baseDims).xLabel;
        ctx.fillStyle = darkTheme ? 'rgba(11,17,32,0.75)' : 'rgba(255,255,255,0.85)';
        ctx.fillRect(x + 4, 6, ctx.measureText(label).width + 8, 22);
        ctx.fillStyle = grid.color;
        ctx.fillText(label, x + 8, 22);
      }
      const rowStep = Math.max(1, Math.ceil(grid.rows / 16));
      for (let j = 1; j <= grid.rows; j += rowStep) {
        const ny = j / grid.rows;
        const y = ny * dims.height;
        const label = formatCoordPair({ x: 0, y: ny }, grid.coordMode, grid, baseDims).yLabel;
        ctx.fillStyle = darkTheme ? 'rgba(11,17,32,0.75)' : 'rgba(255,255,255,0.85)';
        ctx.fillRect(6, y - 22, ctx.measureText(label).width + 8, 22);
        ctx.fillStyle = grid.color;
        ctx.fillText(label, 10, y - 6);
      }
      ctx.restore();
    }

    ctx.restore();
  }

  // Base Unit Reference length
  const baseRuler = project.annotations.find((a) => a.id === project.baseUnitId && a.type === 'ruler');
  const basePxLen =
    baseRuler && baseRuler.type === 'ruler' ? segmentLengthPx(baseRuler.p1, baseRuler.p2, baseDims) : null;

  const drawLabelPill = (text: string, x: number, y: number, color: string) => {
    ctx.save();
    ctx.font = '600 20px "JetBrains Mono", monospace';
    const padX = 10;
    const w = ctx.measureText(text).width + padX * 2;
    const h = 28;
    ctx.fillStyle = 'rgba(11, 17, 32, 0.88)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1);
    ctx.restore();
  };

  // Annotations
  for (const ann of project.annotations) {
    if (!ann.visible) continue;
    ctx.save();
    ctx.strokeStyle = ann.color;
    ctx.fillStyle = ann.color;

    if (ann.type === 'ruler') {
      const a = normToPx(ann.p1, dims);
      const b = normToPx(ann.p2, dims);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      for (const pt of [a, b]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      const lenStr = formatLengthInCoordMode(
        ann.p2.x - ann.p1.x,
        ann.p2.y - ann.p1.y,
        grid.coordMode,
        grid,
        baseDims
      );
      const orient = analyzeLineOrientation(ann.p1, ann.p2, baseDims);
      const segPx = segmentLengthPx(ann.p1, ann.p2, baseDims);
      const ratio = basePxLen && basePxLen > 1 ? segPx / basePxLen : null;
      const frac = ratio ? approxFraction(ratio) : '';
      const label = ratio
        ? `${lenStr} · ${ratio.toFixed(2)}×${frac ? ` (${frac})` : ''} · ${orient.angleDeg.toFixed(1)}°`
        : `${lenStr} · ${orient.angleDeg.toFixed(1)}°`;
      drawLabelPill(label, (a.x + b.x) / 2, (a.y + b.y) / 2 - 22, ann.color);
    } else if (ann.type === 'sightline') {
      const clipped = clipLineToCanvas(ann.p1, ann.p2, dims, ann.extendBoth);
      if (clipped) {
        ctx.save();
        ctx.setLineDash([14, 10]);
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(clipped.start.x, clipped.start.y);
        ctx.lineTo(clipped.end.x, clipped.end.y);
        ctx.stroke();
        ctx.restore();
      }
      const a = normToPx(ann.p1, dims);
      const b = normToPx(ann.p2, dims);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      for (const pt of [a, b]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      const orient = analyzeLineOrientation(ann.p1, ann.p2, baseDims);
      drawLabelPill(`${ann.name} · ${orient.angleDeg.toFixed(1)}°`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 22, ann.color);
    } else if (ann.type === 'straightness') {
      const fit = fitBestStraightLine(ann.points, dims);
      if (fit) {
        const clipped = clipLineToCanvas(fit.p1Norm, fit.p2Norm, dims, true);
        if (clipped) {
          ctx.save();
          ctx.setLineDash([12, 8]);
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(clipped.start.x, clipped.start.y);
          ctx.lineTo(clipped.end.x, clipped.end.y);
          ctx.stroke();
          ctx.restore();
        }
        for (const pr of fit.projections) {
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(pr.originalPx.x, pr.originalPx.y);
          ctx.lineTo(pr.projectedPx.x, pr.projectedPx.y);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pr.originalPx.x, pr.originalPx.y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
        drawLabelPill(
          `${fit.verdict} (${fit.maxDeviationPct.toFixed(2)}% dev)`,
          fit.mean.x,
          fit.mean.y - 26,
          ann.color
        );
      }
    } else if (ann.type === 'box') {
      const a = normToPx(ann.p1, dims);
      const b = normToPx(ann.p2, dims);
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(b.x - a.x);
      const h = Math.abs(b.y - a.y);
      ctx.fillStyle = ann.color + '1A';
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 3.5;
      ctx.strokeRect(x, y, w, h);
      // Center crosshair
      const cx = x + w / 2;
      const cy = y + h / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy);
      ctx.lineTo(cx + 14, cy);
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx, cy + 14);
      ctx.stroke();
      const aspect = h > 0 ? w / h : 0;
      drawLabelPill(
        `W:H ${aspect.toFixed(2)}:1 · ${(Math.abs(ann.p2.x - ann.p1.x) * 100).toFixed(1)}%×${(
          Math.abs(ann.p2.y - ann.p1.y) * 100
        ).toFixed(1)}%`,
        cx,
        y - 18,
        ann.color
      );
    } else if (ann.type === 'shape') {
      const cPx = normToPx(ann.center, dims);
      const rxPx = ann.rx * dims.width;
      const ryPx = ann.ry * dims.height;

      ctx.save();
      ctx.translate(cPx.x, cPx.y);
      ctx.rotate((ann.rotationDeg * Math.PI) / 180);

      ctx.beginPath();
      if (ann.kind === 'rect') {
        ctx.rect(-rxPx, -ryPx, rxPx * 2, ryPx * 2);
      } else if (ann.kind === 'circle') {
        ctx.ellipse(0, 0, rxPx, ryPx, 0, 0, Math.PI * 2);
      } else {
        const verts = getRegularPolygonLocalVertices(rxPx, ryPx, ann.sides);
        verts.forEach((v, idx) => {
          if (idx === 0) ctx.moveTo(v.x, v.y);
          else ctx.lineTo(v.x, v.y);
        });
        ctx.closePath();
      }

      ctx.save();
      ctx.globalAlpha = ann.fillOpacity;
      ctx.fillStyle = ann.color;
      ctx.fill();
      ctx.restore();

      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Center crosshair
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(12, 0);
      ctx.moveTo(0, -12);
      ctx.lineTo(0, 12);
      ctx.stroke();
      ctx.restore();

      const wPct = ann.rx * 200;
      const hPct = ann.ry * 200;
      drawLabelPill(
        `${ann.name} · ${wPct.toFixed(0)}%×${hPct.toFixed(0)}%${
          ann.rotationDeg !== 0 ? ` · ${ann.rotationDeg.toFixed(0)}°` : ''
        }`,
        cPx.x,
        cPx.y - ryPx - 20,
        ann.color
      );
    } else if (ann.type === 'angle') {
      const a = normToPx(ann.p1, dims);
      const v = normToPx(ann.vertex, dims);
      const b = normToPx(ann.p2, dims);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(v.x, v.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const info = computeThreePointAngle(ann.p1, ann.vertex, ann.p2, dims);
      ctx.beginPath();
      ctx.arc(v.x, v.y, 44, info.startRad, info.endRad, info.anticlockwise);
      ctx.stroke();
      drawLabelPill(`${info.angleDeg.toFixed(1)}°`, v.x, v.y - 34, ann.color);
    } else if (ann.type === 'pin') {
      const pt = normToPx(ann.point, dims);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 10, 0, Math.PI * 2);
      ctx.fill();
      const c = formatCoordPair(ann.point, grid.coordMode, grid, baseDims);
      drawLabelPill(`${ann.name} (${c.summary})`, pt.x, pt.y - 24, ann.color);
    }

    ctx.restore();
  }

  // Intersections
  const intersections = computeSightlineIntersections(project.annotations, baseDims);
  for (const ix of intersections) {
    const pt = normToPx(ix.point, dims);
    ctx.save();
    ctx.strokeStyle = '#FACC15';
    ctx.fillStyle = '#0B1120';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const coord = formatCoordPair(ix.point, grid.coordMode, grid, baseDims);
    drawLabelPill(`× ${coord.summary}`, pt.x, pt.y + 28, '#FACC15');
    ctx.restore();
  }

  // Trigger download
  let url: string;
  try {
    url = canvas.toDataURL('image/png');
  } catch {
    throw new Error(
      'This remote image host blocks PNG export (CORS). Copy and paste the image with Ctrl+V or upload the file to export.'
    );
  }
  const link = document.createElement('a');
  const safeName = (project.imageName || 'blueprint').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase();
  link.download = `gridsight-${safeName}.png`;
  link.href = url;
  link.click();
}
