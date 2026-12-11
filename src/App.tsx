import {
  Download,
  Link,
  Moon,
  SlidersHorizontal,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BlueprintCanvas } from './components/BlueprintCanvas';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ToolRail } from './components/ToolRail';
import type {
  Annotation,
  CanvasAspectMode,
  GridSettings,
  ImageAdjustments,
  ShapeDefaults,
  StudioProject,
  ToolMode,
} from './types/studio';
import { exportAnnotatedBlueprint } from './utils/exportBlueprint';
import { computeSightlineIntersections, getCanvasDimensions } from './utils/geometry';
import { loadImageFromUrl } from './utils/loadImageFromUrl';
import { SAMPLE_LOGOS, type SampleLogo } from './utils/samples';
import { loadActiveProject, saveActiveProject } from './utils/storage';

const DEFAULT_GRID: GridSettings = {
  visible: true,
  cols: 16,
  rows: 16,
  linkColsRows: true,
  subdivisions: 2,
  color: '#22D3EE',
  opacity: 0.45,
  lineWidth: 1,
  showCenterCrosshair: true,
  showDiagonals: false,
  showThirds: false,
  showLabels: true,
  snapToGrid: false,
  snapToSubgrid: false,
  coordMode: 'centered500',
};

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  opacity: 0.95,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotationDeg: 0,
  flipX: false,
  flipY: false,
  grayscale: false,
  contrast: 100,
  invert: false,
  edgeDetect: false,
};

