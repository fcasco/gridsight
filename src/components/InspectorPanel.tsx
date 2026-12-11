import {
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  Grid3X3,
  Image as ImageIcon,
  Link,
  Link2,
  Link2Off,
  RotateCcw,
  RotateCw,
  Ruler,
  Trash2,
  Upload,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type {
  Annotation,
  CanvasAspectMode,
  CoordMode,
  GridSettings,
  ImageAdjustments,
  IntersectionPoint,
  ShapeKind,
  StudioProject,
} from '../types/studio';
import {
  analyzeLineOrientation,
  approxFraction,
  computeThreePointAngle,
  fitBestStraightLine,
  formatCoordPair,
  formatLengthInCoordMode,
  getCanvasDimensions,
  segmentLengthPx,
} from '../utils/geometry';
import { SAMPLE_LOGOS, type SampleLogo } from '../utils/samples';

export type InspectorTab = 'grid' | 'image' | 'measure';

interface InspectorPanelProps {
  project: StudioProject;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  selectedId: string | null;
  intersections: IntersectionPoint[];
  onUpdateGrid: (patch: Partial<GridSettings>) => void;
  onUpdateAdjustments: (patch: Partial<ImageAdjustments>) => void;
  onResetAdjustments: () => void;
  onChangeAspectMode: (mode: CanvasAspectMode) => void;
  onSelectSample: (sample: SampleLogo, loadStarterGuides: boolean) => void;
  onTriggerUpload: () => void;
  onLoadUrl: (url: string) => Promise<void>;
  onSelectAnnotation: (id: string | null) => void;
  onUpdateAnnotation: (ann: Annotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onClearAnnotations: () => void;
  onSetBaseUnit: (id: string | null) => void;
}

const GRID_COLOR_PRESETS = [
  { label: 'Cyan', value: '#22D3EE' },
  { label: 'White', value: '#F8FAFC' },
  { label: 'Amber', value: '#F59E0B' },
  { label: 'Rose', value: '#FB7185' },
  { label: 'Emerald', value: '#34D399' },
  { label: 'Slate', value: '#334155' },
];

const GRID_PRESETS = [4, 8, 10, 16, 24, 32];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  activeTab,
  onChangeTab,
  selectedId,
  intersections,
  onUpdateGrid,
  onUpdateAdjustments,
  onResetAdjustments,
  onChangeAspectMode,
  onSelectSample,
  onTriggerUpload,
  onLoadUrl,
  onSelectAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onClearAnnotations,
  onSetBaseUnit,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [urlLoading, setUrlLoading] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || urlLoading) return;
    setUrlError(null);
    setUrlLoading(true);
    try {
      await onLoadUrl(urlInput);
      setUrlInput('');
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Failed to load image from URL.');
    } finally {
      setUrlLoading(false);
    }
  };

  const dims = useMemo(
    () => getCanvasDimensions(project.imageWidth, project.imageHeight, project.aspectMode),
    [project.imageWidth, project.imageHeight, project.aspectMode]
  );

  const baseRuler = useMemo(
    () => project.annotations.find((a) => a.id === project.baseUnitId && a.type === 'ruler'),
    [project.annotations, project.baseUnitId]
  );
  const basePxLen =
    baseRuler && baseRuler.type === 'ruler'
      ? segmentLengthPx(baseRuler.p1, baseRuler.p2, dims)
      : null;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#0F1623] text-slate-900 dark:text-slate-100">
      {/* Segmented Tab Bar */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800">
          {[
            { id: 'grid' as const, label: 'Grid', icon: Grid3X3 },
            { id: 'image' as const, label: 'Image', icon: ImageIcon },
            {
              id: 'measure' as const,
              label: `Measure (${project.annotations.length})`,
              icon: Ruler,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'grid' && (
          <>
            {/* Coordinate Mode */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Coordinate System
                </h2>
                <button
                  type="button"
                  onClick={() => onUpdateGrid({ visible: !project.grid.visible })}
                  className={`flex items-center gap-1.5 text-xs font-medium cursor-pointer ${
                    project.grid.visible
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-slate-400'
                  }`}
                >
                  {project.grid.visible ? (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Visible
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Hidden
                    </>
                  )}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'centered500' as CoordMode, label: 'Centered ±500', sub: 'Forza / Vinyl' },
                  { id: 'percent' as CoordMode, label: 'Percent 0–100%', sub: 'Proportional' },
                  { id: 'cells' as CoordMode, label: 'Grid Cells', sub: 'Col / Row' },
                  { id: 'pixels' as CoordMode, label: 'Pixels', sub: `${dims.width}×${dims.height}` },
                ].map((m) => {
                  const active = project.grid.coordMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateGrid({ coordMode: m.id })}
                      className={`text-left px-2.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-500 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="font-medium whitespace-nowrap">{m.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {m.sub}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Grid Divisions */}
            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Grid Divisions
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateGrid({
                      linkColsRows: !project.grid.linkColsRows,
                      rows: !project.grid.linkColsRows ? project.grid.cols : project.grid.rows,
                    })
                  }
                  className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                >
                  {project.grid.linkColsRows ? (
                    <>
                      <Link2 className="w-3.5 h-3.5 text-sky-500" /> Linked
                    </>
                  ) : (
                    <>
                      <Link2Off className="w-3.5 h-3.5" /> Independent
                    </>
                  )}
                </button>
              </div>

              <div className="grid grid-cols-6 gap-1">
                {GRID_PRESETS.map((n) => {
                  const active = project.grid.cols === n && project.grid.rows === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => onUpdateGrid({ cols: n, rows: n })}
                      className={`py-1.5 rounded-md text-xs font-mono-tabular border transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-400">Columns</span>
                    <span className="font-mono-tabular font-medium">{project.grid.cols}</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={48}
                    value={project.grid.cols}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateGrid(
                        project.grid.linkColsRows ? { cols: val, rows: val } : { cols: val }
                      );
                    }}
                    className="w-full accent-sky-500 cursor-pointer"
                  />
                </div>

                {!project.grid.linkColsRows && (
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-600 dark:text-slate-400">Rows</span>
                      <span className="font-mono-tabular font-medium">{project.grid.rows}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={48}
                      value={project.grid.rows}
                      onChange={(e) => onUpdateGrid({ rows: Number(e.target.value) })}
                      className="w-full accent-sky-500 cursor-pointer"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-600 dark:text-slate-400">Sub-divisions</span>
                  <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    {([1, 2, 4] as const).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => onUpdateGrid({ subdivisions: sub })}
                        className={`px-2.5 py-1 rounded text-xs font-mono-tabular cursor-pointer ${
                          project.grid.subdivisions === sub
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        {sub === 1 ? 'Off' : `${sub}×`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Canvas Aspect Frame */}
            <section className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Canvas Frame Aspect
              </h2>
              <div className="grid grid-cols-4 gap-1.5">
                {(['image', '1:1', '16:9', '4:3'] as CanvasAspectMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeAspectMode(mode)}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                      project.aspectMode === mode
                        ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {mode === 'image' ? 'Auto' : mode}
                  </button>
                ))}
              </div>
            </section>

            {/* Guides & Snapping */}
            <section className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                Alignment Guides & Snap
              </h2>
              {[
                { key: 'showCenterCrosshair' as const, label: 'Center Crosshairs (0, 0)' },
                { key: 'showDiagonals' as const, label: '45° Corner Diagonals' },
                { key: 'showThirds' as const, label: 'Rule of Thirds' },
                { key: 'showLabels' as const, label: 'Axis Ruler Coordinates' },
                { key: 'snapToGrid' as const, label: 'Snap Points to Grid' },
                { key: 'snapToSubgrid' as const, label: 'Snap Points to Sub-grid' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between py-1 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={project.grid[item.key]}
                    onChange={(e) => onUpdateGrid({ [item.key]: e.target.checked })}
                    className="h-4 w-4 rounded accent-sky-500 cursor-pointer"
                  />
                </label>
              ))}
            </section>

            {/* Grid Color & Opacity */}
            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Grid Appearance
              </h2>
              <div className="flex items-center gap-2">
                {GRID_COLOR_PRESETS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    aria-label={`Grid color ${c.label}`}
                    onClick={() => onUpdateGrid({ color: c.value })}
                    className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                      project.grid.color === c.value
                        ? 'border-sky-400 scale-110'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                ))}
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Opacity</span>
                  <span className="font-mono-tabular">
                    {Math.round(project.grid.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={project.grid.opacity}
                  onChange={(e) => onUpdateGrid({ opacity: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Line Thickness</span>
                  <span className="font-mono-tabular">{project.grid.lineWidth.toFixed(1)}px</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.25}
                  value={project.grid.lineWidth}
                  onChange={(e) => onUpdateGrid({ lineWidth: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
            </section>
          </>
        )}

        {activeTab === 'image' && (
          <>
            {/* Upload & Sample Logos */}
            <section className="space-y-3">
              <button
                type="button"
                onClick={onTriggerUpload}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-500 transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Reference Picture
              </button>

              {/* Load directly from URL */}
              <form onSubmit={handleUrlSubmit} className="space-y-1.5 pt-1">
                <label
                  htmlFor="inspector-image-url"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Or load from an image URL
                </label>
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Link className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                    <input
                      id="inspector-image-url"
                      type="text"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        if (urlError) setUrlError(null);
                      }}
                      placeholder="https://example.com/logo.png"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={urlLoading || !urlInput.trim()}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {urlLoading ? 'Loading...' : 'Load'}
                  </button>
                </div>
                {urlError && (
                  <p className="text-[11px] text-rose-500 leading-snug">{urlError}</p>
                )}
              </form>

              <div className="pt-2">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  Built-in Practice Logos
                </h2>
                <div className="space-y-1.5">
                  {SAMPLE_LOGOS.map((sample) => (
                    <div
                      key={sample.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={sample.dataUrl}
                          alt={sample.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded border border-slate-700 object-cover shrink-0 bg-slate-900"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{sample.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {sample.width}×{sample.height}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onSelectSample(sample, sample.starterAnnotations.length > 0)
                        }
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Load
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Alignment & Transform */}
            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Align & Straighten Image
                </h2>
                <button
                  type="button"
                  onClick={onResetAdjustments}
                  className="flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Image Opacity</span>
                  <span className="font-mono-tabular">
                    {Math.round(project.adjustments.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={project.adjustments.opacity}
                  onChange={(e) => onUpdateAdjustments({ opacity: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Scale</span>
                  <span className="font-mono-tabular">
                    {Math.round(project.adjustments.scale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.02}
                  value={project.adjustments.scale}
                  onChange={(e) => onUpdateAdjustments({ scale: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Straighten Rotation</span>
                  <span className="font-mono-tabular">
                    {project.adjustments.rotationDeg.toFixed(1)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={project.adjustments.rotationDeg}
                  onChange={(e) => onUpdateAdjustments({ rotationDeg: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-[11px] mb-1 text-slate-500">
                    <span>Offset X</span>
                    <span className="font-mono-tabular">
                      {(project.adjustments.offsetX * 100).toFixed(0)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.35}
                    max={0.35}
                    step={0.01}
                    value={project.adjustments.offsetX}
                    onChange={(e) => onUpdateAdjustments({ offsetX: Number(e.target.value) })}
                    className="w-full accent-sky-500 cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1 text-slate-500">
                    <span>Offset Y</span>
                    <span className="font-mono-tabular">
                      {(project.adjustments.offsetY * 100).toFixed(0)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.35}
                    max={0.35}
                    step={0.01}
                    value={project.adjustments.offsetY}
                    onChange={(e) => onUpdateAdjustments({ offsetY: Number(e.target.value) })}
                    className="w-full accent-sky-500 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAdjustments({ flipX: !project.adjustments.flipX })
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-md border text-xs cursor-pointer ${
                    project.adjustments.flipX
                      ? 'border-sky-500 bg-sky-500/10 text-sky-500'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FlipHorizontal className="w-3.5 h-3.5" /> Flip X
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAdjustments({ flipY: !project.adjustments.flipY })
                  }
                  className={`flex items-center justify-center gap-1 py-1.5 rounded-md border text-xs cursor-pointer ${
                    project.adjustments.flipY
                      ? 'border-sky-500 bg-sky-500/10 text-sky-500'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FlipVertical className="w-3.5 h-3.5" /> Flip Y
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateAdjustments({
                      rotationDeg: ((project.adjustments.rotationDeg + 90 + 180) % 360) - 180,
                    })
                  }
                  className="flex items-center justify-center gap-1 py-1.5 rounded-md border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" /> +90°
                </button>
              </div>
            </section>

            {/* Trace Filters */}
            <section className="space-y-3 pt-4 border-t border-slate-200 dark:border-slate-800">
              <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Contour & Trace Filters
              </h2>
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Contrast</span>
                  <span className="font-mono-tabular">{project.adjustments.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={250}
                  step={5}
                  value={project.adjustments.contrast}
                  onChange={(e) => onUpdateAdjustments({ contrast: Number(e.target.value) })}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { key: 'edgeDetect' as const, label: 'Edge Trace' },
                  { key: 'grayscale' as const, label: 'Grayscale' },
                  { key: 'invert' as const, label: 'Invert' },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() =>
                      onUpdateAdjustments({ [f.key]: !project.adjustments[f.key] })
                    }
                    className={`py-1.5 px-2 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                      project.adjustments[f.key]
                        ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {activeTab === 'measure' && (
          <>
            {/* Header Actions */}
            <div className="flex items-center justify-between">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {baseRuler
                  ? `Base 1.00× = ${baseRuler.name}`
                  : 'Set any ruler as 1.00× Base Unit'}
              </div>
              {project.annotations.length > 0 && (
                confirmClear ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onClearAnnotations();
                        setConfirmClear(false);
                      }}
                      className="text-xs font-medium text-rose-500 hover:underline cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="text-xs text-slate-400 hover:underline cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="text-xs text-slate-500 hover:text-rose-500 cursor-pointer"
                  >
                    Clear All
                  </button>
                )
              )}
            </div>

            {project.annotations.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center space-y-2">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  No measurements placed yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Select <strong>Measure</strong>, <strong>Sightline</strong>,{' '}
                  <strong>Straight</strong>, <strong>Box Ratio</strong>, or{' '}
                  <strong>Shapes</strong> from the toolbar and click directly on your logo.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {project.annotations.map((ann) => {
                  const isSelected = ann.id === selectedId;
                  const isBase = ann.id === project.baseUnitId;

                  return (
                    <div
                      key={ann.id}
                      onClick={() => onSelectAnnotation(ann.id)}
                      className={`rounded-lg border p-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-sky-500 bg-sky-500/5'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      {/* Row Top */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: ann.color }}
                          />
                          <input
                            type="text"
                            value={ann.name}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) =>
                              onUpdateAnnotation({ ...ann, name: e.target.value })
                            }
                            className="bg-transparent text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:underline min-w-0 truncate"
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateAnnotation({ ...ann, visible: !ann.visible });
                            }}
                            aria-label="Toggle visibility"
                            className="p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                          >
                            {ann.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAnnotation(ann.id);
                            }}
                            aria-label="Delete measurement"
                            className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Geometric Readout */}
                      <div className="mt-2 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300 space-y-1">
                        {ann.type === 'ruler' && (() => {
                          const len = formatLengthInCoordMode(
                            ann.p2.x - ann.p1.x,
                            ann.p2.y - ann.p1.y,
                            project.grid.coordMode,
                            project.grid,
                            dims
                          );
                          const orient = analyzeLineOrientation(ann.p1, ann.p2, dims);
                          const px = segmentLengthPx(ann.p1, ann.p2, dims);
                          const ratio = basePxLen && basePxLen > 1 ? px / basePxLen : null;
                          const frac = ratio ? approxFraction(ratio) : '';
                          return (
                            <>
                              <div className="flex justify-between">
                                <span>Length: {len}</span>
                                <span>Angle: {orient.angleDeg.toFixed(1)}°</span>
                              </div>
                              {ratio && (
                                <div className="text-sky-600 dark:text-sky-400">
                                  Proportion: {ratio.toFixed(2)}× Base{frac ? ` (≈ ${frac})` : ''}
                                </div>
                              )}
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSetBaseUnit(isBase ? null : ann.id);
                                  }}
                                  className={`text-[11px] font-sans font-medium cursor-pointer ${
                                    isBase
                                      ? 'text-sky-500'
                                      : 'text-slate-400 hover:text-sky-400'
                                  }`}
                                >
                                  {isBase ? 'Active 1.00× Base Unit (Click to clear)' : 'Set as 1.00× Base Unit'}
                                </button>
                              </div>
                            </>
                          );
                        })()}

                        {ann.type === 'sightline' && (() => {
                          const orient = analyzeLineOrientation(ann.p1, ann.p2, dims);
                          return (
                            <>
                              <div className="flex justify-between">
                                <span>Angle: {orient.angleDeg.toFixed(2)}°</span>
                                <span
                                  className={
                                    orient.isTrueAxisAligned
                                      ? 'text-emerald-500'
                                      : 'text-amber-500'
                                  }
                                >
                                  {orient.isTrueAxisAligned
                                    ? `Aligned · ${orient.nearestAxisLabel}`
                                    : `${orient.axisDeltaDeg.toFixed(1)}° off ${orient.nearestAxisLabel}`}
                                </span>
                              </div>
                              <label
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center justify-between pt-1 font-sans text-slate-500 dark:text-slate-400 cursor-pointer"
                              >
                                <span>Extend in both directions</span>
                                <input
                                  type="checkbox"
                                  checked={ann.extendBoth}
                                  onChange={(e) =>
                                    onUpdateAnnotation({
                                      ...ann,
                                      extendBoth: e.target.checked,
                                    })
                                  }
                                  className="accent-sky-500 cursor-pointer"
                                />
                              </label>
                            </>
                          );
                        })()}

                        {ann.type === 'straightness' && (() => {
                          const fit = fitBestStraightLine(ann.points, dims);
                          if (!fit) return null;
                          return (
                            <>
                              <div className="flex justify-between">
                                <span>Verdict: {fit.verdict}</span>
                                <span>{fit.angleDeg.toFixed(1)}°</span>
                              </div>
                              <div>
                                Max deviation: {fit.maxDeviationPct.toFixed(2)}% ({fit.maxDeviationPx.toFixed(1)}px across {ann.points.length} pts)
                              </div>
                            </>
                          );
                        })()}

                        {ann.type === 'box' && (() => {
                          const wPct = Math.abs(ann.p2.x - ann.p1.x) * 100;
                          const hPct = Math.abs(ann.p2.y - ann.p1.y) * 100;
                          const wPx = Math.abs(ann.p2.x - ann.p1.x) * dims.width;
                          const hPx = Math.abs(ann.p2.y - ann.p1.y) * dims.height;
                          const ratio = hPx > 0 ? wPx / hPx : 0;
                          const center = formatCoordPair(
                            {
                              x: (ann.p1.x + ann.p2.x) / 2,
                              y: (ann.p1.y + ann.p2.y) / 2,
                            },
                            project.grid.coordMode,
                            project.grid,
                            dims
                          );
                          return (
                            <>
                              <div className="flex justify-between">
                                <span>W×H: {wPct.toFixed(1)}% × {hPct.toFixed(1)}%</span>
                                <span>W:H {ratio.toFixed(2)}:1</span>
                              </div>
                              <div>Center: {center.summary}</div>
                            </>
                          );
                        })()}

                        {ann.type === 'shape' && (() => {
                          const wPct = ann.rx * 200;
                          const hPct = ann.ry * 200;
                          const wPx = ann.rx * 2 * dims.width;
                          const hPx = ann.ry * 2 * dims.height;
                          const ratio = hPx > 0 ? wPx / hPx : 0;
                          const center = formatCoordPair(
                            ann.center,
                            project.grid.coordMode,
                            project.grid,
                            dims
                          );
                          return (
                            <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                              <div className="flex justify-between">
                                <span>W×H: {wPct.toFixed(1)}% × {hPct.toFixed(1)}%</span>
                                <span>W:H {ratio.toFixed(2)}:1</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Center: {center.summary}</span>
                                <span>Rot: {ann.rotationDeg.toFixed(1)}°</span>
                              </div>

                              {/* Inline Shape Controls */}
                              <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 space-y-2 font-sans">
                                <div className="grid grid-cols-3 gap-1">
                                  {(['rect', 'circle', 'polygon'] as ShapeKind[]).map((k) => (
                                    <button
                                      key={k}
                                      type="button"
                                      onClick={() => onUpdateAnnotation({ ...ann, kind: k })}
                                      className={`py-1 rounded border text-[11px] font-medium capitalize cursor-pointer ${
                                        ann.kind === k
                                          ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                                          : 'border-slate-200 dark:border-slate-800 text-slate-500'
                                      }`}
                                    >
                                      {k === 'rect' ? 'Rect' : k === 'circle' ? 'Circle' : 'Polygon'}
                                    </button>
                                  ))}
                                </div>

                                {ann.kind === 'polygon' && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] text-slate-500">Sides</span>
                                    <div className="flex items-center gap-1">
                                      {[3, 4, 5, 6, 8].map((n) => (
                                        <button
                                          key={n}
                                          type="button"
                                          onClick={() => onUpdateAnnotation({ ...ann, sides: n })}
                                          className={`w-6 h-5 rounded text-[11px] font-mono-tabular cursor-pointer ${
                                            ann.sides === n
                                              ? 'bg-sky-500/20 text-sky-400 border border-sky-500'
                                              : 'text-slate-400 hover:bg-slate-800'
                                          }`}
                                        >
                                          {n}
                                        </button>
                                      ))}
                                      <input
                                        type="number"
                                        min={3}
                                        max={12}
                                        value={ann.sides}
                                        onChange={(e) =>
                                          onUpdateAnnotation({
                                            ...ann,
                                            sides: Math.max(3, Math.min(12, Number(e.target.value) || 3)),
                                          })
                                        }
                                        className="w-10 h-5 rounded border border-slate-300 dark:border-slate-700 bg-transparent text-center text-[11px] font-mono-tabular"
                                      />
                                    </div>
                                  </div>
                                )}

                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-500 w-12">Opacity</span>
                                  <input
                                    type="range"
                                    min={0}
                                    max={0.8}
                                    step={0.05}
                                    value={ann.fillOpacity}
                                    onChange={(e) =>
                                      onUpdateAnnotation({
                                        ...ann,
                                        fillOpacity: Number(e.target.value),
                                      })
                                    }
                                    className="flex-1 accent-sky-500 cursor-pointer"
                                  />
                                  <span className="font-mono-tabular text-[11px] w-8 text-right">
                                    {Math.round(ann.fillOpacity * 100)}%
                                  </span>
                                </div>

                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-slate-500 w-12">Rotate</span>
                                  <input
                                    type="range"
                                    min={-180}
                                    max={180}
                                    step={1}
                                    value={ann.rotationDeg}
                                    onChange={(e) =>
                                      onUpdateAnnotation({
                                        ...ann,
                                        rotationDeg: Number(e.target.value),
                                      })
                                    }
                                    className="flex-1 accent-sky-500 cursor-pointer"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateAnnotation({ ...ann, rotationDeg: 0 })
                                    }
                                    className="text-[10px] text-sky-500 hover:underline w-8 text-right cursor-pointer"
                                  >
                                    0°
                                  </button>
                                </div>

                                <div className="flex items-center justify-between pt-0.5">
                                  <div className="flex items-center gap-1.5">
                                    {['#38BDF8', '#F59E0B', '#FB7185', '#34D399', '#A78BFA', '#F8FAFC'].map(
                                      (c) => (
                                        <button
                                          key={c}
                                          type="button"
                                          aria-label={`Color ${c}`}
                                          onClick={() => onUpdateAnnotation({ ...ann, color: c })}
                                          className={`w-4 h-4 rounded-full border cursor-pointer ${
                                            ann.color === c
                                              ? 'border-white ring-1 ring-sky-400 scale-110'
                                              : 'border-slate-500/40'
                                          }`}
                                          style={{ backgroundColor: c }}
                                        />
                                      )
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const avg = (ann.rx * dims.width + ann.ry * dims.height) / 2;
                                      onUpdateAnnotation({
                                        ...ann,
                                        rx: avg / dims.width,
                                        ry: avg / dims.height,
                                      });
                                    }}
                                    className="text-[11px] text-sky-500 hover:underline cursor-pointer"
                                  >
                                    Make 1:1
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        {ann.type === 'angle' && (() => {
                          const info = computeThreePointAngle(
                            ann.p1,
                            ann.vertex,
                            ann.p2,
                            dims
                          );
                          return (
                            <div>
                              Interior: {info.angleDeg.toFixed(2)}° · Supplement:{' '}
                              {(180 - info.angleDeg).toFixed(2)}°
                            </div>
                          );
                        })()}

                        {ann.type === 'pin' && (() => {
                          const coord = formatCoordPair(
                            ann.point,
                            project.grid.coordMode,
                            project.grid,
                            dims
                          );
                          return <div>Position: {coord.summary}</div>;
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Sightline Crossings Section */}
            {intersections.length > 0 && (
              <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-500">
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Detected Line Crossings ({intersections.length})</span>
                </div>
                <div className="space-y-1.5">
                  {intersections.map((ix) => {
                    const coord = formatCoordPair(
                      ix.point,
                      project.grid.coordMode,
                      project.grid,
                      dims
                    );
                    return (
                      <div
                        key={ix.id}
                        className="flex items-center justify-between gap-2 rounded-md border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="truncate text-slate-600 dark:text-slate-300">
                          {ix.lineAName} × {ix.lineBName}
                        </span>
                        <span className="font-mono-tabular font-medium text-amber-500 shrink-0">
                          {coord.summary}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
