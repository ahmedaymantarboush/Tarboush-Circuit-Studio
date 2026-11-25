/** Pure pan/zoom maths for the circuit canvas. Screen coords are relative to the canvas element. */
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.4;

export interface View {
  zoom: number;
  panX: number;
  panY: number;
}

export const clampZoom = (z: number): number => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));

export function screenToWorld(view: View, sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - view.panX) / view.zoom, y: (sy - view.panY) / view.zoom };
}

/** Zoom by `factor` about the screen point (sx, sy): the world point under it stays put. */
export function zoomAt(view: View, factor: number, sx: number, sy: number): View {
  const zoom = clampZoom(view.zoom * factor);
  if (zoom === view.zoom) return view;
  const w = screenToWorld(view, sx, sy);
  return { zoom, panX: sx - w.x * zoom, panY: sy - w.y * zoom };
}

export interface PinchStart {
  view: View;
  /** Finger distance when the pinch began. */
  dist: number;
  midX: number;
  midY: number;
}

/** View for a pinch in progress: the world point under the starting midpoint follows the current midpoint. */
export function pinchView(start: PinchStart, dist: number, midX: number, midY: number): View {
  const ratio = start.dist > 0 ? dist / start.dist : 1;
  const zoom = clampZoom(start.view.zoom * ratio);
  const w = screenToWorld(start.view, start.midX, start.midY);
  return { zoom, panX: midX - w.x * zoom, panY: midY - w.y * zoom };
}
