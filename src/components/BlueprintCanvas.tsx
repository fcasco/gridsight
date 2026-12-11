import {
  Check,
  Maximize2,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Annotation,
  IntersectionPoint,
  Point2D,
  StudioProject,
  ToolMode,
} from '../types/studio';
import { buildEdgeDetectCanvas } from '../utils/exportBlueprint';
import {
  analyzeLineOrientation,
  applyShiftAngleSnap,
  approxFraction,
  clamp01,
  clipLineToCanvas,
  computeThreePointAngle,
  fitBestStraightLine,
  formatCoordPair,
  formatLengthInCoordMode,
  getCanvasDimensions,
  normToPx,
  pxToNorm,
  segmentLengthPx,
  snapNormalizedPoint,
} from '../utils/geometry';

interface BlueprintCanvasProps {
  project: StudioProject;
  activeTool: ToolMode;
  selectedId: string | null;
  intersections: IntersectionPoint[];
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: Annotation) => void;
  onUpdateAnnotation: (ann: Annotation) => void;
  onUploadFile: (file: File) => void;
  darkTheme: boolean;
}

interface HandleDragState {
  annId: string;
  handleKey: string; // 'p1' | 'p2' | 'vertex' | 'point' | 'pt-0' ...
}

export const BlueprintCanvas: React.FC<BlueprintCanvasProps> = ({
  project,
  activeTool,
  selectedId,
  intersections,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onUploadFile,
  darkTheme,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [viewportSize, setViewportSize] = useState({ w: 960, h: 720 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showLoupe, setShowLoupe] = useState(true);

  const [draftPoints, setDraftPoints] = useState<Point2D[]>([]);
  const [cursorNorm, setCursorNorm] = useState<Point2D | null>(null);
  const [handleDrag, setHandleDrag] = useState<HandleDragState | null>(null);
  const [loadedImageEl, setLoadedImageEl] = useState<HTMLImageElement | null>(null);

  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const dims = useMemo(
    () => getCanvasDimensions(project.imageWidth, project.imageHeight, project.aspectMode),
    [project.imageWidth, project.imageHeight, project.aspectMode]
  );

  // Measure viewport container
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportSize({
          w: Math.max(200, entry.contentRect.width),
          h: Math.max(200, entry.contentRect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute base fit scale so the canonical canvas fits comfortably in the viewport
  const baseFitScale = useMemo(() => {
    const pad = 56;
    const sx = (viewportSize.w - pad) / dims.width;
    const sy = (viewportSize.h - pad) / dims.height;
    return Math.max(0.15, Math.min(sx, sy));
  }, [viewportSize, dims]);

  const effectiveScale = baseFitScale * zoom;
  const invScale = 1 / effectiveScale;

  // Load image element whenever imageDataUrl changes
  useEffect(() => {
    if (!project.imageDataUrl) {
      setLoadedImageEl(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      setLoadedImageEl(img);
      imgRef.current = img;
    };
    img.src = project.imageDataUrl;
  }, [project.imageDataUrl]);

  // Render edge detection canvas when enabled
  useEffect(() => {
    if (!project.adjustments.edgeDetect || !loadedImageEl || !edgeCanvasRef.current) return;
    const processed = buildEdgeDetectCanvas(loadedImageEl);
    const target = edgeCanvasRef.current;
    target.width = processed.width;
    target.height = processed.height;
    const ctx = target.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(processed, 0, 0);
    }
  }, [project.adjustments.edgeDetect, loadedImageEl]);

  // Reset draft points when switching tool
  useEffect(() => {
    setDraftPoints([]);
  }, [activeTool]);

  // Keyboard modifiers (Space for pan, Shift for angle snap, Escape to cancel draft, Enter to finish straightness)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (e.key === 'Shift') setShiftPressed(true);
      if (e.key === 'Escape') {
        setDraftPoints([]);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
      if (e.key === 'Shift') setShiftPressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  // Convert client pointer coordinates to normalized [0,1] canvas coordinates
  const clientToNorm = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const el = viewportRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const vx = clientX - rect.left - rect.width / 2 - pan.x;
      const vy = clientY - rect.top - rect.height / 2 - pan.y;
      const cx = vx / effectiveScale + dims.width / 2;
      const cy = vy / effectiveScale + dims.height / 2;
      return pxToNorm(cx, cy, dims);
    },
    [pan, effectiveScale, dims]
  );

  // Compute snapped + optional shift-snapped cursor point
  const getTargetPoint = useCallback(
    (rawNorm: Point2D, anchor?: Point2D): Point2D => {
      let pt = { x: clamp01(rawNorm.x), y: clamp01(rawNorm.y) };
      if (shiftPressed && anchor) {
        pt = applyShiftAngleSnap(anchor, pt, dims);
      }
      if (project.grid.snapToGrid || project.grid.snapToSubgrid) {
        pt = snapNormalizedPoint(pt, project.grid);
      }
      return pt;
    },
    [shiftPressed, dims, project.grid]
  );

  // Draw live 4x Magnifier Loupe in corner
  useEffect(() => {
    if (!showLoupe || !cursorNorm || !loupeCanvasRef.current) return;
    const canvas = loupeCanvasRef.current;
    const size = 116;
    if (canvas.width !== size) canvas.width = size;
    if (canvas.height !== size) canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = darkTheme ? '#0B1120' : '#F8FAFC';
    ctx.fillRect(0, 0, size, size);

    const src = project.adjustments.edgeDetect && edgeCanvasRef.current
      ? edgeCanvasRef.current
      : loadedImageEl;

    if (src) {
      const magZoom = 3.2;
      ctx.save();
      ctx.translate(size / 2, size / 2);
      ctx.scale(magZoom, magZoom);

      const cursorPx = normToPx(cursorNorm, dims);
      ctx.translate(-cursorPx.x * 0.25, -cursorPx.y * 0.25);

      const imgAspect =
        (loadedImageEl?.naturalWidth || project.imageWidth) /
        (loadedImageEl?.naturalHeight || project.imageHeight);
      const canvasAspect = dims.width / dims.height;
      let drawW = dims.width * 0.25;
      let drawH = dims.height * 0.25;
      if (imgAspect > canvasAspect) {
        drawH = drawW / imgAspect;
      } else {
        drawW = drawH * imgAspect;
      }

      ctx.translate(
        (dims.width / 2 + project.adjustments.offsetX * dims.width) * 0.25,
        (dims.height / 2 + project.adjustments.offsetY * dims.height) * 0.25
      );
      ctx.rotate((project.adjustments.rotationDeg * Math.PI) / 180);
      ctx.scale(
        project.adjustments.scale * (project.adjustments.flipX ? -1 : 1),
        project.adjustments.scale * (project.adjustments.flipY ? -1 : 1)
      );
      ctx.globalAlpha = project.adjustments.opacity;
      ctx.drawImage(src, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // Loupe crosshair
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.7)';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 8, 0, Math.PI * 2);
    ctx.stroke();
  }, [
    showLoupe,
    cursorNorm,
    loadedImageEl,
    project.adjustments,
    project.imageWidth,
    project.imageHeight,
    dims,
    darkTheme,
  ]);

  const finishStraightnessCheck = useCallback(
    (pts: Point2D[]) => {
      if (pts.length < 3) return;
      const count = project.annotations.filter((a) => a.type === 'straightness').length + 1;
      const newAnn: Annotation = {
        id: `straight-${Date.now()}`,
        type: 'straightness',
        name: `Straightness Check ${count}`,
        points: pts,
        color: '#34D399',
        visible: true,
      };
      onAddAnnotation(newAnn);
      onSelectAnnotation(newAnn.id);
      setDraftPoints([]);
    },
    [project.annotations, onAddAnnotation, onSelectAnnotation]
  );

  // Enter key completes straightness check
  useEffect(() => {
    const onEnter = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && activeTool === 'straightness' && draftPoints.length >= 3) {
        finishStraightnessCheck(draftPoints);
      }
    };
    window.addEventListener('keydown', onEnter);
    return () => window.removeEventListener('keydown', onEnter);
  }, [activeTool, draftPoints, finishStraightnessCheck]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.4, Math.min(8, Number((z * factor).toFixed(3)))));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    // Middle click or Pan mode or Spacebar
    if (e.button === 1 || activeTool === 'pan' || spacePressed) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setIsPanning(true);
      panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      return;
    }

    if (e.button !== 0) return;

    const raw = clientToNorm(e.clientX, e.clientY);
    if (!raw) return;

    if (activeTool === 'select') {
      onSelectAnnotation(null);
      return;
    }

    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : undefined;
    const pt = getTargetPoint(raw, anchor);

    if (activeTool === 'pin') {
      const count = project.annotations.filter((a) => a.type === 'pin').length + 1;
      const ann: Annotation = {
        id: `pin-${Date.now()}`,
        type: 'pin',
        name: `P${count}`,
        point: pt,
        color: '#A78BFA',
        visible: true,
      };
      onAddAnnotation(ann);
      onSelectAnnotation(ann.id);
      return;
    }

    if (activeTool === 'ruler') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else {
        const count = project.annotations.filter((a) => a.type === 'ruler').length + 1;
        const ann: Annotation = {
          id: `ruler-${Date.now()}`,
          type: 'ruler',
          name: `Measure ${count}`,
          p1: draftPoints[0],
          p2: pt,
          color: '#22D3EE',
          visible: true,
        };
        onAddAnnotation(ann);
        onSelectAnnotation(ann.id);
        setDraftPoints([]);
      }
      return;
    }

    if (activeTool === 'sightline') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else {
        const count = project.annotations.filter((a) => a.type === 'sightline').length + 1;
        const ann: Annotation = {
          id: `sight-${Date.now()}`,
          type: 'sightline',
          name: `Sightline ${count}`,
          p1: draftPoints[0],
          p2: pt,
          extendBoth: true,
          color: '#F59E0B',
          visible: true,
        };
        onAddAnnotation(ann);
        onSelectAnnotation(ann.id);
        setDraftPoints([]);
      }
      return;
    }

    if (activeTool === 'box') {
      if (draftPoints.length === 0) {
        setDraftPoints([pt]);
      } else {
        const count = project.annotations.filter((a) => a.type === 'box').length + 1;
        const ann: Annotation = {
          id: `box-${Date.now()}`,
          type: 'box',
          name: `Proportion Box ${count}`,
          p1: draftPoints[0],
          p2: pt,
          color: '#38BDF8',
          visible: true,
        };
        onAddAnnotation(ann);
        onSelectAnnotation(ann.id);
        setDraftPoints([]);
      }
      return;
    }

    if (activeTool === 'angle') {
      if (draftPoints.length < 2) {
        setDraftPoints([...draftPoints, pt]);
      } else {
        const count = project.annotations.filter((a) => a.type === 'angle').length + 1;
        const ann: Annotation = {
          id: `angle-${Date.now()}`,
          type: 'angle',
          name: `Angle ${count}`,
          p1: draftPoints[0],
          vertex: draftPoints[1],
          p2: pt,
          color: '#FB7185',
          visible: true,
        };
        onAddAnnotation(ann);
        onSelectAnnotation(ann.id);
        setDraftPoints([]);
      }
      return;
    }

    if (activeTool === 'straightness') {
      setDraftPoints([...draftPoints, pt]);
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isPanning && panStartRef.current) {
      setPan({
        x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
      });
      return;
    }

    const raw = clientToNorm(e.clientX, e.clientY);
    if (!raw) return;

    if (handleDrag) {
      const target = project.annotations.find((a) => a.id === handleDrag.annId);
      if (target) {
        const snapped = getTargetPoint(raw);
        if (target.type === 'ruler' || target.type === 'sightline' || target.type === 'box') {
          if (handleDrag.handleKey === 'p1') {
            onUpdateAnnotation({ ...target, p1: snapped });
          } else if (handleDrag.handleKey === 'p2') {
            onUpdateAnnotation({ ...target, p2: snapped });
          }
        } else if (target.type === 'angle') {
          if (handleDrag.handleKey === 'p1') onUpdateAnnotation({ ...target, p1: snapped });
          if (handleDrag.handleKey === 'vertex') onUpdateAnnotation({ ...target, vertex: snapped });
          if (handleDrag.handleKey === 'p2') onUpdateAnnotation({ ...target, p2: snapped });
        } else if (target.type === 'pin') {
          onUpdateAnnotation({ ...target, point: snapped });
        } else if (target.type === 'straightness' && handleDrag.handleKey.startsWith('pt-')) {
          const idx = Number(handleDrag.handleKey.slice(3));
          const nextPts = target.points.map((p, i) => (i === idx ? snapped : p));
          onUpdateAnnotation({ ...target, points: nextPts });
        }
      }
      setCursorNorm(snappedOrRaw(raw));
      return;
    }

    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : undefined;
    setCursorNorm(getTargetPoint(raw, anchor));
  };

  const snappedOrRaw = (raw: Point2D) => ({
    x: clamp01(raw.x),
    y: clamp01(raw.y),
  });

  const handlePointerUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
    setHandleDrag(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onUploadFile(file);
    }
  };

  const startHandleDrag = (e: React.PointerEvent, annId: string, handleKey: string) => {
    e.stopPropagation();
    onSelectAnnotation(annId);
    setHandleDrag({ annId, handleKey });
  };

  // Base unit ruler for proportional multipliers
  const baseRuler = useMemo(
    () => project.annotations.find((a) => a.id === project.baseUnitId && a.type === 'ruler'),
    [project.annotations, project.baseUnitId]
  );
  const basePxLen =
    baseRuler && baseRuler.type === 'ruler' ? segmentLengthPx(baseRuler.p1, baseRuler.p2, dims) : null;

  // Image styling inside workspace
  const imgStyle = useMemo<React.CSSProperties>(() => {
    const imgAspect =
      (loadedImageEl?.naturalWidth || project.imageWidth || 1000) /
      (loadedImageEl?.naturalHeight || project.imageHeight || 1000);
    const canvasAspect = dims.width / dims.height;
    let drawW = dims.width;
    let drawH = dims.height;
    if (imgAspect > canvasAspect) {
      drawH = dims.width / imgAspect;
    } else {
      drawW = dims.height * imgAspect;
    }

    const filters: string[] = [];
    if (project.adjustments.grayscale) filters.push('grayscale(100%)');
    if (project.adjustments.contrast !== 100) filters.push(`contrast(${project.adjustments.contrast}%)`);
    if (project.adjustments.invert) filters.push('invert(100%)');

    return {
      width: `${drawW}px`,
      height: `${drawH}px`,
      left: `${dims.width / 2 - drawW / 2 + project.adjustments.offsetX * dims.width}px`,
      top: `${dims.height / 2 - drawH / 2 + project.adjustments.offsetY * dims.height}px`,
      opacity: project.adjustments.opacity,
      filter: filters.join(' ') || 'none',
      transform: `rotate(${project.adjustments.rotationDeg}deg) scale(${
        project.adjustments.scale * (project.adjustments.flipX ? -1 : 1)
      }, ${project.adjustments.scale * (project.adjustments.flipY ? -1 : 1)})`,
      transformOrigin: 'center center',
    };
  }, [loadedImageEl, project.imageWidth, project.imageHeight, project.adjustments, dims]);

  const cursorClass =
    isPanning || activeTool === 'pan' || spacePressed
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : activeTool === 'select'
        ? 'cursor-default'
        : 'cursor-crosshair';

  // Helper to render SVG badge at canvas coordinates with zoom-invariant scale
  const renderSvgLabel = (x: number, y: number, text: string, accent: string, key?: string) => {
    const padX = 7 * invScale;
    const fontSize = 11.5 * invScale;
    const h = 20 * invScale;
    const approxW = text.length * 6.8 * invScale + padX * 2;
    return (
      <g key={key} pointerEvents="none">
        <rect
          x={x - approxW / 2}
          y={y - h / 2}
          width={approxW}
          height={h}
          rx={4 * invScale}
          fill={darkTheme ? 'rgba(11, 17, 32, 0.9)' : 'rgba(255, 255, 255, 0.94)'}
          stroke={accent}
          strokeWidth={1.25 * invScale}
        />
        <text
          x={x}
          y={y + 0.5 * invScale}
          textAnchor="middle"
          dominantBaseline="central"
          fill={darkTheme ? '#F8FAFC' : '#0F172A'}
          fontSize={fontSize}
          fontFamily="JetBrains Mono, monospace"
          fontWeight={600}
        >
          {text}
        </text>
      </g>
    );
  };

  // Tool instruction banner text
  const activeHint = useMemo(() => {
    switch (activeTool) {
      case 'ruler':
        return draftPoints.length === 0
          ? 'Click start point to measure distance, angle & ratio'
          : 'Click end point (hold Shift to snap 15° angles)';
      case 'sightline':
        return draftPoints.length === 0
          ? 'Click first edge point to project an extended sightline'
          : 'Click second edge point — line extends across full canvas & finds crossings';
      case 'straightness':
        return draftPoints.length < 3
          ? `Click ${3 - draftPoints.length}+ points along an edge to test straightness (${draftPoints.length} placed)`
          : `${draftPoints.length} points placed — keep clicking or press Finish / Enter`;
      case 'box':
        return draftPoints.length === 0
          ? 'Click first corner to measure a sub-feature proportion box'
          : 'Click opposite corner to complete proportion box';
      case 'angle':
        if (draftPoints.length === 0) return 'Click first ray endpoint';
        if (draftPoints.length === 1) return 'Click corner vertex';
        return 'Click second ray endpoint to measure angle';
      case 'pin':
        return 'Click anywhere to drop a numbered coordinate landmark pin';
      case 'pan':
        return 'Drag to pan canvas · Scroll to zoom';
      default:
        return 'Click an item or drag any vertex node to fine-tune · Hold Space to pan';
    }
  }, [activeTool, draftPoints.length]);

  const cursorCoordSummary = useMemo(() => {
    if (!cursorNorm) return null;
    return formatCoordPair(cursorNorm, project.grid.coordMode, project.grid, dims);
  }, [cursorNorm, project.grid, dims]);

  return (
    <div
      ref={viewportRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => setCursorNorm(null)}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`relative flex-1 overflow-hidden select-none touch-none ${
        darkTheme ? 'bg-[#080C15]' : 'bg-slate-200/75'
      } ${cursorClass}`}
    >
      {/* Subtle blueprint drafting backdrop grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-30"
        style={{
          backgroundImage: darkTheme
            ? 'radial-gradient(rgba(148, 163, 184, 0.25) 1px, transparent 1px)'
            : 'radial-gradient(rgba(71, 85, 105, 0.22) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      />

      {/* Transformed Workspace Container */}
      <div
        className="absolute left-1/2 top-1/2 origin-center"
        style={{
          width: `${dims.width}px`,
          height: `${dims.height}px`,
          transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) scale(${effectiveScale})`,
        }}
      >
        {/* Canvas Frame Surface */}
        <div
          className={`relative w-full h-full overflow-hidden shadow-2xl ${
            darkTheme ? 'bg-[#101726] ring-1 ring-slate-700/80' : 'bg-white ring-1 ring-slate-300'
          }`}
        >
          {/* Reference Image */}
          {project.imageDataUrl && !project.adjustments.edgeDetect && (
            <img
              src={project.imageDataUrl}
              alt={project.imageName || 'Reference artwork'}
              referrerPolicy="no-referrer"
              draggable={false}
              className="pointer-events-none absolute max-w-none"
              style={imgStyle}
            />
          )}

          {/* Edge-Detected Reference Image */}
          {project.imageDataUrl && project.adjustments.edgeDetect && (
            <canvas
              ref={edgeCanvasRef}
              className="pointer-events-none absolute max-w-none"
              style={imgStyle}
            />
          )}

          {/* Interactive SVG Grid + Annotations Layer */}
          <svg
            width={dims.width}
            height={dims.height}
            viewBox={`0 0 ${dims.width} ${dims.height}`}
            className="absolute inset-0 overflow-visible"
          >
            {/* GRID OVERLAY */}
            {project.grid.visible && (
              <g pointerEvents="none">
                {/* Subgrid */}
                {project.grid.subdivisions > 1 &&
                  Array.from({ length: project.grid.cols * project.grid.subdivisions - 1 }).map(
                    (_, idx) => {
                      const i = idx + 1;
                      if (i % project.grid.subdivisions === 0) return null;
                      const x = (i / (project.grid.cols * project.grid.subdivisions)) * dims.width;
                      return (
                        <line
                          key={`sub-v-${i}`}
                          x1={x}
                          y1={0}
                          x2={x}
                          y2={dims.height}
                          stroke={project.grid.color}
                          strokeOpacity={project.grid.opacity * 0.35}
                          strokeWidth={Math.max(0.6, project.grid.lineWidth * 0.7) * invScale}
                        />
                      );
                    }
                  )}
                {project.grid.subdivisions > 1 &&
                  Array.from({ length: project.grid.rows * project.grid.subdivisions - 1 }).map(
                    (_, idx) => {
                      const j = idx + 1;
                      if (j % project.grid.subdivisions === 0) return null;
                      const y = (j / (project.grid.rows * project.grid.subdivisions)) * dims.height;
                      return (
                        <line
                          key={`sub-h-${j}`}
                          x1={0}
                          y1={y}
                          x2={dims.width}
                          y2={y}
                          stroke={project.grid.color}
                          strokeOpacity={project.grid.opacity * 0.35}
                          strokeWidth={Math.max(0.6, project.grid.lineWidth * 0.7) * invScale}
                        />
                      );
                    }
                  )}

                {/* Major Columns */}
                {Array.from({ length: project.grid.cols + 1 }).map((_, i) => {
                  const x = (i / project.grid.cols) * dims.width;
                  return (
                    <line
                      key={`col-${i}`}
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={dims.height}
                      stroke={project.grid.color}
                      strokeOpacity={project.grid.opacity}
                      strokeWidth={project.grid.lineWidth * invScale}
                    />
                  );
                })}

                {/* Major Rows */}
                {Array.from({ length: project.grid.rows + 1 }).map((_, j) => {
                  const y = (j / project.grid.rows) * dims.height;
                  return (
                    <line
                      key={`row-${j}`}
                      x1={0}
                      y1={y}
                      x2={dims.width}
                      y2={y}
                      stroke={project.grid.color}
                      strokeOpacity={project.grid.opacity}
                      strokeWidth={project.grid.lineWidth * invScale}
                    />
                  );
                })}

                {/* Rule of Thirds */}
                {project.grid.showThirds &&
                  [1 / 3, 2 / 3].map((t, idx) => (
                    <g key={`thirds-${idx}`}>
                      <line
                        x1={t * dims.width}
                        y1={0}
                        x2={t * dims.width}
                        y2={dims.height}
                        stroke={project.grid.color}
                        strokeOpacity={Math.min(1, project.grid.opacity * 1.3)}
                        strokeWidth={1.4 * invScale}
                        strokeDasharray={`${6 * invScale} ${5 * invScale}`}
                      />
                      <line
                        x1={0}
                        y1={t * dims.height}
                        x2={dims.width}
                        y2={t * dims.height}
                        stroke={project.grid.color}
                        strokeOpacity={Math.min(1, project.grid.opacity * 1.3)}
                        strokeWidth={1.4 * invScale}
                        strokeDasharray={`${6 * invScale} ${5 * invScale}`}
                      />
                    </g>
                  ))}

                {/* 45-degree Diagonals */}
                {project.grid.showDiagonals && (
                  <g>
                    <line
                      x1={0}
                      y1={0}
                      x2={dims.width}
                      y2={dims.height}
                      stroke={project.grid.color}
                      strokeOpacity={Math.min(1, project.grid.opacity * 1.15)}
                      strokeWidth={1.25 * invScale}
                      strokeDasharray={`${8 * invScale} ${6 * invScale}`}
                    />
                    <line
                      x1={dims.width}
                      y1={0}
                      x2={0}
                      y2={dims.height}
                      stroke={project.grid.color}
                      strokeOpacity={Math.min(1, project.grid.opacity * 1.15)}
                      strokeWidth={1.25 * invScale}
                      strokeDasharray={`${8 * invScale} ${6 * invScale}`}
                    />
                  </g>
                )}

                {/* Center Crosshair */}
                {project.grid.showCenterCrosshair && (
                  <g>
                    <line
                      x1={dims.width / 2}
                      y1={0}
                      x2={dims.width / 2}
                      y2={dims.height}
                      stroke={project.grid.color}
                      strokeOpacity={Math.min(1, project.grid.opacity * 1.65)}
                      strokeWidth={1.8 * invScale}
                    />
                    <line
                      x1={0}
                      y1={dims.height / 2}
                      x2={dims.width}
                      y2={dims.height / 2}
                      stroke={project.grid.color}
                      strokeOpacity={Math.min(1, project.grid.opacity * 1.65)}
                      strokeWidth={1.8 * invScale}
                    />
                    <circle
                      cx={dims.width / 2}
                      cy={dims.height / 2}
                      r={5 * invScale}
                      fill="none"
                      stroke={project.grid.color}
                      strokeOpacity={Math.min(1, project.grid.opacity * 1.65)}
                      strokeWidth={1.5 * invScale}
                    />
                  </g>
                )}

                {/* Coordinate Axis Labels */}
                {project.grid.showLabels && (
                  <g>
                    {Array.from({ length: project.grid.cols + 1 }).map((_, i) => {
                      const step = Math.max(1, Math.ceil(project.grid.cols / 16));
                      if (i % step !== 0) return null;
                      const nx = i / project.grid.cols;
                      const x = nx * dims.width;
                      const lbl = formatCoordPair(
                        { x: nx, y: 0 },
                        project.grid.coordMode,
                        project.grid,
                        dims
                      ).xLabel;
                      return (
                        <text
                          key={`xlbl-${i}`}
                          x={Math.min(dims.width - 14 * invScale, Math.max(14 * invScale, x))}
                          y={13 * invScale}
                          textAnchor="middle"
                          fill={project.grid.color}
                          fillOpacity={0.92}
                          fontSize={10 * invScale}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={600}
                        >
                          {lbl}
                        </text>
                      );
                    })}
                    {Array.from({ length: project.grid.rows + 1 }).map((_, j) => {
                      const step = Math.max(1, Math.ceil(project.grid.rows / 16));
                      if (j % step !== 0 || j === 0) return null;
                      const ny = j / project.grid.rows;
                      const y = ny * dims.height;
                      const lbl = formatCoordPair(
                        { x: 0, y: ny },
                        project.grid.coordMode,
                        project.grid,
                        dims
                      ).yLabel;
                      return (
                        <text
                          key={`ylbl-${j}`}
                          x={6 * invScale}
                          y={Math.min(dims.height - 6 * invScale, y - 4 * invScale)}
                          fill={project.grid.color}
                          fillOpacity={0.92}
                          fontSize={10 * invScale}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={600}
                        >
                          {lbl}
                        </text>
                      );
                    })}
                  </g>
                )}
              </g>
            )}

            {/* PLACED ANNOTATIONS */}
            {project.annotations.map((ann) => {
              if (!ann.visible) return null;
              const isSelected = ann.id === selectedId;
              const nodeR = (isSelected ? 6.5 : 5) * invScale;

              if (ann.type === 'ruler') {
                const a = normToPx(ann.p1, dims);
                const b = normToPx(ann.p2, dims);
                const lenStr = formatLengthInCoordMode(
                  ann.p2.x - ann.p1.x,
                  ann.p2.y - ann.p1.y,
                  project.grid.coordMode,
                  project.grid,
                  dims
                );
                const orient = analyzeLineOrientation(ann.p1, ann.p2, dims);
                const segPx = segmentLengthPx(ann.p1, ann.p2, dims);
                const ratio = basePxLen && basePxLen > 1 ? segPx / basePxLen : null;
                const frac = ratio ? approxFraction(ratio) : '';
                const labelText = ratio
                  ? `${lenStr} · ${ratio.toFixed(2)}×${frac ? ` (${frac})` : ''} · ${orient.angleDeg.toFixed(1)}°`
                  : `${lenStr} · ${orient.angleDeg.toFixed(1)}°`;

                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="transparent"
                      strokeWidth={14 * invScale}
                      className="cursor-pointer"
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={ann.color}
                      strokeWidth={(isSelected ? 3 : 2) * invScale}
                    />
                    <circle
                      cx={a.x}
                      cy={a.y}
                      r={nodeR}
                      fill={darkTheme ? '#0B1120' : '#FFFFFF'}
                      stroke={ann.color}
                      strokeWidth={2 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p1')}
                    />
                    <circle
                      cx={b.x}
                      cy={b.y}
                      r={nodeR}
                      fill={darkTheme ? '#0B1120' : '#FFFFFF'}
                      stroke={ann.color}
                      strokeWidth={2 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p2')}
                    />
                    {renderSvgLabel(
                      (a.x + b.x) / 2,
                      (a.y + b.y) / 2 - 16 * invScale,
                      labelText,
                      ann.color
                    )}
                  </g>
                );
              }

              if (ann.type === 'sightline') {
                const clipped = clipLineToCanvas(ann.p1, ann.p2, dims, ann.extendBoth);
                const a = normToPx(ann.p1, dims);
                const b = normToPx(ann.p2, dims);
                const orient = analyzeLineOrientation(ann.p1, ann.p2, dims);
                const statusTxt = orient.isTrueAxisAligned
                  ? `${orient.angleDeg.toFixed(1)}° (${orient.nearestAxisLabel})`
                  : `${orient.angleDeg.toFixed(1)}° (Δ${orient.axisDeltaDeg.toFixed(1)}°)`;

                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    {clipped && (
                      <line
                        x1={clipped.start.x}
                        y1={clipped.start.y}
                        x2={clipped.end.x}
                        y2={clipped.end.y}
                        stroke={ann.color}
                        strokeOpacity={0.85}
                        strokeWidth={(isSelected ? 2.2 : 1.6) * invScale}
                        strokeDasharray={`${7 * invScale} ${5 * invScale}`}
                      />
                    )}
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke="transparent"
                      strokeWidth={14 * invScale}
                      className="cursor-pointer"
                    />
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={ann.color}
                      strokeWidth={(isSelected ? 3.2 : 2.4) * invScale}
                    />
                    <circle
                      cx={a.x}
                      cy={a.y}
                      r={nodeR}
                      fill={ann.color}
                      stroke={darkTheme ? '#0B1120' : '#FFFFFF'}
                      strokeWidth={1.8 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p1')}
                    />
                    <circle
                      cx={b.x}
                      cy={b.y}
                      r={nodeR}
                      fill={ann.color}
                      stroke={darkTheme ? '#0B1120' : '#FFFFFF'}
                      strokeWidth={1.8 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p2')}
                    />
                    {renderSvgLabel(
                      (a.x + b.x) / 2,
                      (a.y + b.y) / 2 - 16 * invScale,
                      statusTxt,
                      ann.color
                    )}
                  </g>
                );
              }

              if (ann.type === 'straightness') {
                const fit = fitBestStraightLine(ann.points, dims);
                if (!fit) return null;
                const clipped = clipLineToCanvas(fit.p1Norm, fit.p2Norm, dims, true);
                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    {clipped && (
                      <line
                        x1={clipped.start.x}
                        y1={clipped.start.y}
                        x2={clipped.end.x}
                        y2={clipped.end.y}
                        stroke={ann.color}
                        strokeWidth={(isSelected ? 2.4 : 1.8) * invScale}
                        strokeDasharray={`${6 * invScale} ${4 * invScale}`}
                      />
                    )}
                    {fit.projections.map((pr, idx) => (
                      <g key={`pr-${idx}`}>
                        <line
                          x1={pr.originalPx.x}
                          y1={pr.originalPx.y}
                          x2={pr.projectedPx.x}
                          y2={pr.projectedPx.y}
                          stroke="#F43F5E"
                          strokeWidth={1.6 * invScale}
                        />
                        <circle
                          cx={pr.originalPx.x}
                          cy={pr.originalPx.y}
                          r={nodeR}
                          fill={ann.color}
                          stroke={darkTheme ? '#0B1120' : '#FFFFFF'}
                          strokeWidth={1.8 * invScale}
                          className="cursor-move"
                          onPointerDown={(e) => startHandleDrag(e, ann.id, `pt-${idx}`)}
                        />
                      </g>
                    ))}
                    {renderSvgLabel(
                      fit.mean.x,
                      fit.mean.y - 18 * invScale,
                      `${fit.verdict} (${fit.maxDeviationPct.toFixed(2)}% dev)`,
                      ann.color
                    )}
                  </g>
                );
              }

              if (ann.type === 'box') {
                const a = normToPx(ann.p1, dims);
                const b = normToPx(ann.p2, dims);
                const x = Math.min(a.x, b.x);
                const y = Math.min(a.y, b.y);
                const w = Math.abs(b.x - a.x);
                const h = Math.abs(b.y - a.y);
                const cx = x + w / 2;
                const cy = y + h / 2;
                const aspect = h > 0 ? w / h : 0;
                const wPct = Math.abs(ann.p2.x - ann.p1.x) * 100;
                const hPct = Math.abs(ann.p2.y - ann.p1.y) * 100;

                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={w}
                      height={h}
                      fill={ann.color}
                      fillOpacity={isSelected ? 0.14 : 0.08}
                      stroke={ann.color}
                      strokeWidth={(isSelected ? 2.5 : 1.75) * invScale}
                      className="cursor-pointer"
                    />
                    {/* Sub-feature center crosshair */}
                    <line
                      x1={cx - 8 * invScale}
                      y1={cy}
                      x2={cx + 8 * invScale}
                      y2={cy}
                      stroke={ann.color}
                      strokeWidth={1.5 * invScale}
                    />
                    <line
                      x1={cx}
                      y1={cy - 8 * invScale}
                      x2={cx}
                      y2={cy + 8 * invScale}
                      stroke={ann.color}
                      strokeWidth={1.5 * invScale}
                    />
                    <circle
                      cx={a.x}
                      cy={a.y}
                      r={nodeR}
                      fill={darkTheme ? '#0B1120' : '#FFFFFF'}
                      stroke={ann.color}
                      strokeWidth={2 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p1')}
                    />
                    <circle
                      cx={b.x}
                      cy={b.y}
                      r={nodeR}
                      fill={darkTheme ? '#0B1120' : '#FFFFFF'}
                      stroke={ann.color}
                      strokeWidth={2 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'p2')}
                    />
                    {renderSvgLabel(
                      cx,
                      y - 14 * invScale,
                      `W:H ${aspect.toFixed(2)}:1 · ${wPct.toFixed(1)}% × ${hPct.toFixed(1)}%`,
                      ann.color
                    )}
                  </g>
                );
              }

              if (ann.type === 'angle') {
                const a = normToPx(ann.p1, dims);
                const v = normToPx(ann.vertex, dims);
                const b = normToPx(ann.p2, dims);
                const info = computeThreePointAngle(ann.p1, ann.vertex, ann.p2, dims);
                const r = 28 * invScale;
                const sx = v.x + Math.cos(info.startRad) * r;
                const sy = v.y + Math.sin(info.startRad) * r;
                const ex = v.x + Math.cos(info.endRad) * r;
                const ey = v.y + Math.sin(info.endRad) * r;
                const sweep = info.anticlockwise ? 0 : 1;

                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    <polyline
                      points={`${a.x},${a.y} ${v.x},${v.y} ${b.x},${b.y}`}
                      fill="none"
                      stroke={ann.color}
                      strokeWidth={(isSelected ? 2.8 : 2) * invScale}
                    />
                    <path
                      d={`M ${sx} ${sy} A ${r} ${r} 0 0 ${sweep} ${ex} ${ey}`}
                      fill="none"
                      stroke={ann.color}
                      strokeWidth={1.6 * invScale}
                    />
                    {[
                      { pt: a, key: 'p1' },
                      { pt: v, key: 'vertex' },
                      { pt: b, key: 'p2' },
                    ].map((h) => (
                      <circle
                        key={h.key}
                        cx={h.pt.x}
                        cy={h.pt.y}
                        r={nodeR}
                        fill={darkTheme ? '#0B1120' : '#FFFFFF'}
                        stroke={ann.color}
                        strokeWidth={2 * invScale}
                        className="cursor-move"
                        onPointerDown={(e) => startHandleDrag(e, ann.id, h.key)}
                      />
                    ))}
                    {renderSvgLabel(
                      v.x,
                      v.y - 22 * invScale,
                      `${info.angleDeg.toFixed(1)}°`,
                      ann.color
                    )}
                  </g>
                );
              }

              if (ann.type === 'pin') {
                const pt = normToPx(ann.point, dims);
                const coord = formatCoordPair(ann.point, project.grid.coordMode, project.grid, dims);
                return (
                  <g
                    key={ann.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'select') {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }
                    }}
                  >
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={(isSelected ? 8 : 6.5) * invScale}
                      fill={ann.color}
                      stroke={darkTheme ? '#0B1120' : '#FFFFFF'}
                      strokeWidth={2 * invScale}
                      className="cursor-move"
                      onPointerDown={(e) => startHandleDrag(e, ann.id, 'point')}
                    />
                    {renderSvgLabel(
                      pt.x,
                      pt.y - 18 * invScale,
                      `${ann.name} (${coord.summary})`,
                      ann.color
                    )}
                  </g>
                );
              }

              return null;
            })}

            {/* AUTOMATIC SIGHTLINE INTERSECTIONS */}
            {intersections.map((ix) => {
              const pt = normToPx(ix.point, dims);
              const coord = formatCoordPair(ix.point, project.grid.coordMode, project.grid, dims);
              return (
                <g key={ix.id} pointerEvents="none">
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={6 * invScale}
                    fill="#0B1120"
                    stroke="#FACC15"
                    strokeWidth={2 * invScale}
                  />
                  <line
                    x1={pt.x - 9 * invScale}
                    y1={pt.y}
                    x2={pt.x + 9 * invScale}
                    y2={pt.y}
                    stroke="#FACC15"
                    strokeWidth={1.5 * invScale}
                  />
                  <line
                    x1={pt.x}
                    y1={pt.y - 9 * invScale}
                    x2={pt.x}
                    y2={pt.y + 9 * invScale}
                    stroke="#FACC15"
                    strokeWidth={1.5 * invScale}
                  />
                  {renderSvgLabel(
                    pt.x,
                    pt.y + 18 * invScale,
                    `× ${coord.summary}`,
                    '#FACC15'
                  )}
                </g>
              );
            })}

            {/* LIVE DRAFT PREVIEW */}
            {draftPoints.length > 0 && cursorNorm && (
              <g pointerEvents="none">
                {(activeTool === 'ruler' || activeTool === 'sightline') && (() => {
                  const a = normToPx(draftPoints[0], dims);
                  const b = normToPx(cursorNorm, dims);
                  const orient = analyzeLineOrientation(draftPoints[0], cursorNorm, dims);
                  const clipped =
                    activeTool === 'sightline'
                      ? clipLineToCanvas(draftPoints[0], cursorNorm, dims, true)
                      : null;
                  const lenStr = formatLengthInCoordMode(
                    cursorNorm.x - draftPoints[0].x,
                    cursorNorm.y - draftPoints[0].y,
                    project.grid.coordMode,
                    project.grid,
                    dims
                  );
                  const accent = activeTool === 'sightline' ? '#F59E0B' : '#22D3EE';
                  return (
                    <>
                      {clipped && (
                        <line
                          x1={clipped.start.x}
                          y1={clipped.start.y}
                          x2={clipped.end.x}
                          y2={clipped.end.y}
                          stroke={accent}
                          strokeOpacity={0.75}
                          strokeWidth={1.5 * invScale}
                          strokeDasharray={`${7 * invScale} ${5 * invScale}`}
                        />
                      )}
                      <line
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={accent}
                        strokeWidth={2 * invScale}
                      />
                      <circle cx={a.x} cy={a.y} r={5 * invScale} fill={accent} />
                      <circle cx={b.x} cy={b.y} r={5 * invScale} fill={accent} />
                      {renderSvgLabel(
                        (a.x + b.x) / 2,
                        (a.y + b.y) / 2 - 16 * invScale,
                        `${lenStr} · ${orient.angleDeg.toFixed(1)}°`,
                        accent
                      )}
                    </>
                  );
                })()}

                {activeTool === 'box' && (() => {
                  const a = normToPx(draftPoints[0], dims);
                  const b = normToPx(cursorNorm, dims);
                  const x = Math.min(a.x, b.x);
                  const y = Math.min(a.y, b.y);
                  const w = Math.abs(b.x - a.x);
                  const h = Math.abs(b.y - a.y);
                  const aspect = h > 0 ? w / h : 0;
                  return (
                    <>
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill="#38BDF8"
                        fillOpacity={0.12}
                        stroke="#38BDF8"
                        strokeWidth={1.75 * invScale}
                        strokeDasharray={`${5 * invScale} ${4 * invScale}`}
                      />
                      {renderSvgLabel(x + w / 2, y - 14 * invScale, `W:H ${aspect.toFixed(2)}:1`, '#38BDF8')}
                    </>
                  );
                })()}

                {activeTool === 'angle' && (() => {
                  const ptsPx = [...draftPoints, cursorNorm].map((p) => normToPx(p, dims));
                  const poly = ptsPx.map((p) => `${p.x},${p.y}`).join(' ');
                  return (
                    <>
                      <polyline
                        points={poly}
                        fill="none"
                        stroke="#FB7185"
                        strokeWidth={2 * invScale}
                        strokeDasharray={`${5 * invScale} ${4 * invScale}`}
                      />
                      {ptsPx.map((p, i) => (
                        <circle key={i} cx={p.x} cy={p.y} r={5 * invScale} fill="#FB7185" />
                      ))}
                    </>
                  );
                })()}

                {activeTool === 'straightness' && (() => {
                  const pts = [...draftPoints, cursorNorm];
                  const fit = pts.length >= 2 ? fitBestStraightLine(pts, dims) : null;
                  const clipped = fit ? clipLineToCanvas(fit.p1Norm, fit.p2Norm, dims, true) : null;
                  return (
                    <>
                      {clipped && (
                        <line
                          x1={clipped.start.x}
                          y1={clipped.start.y}
                          x2={clipped.end.x}
                          y2={clipped.end.y}
                          stroke="#34D399"
                          strokeWidth={1.6 * invScale}
                          strokeDasharray={`${6 * invScale} ${4 * invScale}`}
                        />
                      )}
                      {pts.map((p, i) => {
                        const px = normToPx(p, dims);
                        return <circle key={i} cx={px.x} cy={px.y} r={5 * invScale} fill="#34D399" />;
                      })}
                    </>
                  );
                })()}
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* Top Instruction Pill-free Bar inside Viewport */}
      <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 max-w-[92%]">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 shadow-sm">
          <span className="truncate">{activeHint}</span>
          {activeTool === 'straightness' && draftPoints.length >= 3 && (
            <button
              type="button"
              onClick={() => finishStraightnessCheck(draftPoints)}
              className="flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Check className="w-3 h-3" />
              Finish
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Live Coordinate HUD & Precision Loupe */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden sm:flex flex-col items-start gap-2">
        {showLoupe && cursorNorm && (
          <div className="overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-950 shadow-lg">
            <canvas ref={loupeCanvasRef} className="block w-[116px] h-[116px]" />
          </div>
        )}
        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-2.5 py-1.5 text-xs font-mono-tabular text-slate-700 dark:text-slate-200 shadow-sm">
          <span>
            {cursorCoordSummary ? cursorCoordSummary.summary : 'Hover canvas'}
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <button
            type="button"
            onClick={() => setShowLoupe((v) => !v)}
            title="Toggle 3x Precision Loupe"
            className={`flex items-center gap-1 text-[11px] font-sans font-medium cursor-pointer transition-colors ${
              showLoupe ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Search className="w-3 h-3" />
            Loupe
          </button>
        </div>
      </div>

      {/* Bottom-Right Zoom Controls */}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md p-1 shadow-sm">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.4, Number((z / 1.25).toFixed(2))))}
          aria-label="Zoom out"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <span className="px-1.5 text-xs font-mono-tabular text-slate-700 dark:text-slate-200 min-w-[46px] text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(8, Number((z * 1.25).toFixed(2))))}
          aria-label="Zoom in"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={resetView}
          aria-label="Reset view"
          title="Fit to screen"
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
        {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
          <button
            type="button"
            onClick={resetView}
            aria-label="Center canvas"
            className="flex h-8 w-8 items-center justify-center rounded-md text-sky-600 dark:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Drag & Drop File Overlay */}
      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-sky-950/60 backdrop-blur-sm border-2 border-dashed border-sky-400 m-3 rounded-xl">
          <div className="text-center">
            <p className="text-base font-semibold text-white">Drop image to load onto grid</p>
            <p className="mt-1 text-xs text-sky-200">PNG, JPG, WebP, or SVG supported</p>
          </div>
        </div>
      )}
    </div>
  );
};