function createInitialProject(): StudioProject {
  const crown = SAMPLE_LOGOS[0];
  return {
    imageName: crown.name,
    imageDataUrl: crown.dataUrl,
    imageWidth: crown.width,
    imageHeight: crown.height,
    aspectMode: '1:1',
    grid: { ...DEFAULT_GRID },
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    annotations: crown.starterAnnotations,
    baseUnitId: crown.starterBaseUnitId ?? null,
  };
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [project, setProject] = useState<StudioProject>(createInitialProject);
  const [hydrated, setHydrated] = useState(false);
  const [activeTool, setActiveTool] = useState<ToolMode>('sightline');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('measure');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const [modalUrl, setModalUrl] = useState('');
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shapeDefaults, setShapeDefaults] = useState<ShapeDefaults>({
    kind: 'rect',
    sides: 6,
    fillOpacity: 0.22,
    color: '#38BDF8',
    lockAspect: false,
  });

  const [darkTheme, setDarkTheme] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('gridsight-theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkTheme) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('gridsight-theme', darkTheme ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkTheme]);

  // Hydrate offline project from IndexedDB
  useEffect(() => {
    let active = true;
    loadActiveProject().then((saved) => {
      if (active && saved && saved.imageDataUrl) {
        setProject(saved);
      }
      if (active) setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist project changes offline (debounced)
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      saveActiveProject(project);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [project, hydrated]);

  // Load uploaded image file
  const handleUploadFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Uploaded Reference';
        setProject((prev) => ({
          ...prev,
          imageName: cleanName,
          imageDataUrl: dataUrl,
          imageWidth: img.naturalWidth || 1000,
          imageHeight: img.naturalHeight || 1000,
          aspectMode: 'image',
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          annotations: [],
          baseUnitId: null,
        }));
        setSelectedId(null);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }, []);

  const handleLoadUrl = useCallback(async (rawUrl: string) => {
    const loaded = await loadImageFromUrl(rawUrl);
    setProject((prev) => ({
      ...prev,
      imageName: loaded.name,
      imageDataUrl: loaded.dataUrl,
      imageWidth: loaded.width,
      imageHeight: loaded.height,
      aspectMode: 'image',
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      annotations: [],
      baseUnitId: null,
    }));
    setSelectedId(null);
    if (loaded.isExternalFallback) {
      setNotice(
        'Image loaded directly from URL. Note: this host blocks CORS, so Edge Trace & PNG export are limited unless you paste the image (Ctrl+V).'
      );
    } else {
      setNotice(null);
    }
  }, []);

  const handleModalUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalUrl.trim() || modalLoading) return;
    setModalError(null);
    setModalLoading(true);
    try {
      await handleLoadUrl(modalUrl);
      setModalUrl('');
      setUrlModalOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Could not load image from URL.');
    } finally {
      setModalLoading(false);
    }
  };

  // Support Ctrl+V / Cmd+V image paste
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            handleUploadFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleUploadFile]);

  // Keyboard shortcuts for tools, grid toggle, and delete
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('select');
      else if (key === 'h') setActiveTool('pan');
      else if (key === 'r') setActiveTool('ruler');
      else if (key === 'l') setActiveTool('sightline');
      else if (key === 's') setActiveTool('straightness');
      else if (key === 'b') setActiveTool('box');
      else if (key === 'o') setActiveTool('shape');
      else if (key === 'a') setActiveTool('angle');
      else if (key === 'p') setActiveTool('pin');
      else if (key === 'g') {
        setProject((prev) => ({
          ...prev,
          grid: { ...prev.grid, visible: !prev.grid.visible },
        }));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        setProject((prev) => ({
          ...prev,
          annotations: prev.annotations.filter((a) => a.id !== selectedId),
          baseUnitId: prev.baseUnitId === selectedId ? null : prev.baseUnitId,
        }));
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId]);

  const dims = useMemo(
    () => getCanvasDimensions(project.imageWidth, project.imageHeight, project.aspectMode),
    [project.imageWidth, project.imageHeight, project.aspectMode]
  );

  const intersections = useMemo(
    () => computeSightlineIntersections(project.annotations, dims),
    [project.annotations, dims]
  );

  const handleUpdateGrid = useCallback((patch: Partial<GridSettings>) => {
    setProject((prev) => ({ ...prev, grid: { ...prev.grid, ...patch } }));
  }, []);

  const handleUpdateAdjustments = useCallback((patch: Partial<ImageAdjustments>) => {
    setProject((prev) => ({
      ...prev,
      adjustments: { ...prev.adjustments, ...patch },
    }));
  }, []);

  const handleResetAdjustments = useCallback(() => {
    setProject((prev) => ({ ...prev, adjustments: { ...DEFAULT_ADJUSTMENTS } }));
  }, []);

  const handleChangeAspectMode = useCallback((mode: CanvasAspectMode) => {
    setProject((prev) => ({ ...prev, aspectMode: mode }));
  }, []);

  const handleSelectSample = useCallback((sample: SampleLogo, loadStarterGuides: boolean) => {
    setProject((prev) => ({
      ...prev,
      imageName: sample.name,
      imageDataUrl: sample.dataUrl,
      imageWidth: sample.width,
      imageHeight: sample.height,
      aspectMode: '1:1',
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      annotations: loadStarterGuides ? sample.starterAnnotations : [],
      baseUnitId: loadStarterGuides ? (sample.starterBaseUnitId ?? null) : null,
    }));
    setSelectedId(null);
  }, []);

  const handleAddAnnotation = useCallback((ann: Annotation) => {
    setProject((prev) => ({
      ...prev,
      annotations: [...prev.annotations, ann],
    }));
    setInspectorTab('measure');
  }, []);

  const handleUpdateAnnotation = useCallback((ann: Annotation) => {
    setProject((prev) => ({
      ...prev,
      annotations: prev.annotations.map((item) => (item.id === ann.id ? ann : item)),
    }));
  }, []);

  const handleDeleteAnnotation = useCallback((id: string) => {
    setProject((prev) => ({
      ...prev,
      annotations: prev.annotations.filter((a) => a.id !== id),
      baseUnitId: prev.baseUnitId === id ? null : prev.baseUnitId,
    }));
    setSelectedId((cur) => (cur === id ? null : cur));
  }, []);

  const handleClearAnnotations = useCallback(() => {
    setProject((prev) => ({ ...prev, annotations: [], baseUnitId: null }));
    setSelectedId(null);
  }, []);

  const handleSetBaseUnit = useCallback((id: string | null) => {
    setProject((prev) => ({ ...prev, baseUnitId: id }));
  }, []);

  const handleExport = async () => {
    setExporting(true);
    try {
      await exportAnnotatedBlueprint(project, darkTheme);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to export PNG blueprint.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100">
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUploadFile(file);
          e.target.value = '';
        }}
      />

      {/* Top Bar */}
      <header className="flex items-center justify-between gap-4 px-4 h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623]">
        <div className="flex items-center gap-4 min-w-0">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            GridSight
          </span>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
            /
          </span>
          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
            <span className="truncate max-w-[180px] text-slate-700 dark:text-slate-200 font-medium">
              {project.imageName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular whitespace-nowrap">
              {project.imageWidth}×{project.imageHeight}
            </span>
            <span aria-hidden="true" className="hidden md:inline">·</span>
            <span className="hidden md:inline font-mono-tabular whitespace-nowrap">
              {project.grid.cols}×{project.grid.rows} Grid
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton />

          <button
            type="button"
            onClick={() => setDarkTheme((d) => !d)}
            aria-label={darkTheme ? 'Switch to light theme' : 'Switch to dark theme'}
            title={darkTheme ? 'Light Drafting Paper' : 'Dark Studio'}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {darkTheme ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Export PNG'}
          </button>

          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setUrlModalOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Link className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Image URL</span>
            <span className="sm:hidden">URL</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Image</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileInspectorOpen(true)}
            aria-label="Open settings and measurements"
            className="lg:hidden flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Controls</span>
          </button>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="flex flex-1 min-h-0 pb-14 md:pb-0">
        <ToolRail activeTool={activeTool} onSelectTool={setActiveTool} />

        <BlueprintCanvas
          project={project}
          activeTool={activeTool}
          selectedId={selectedId}
          intersections={intersections}
          shapeDefaults={shapeDefaults}
          onUpdateShapeDefaults={(patch) =>
            setShapeDefaults((prev) => ({ ...prev, ...patch }))
          }
          onSelectAnnotation={setSelectedId}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          onUploadFile={handleUploadFile}
          darkTheme={darkTheme}
        />

        {/* Desktop Right Inspector */}
        <aside className="hidden lg:block w-[336px] shrink-0 border-l border-slate-200 dark:border-slate-800 h-full overflow-hidden">
          <InspectorPanel
            project={project}
            activeTab={inspectorTab}
            onChangeTab={setInspectorTab}
            selectedId={selectedId}
            intersections={intersections}
            onUpdateGrid={handleUpdateGrid}
            onUpdateAdjustments={handleUpdateAdjustments}
            onResetAdjustments={handleResetAdjustments}
            onChangeAspectMode={handleChangeAspectMode}
            onSelectSample={handleSelectSample}
            onTriggerUpload={() => fileInputRef.current?.click()}
            onLoadUrl={handleLoadUrl}
            onSelectAnnotation={setSelectedId}
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={handleDeleteAnnotation}
            onClearAnnotations={handleClearAnnotations}
            onSetBaseUnit={handleSetBaseUnit}
          />
        </aside>
      </div>

      {/* Mobile / Tablet Slide-Over Inspector */}
      {mobileInspectorOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-sm h-full bg-white dark:bg-[#0F1623] border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-semibold">Studio Inspector</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={exporting}
                  className="flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => setMobileInspectorOpen(false)}
                  aria-label="Close inspector"
                  className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0">
              <InspectorPanel
                project={project}
                activeTab={inspectorTab}
                onChangeTab={setInspectorTab}
                selectedId={selectedId}
                intersections={intersections}
                onUpdateGrid={handleUpdateGrid}
                onUpdateAdjustments={handleUpdateAdjustments}
                onResetAdjustments={handleResetAdjustments}
                onChangeAspectMode={handleChangeAspectMode}
                onSelectSample={handleSelectSample}
                onTriggerUpload={() => fileInputRef.current?.click()}
                onLoadUrl={handleLoadUrl}
                onSelectAnnotation={setSelectedId}
                onUpdateAnnotation={handleUpdateAnnotation}
                onDeleteAnnotation={handleDeleteAnnotation}
                onClearAnnotations={handleClearAnnotations}
                onSetBaseUnit={handleSetBaseUnit}
              />
            </div>
          </div>
        </div>
      )}

      {/* Load Image from URL Modal */}
      {urlModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => !modalLoading && setUrlModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Load Reference Image from URL
              </h2>
              <button
                type="button"
                onClick={() => !modalLoading && setUrlModalOpen(false)}
                aria-label="Close modal"
                className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Paste a direct link to a PNG, JPG, WebP, or SVG logo.
            </p>
            <form onSubmit={handleModalUrlSubmit} className="mt-4 space-y-3">
              <div className="relative">
                <Link className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={modalUrl}
                  onChange={(e) => {
                    setModalUrl(e.target.value);
                    if (modalError) setModalError(null);
                  }}
                  placeholder="https://example.com/crown-logo.png"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none"
                />
              </div>
              {modalError && (
                <p className="text-xs text-rose-500 leading-relaxed">{modalError}</p>
              )}
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-400">
                  Tip: You can also paste any image with Ctrl+V
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setUrlModalOpen(false)}
                    disabled={modalLoading}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={modalLoading || !modalUrl.trim()}
                    className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {modalLoading ? 'Loading...' : 'Load Image'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Non-blocking Notice Banner */}
      {notice && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-4 right-4 z-50 flex items-start gap-3 max-w-sm rounded-lg border border-amber-500/40 bg-slate-900/95 px-3.5 py-2.5 text-xs text-amber-200 shadow-xl backdrop-blur-md"
        >
          <span className="leading-relaxed">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="text-amber-300 hover:text-white shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
