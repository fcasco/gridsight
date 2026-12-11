export interface Point2D {
  /** Normalized X coordinate in [0, 1] relative to the workspace canvas */
  x: number;
  /** Normalized Y coordinate in [0, 1] relative to the workspace canvas */
  y: number;
}

export type ToolMode =
  | 'select'
  | 'pan'
  | 'ruler'
  | 'sightline'
  | 'straightness'
  | 'box'
  | 'shape'
  | 'angle'
  | 'pin';

export type ShapeKind = 'rect' | 'circle' | 'polygon';

export interface ShapeDefaults {
  kind: ShapeKind;
  sides: number;
  fillOpacity: number;
  color: string;
  lockAspect: boolean;
}

export type CoordMode = 'centered500' | 'percent' | 'cells' | 'pixels';

export type CanvasAspectMode = 'image' | '1:1' | '16:9' | '4:3';

export interface GridSettings {
  visible: boolean;
  cols: number;
  rows: number;
  linkColsRows: boolean;
  subdivisions: 1 | 2 | 4;
  color: string;
  opacity: number;
  lineWidth: number;
  showCenterCrosshair: boolean;
  showDiagonals: boolean;
  showThirds: boolean;
  showLabels: boolean;
  snapToGrid: boolean;
  snapToSubgrid: boolean;
  coordMode: CoordMode;
}

export interface ImageAdjustments {
  opacity: number;
  scale: number;
  offsetX: number; // normalized fraction of canvas width (-0.5..0.5)
  offsetY: number; // normalized fraction of canvas height (-0.5..0.5)
  rotationDeg: number; // -180..180
  flipX: boolean;
  flipY: boolean;
  grayscale: boolean;
  contrast: number; // 50..250 (%)
  invert: boolean;
  edgeDetect: boolean;
}

export interface BaseAnnotation {
  id: string;
  name: string;
  color: string;
  visible: boolean;
}

export interface RulerAnnotation extends BaseAnnotation {
  type: 'ruler';
  p1: Point2D;
  p2: Point2D;
}

export interface SightlineAnnotation extends BaseAnnotation {
  type: 'sightline';
  p1: Point2D;
  p2: Point2D;
  extendBoth: boolean;
}

export interface StraightnessAnnotation extends BaseAnnotation {
  type: 'straightness';
  points: Point2D[];
}

export interface BoxAnnotation extends BaseAnnotation {
  type: 'box';
  p1: Point2D;
  p2: Point2D;
}

export interface AngleAnnotation extends BaseAnnotation {
  type: 'angle';
  p1: Point2D;
  vertex: Point2D;
  p2: Point2D;
}

export interface PinAnnotation extends BaseAnnotation {
  type: 'pin';
  point: Point2D;
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: 'shape';
  kind: ShapeKind;
  center: Point2D;
  rx: number; // half-width in normalized [0, 1] canvas coords
  ry: number; // half-height in normalized [0, 1] canvas coords
  sides: number; // 3..12 for regular polygon
  rotationDeg: number;
  fillOpacity: number; // 0..0.85
}

export type Annotation =
  | RulerAnnotation
  | SightlineAnnotation
  | StraightnessAnnotation
  | BoxAnnotation
  | ShapeAnnotation
  | AngleAnnotation
  | PinAnnotation;

export interface IntersectionPoint {
  id: string;
  lineAId: string;
  lineBId: string;
  lineAName: string;
  lineBName: string;
  point: Point2D;
}

export interface StudioProject {
  imageName: string;
  imageDataUrl: string;
  imageWidth: number;
  imageHeight: number;
  aspectMode: CanvasAspectMode;
  grid: GridSettings;
  adjustments: ImageAdjustments;
  annotations: Annotation[];
  baseUnitId: string | null;
}
