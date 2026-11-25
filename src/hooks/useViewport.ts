import { useEffect, useState } from 'react';

export type DevicePreviewMode = 'auto' | 'mobile' | 'tablet' | 'desktop';

export interface ViewportState {
  width: number;
  height: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  previewMode: DevicePreviewMode;
}

function readWindowDims() {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  const w = window.innerWidth && window.innerWidth > 0 ? window.innerWidth : 1280;
  const h = window.innerHeight && window.innerHeight > 0 ? window.innerHeight : 800;
  return { width: w, height: h };
}

/**
 * Phones count as mobile in both orientations: a rotated phone (e.g. 844x390) is wide but only
 * ~390 px tall, and the desktop toolbars would fill the whole screen.
 */
export function classifyViewport(width: number, height: number): Pick<ViewportState, 'isMobile' | 'isTablet' | 'isDesktop'> {
  const isMobile = width <= 768 || (height <= 500 && width <= 950);
  const isTablet = !isMobile && width <= 1100;
  return { isMobile, isTablet, isDesktop: !isMobile && !isTablet };
}

export function useViewport(previewMode: DevicePreviewMode = 'auto'): ViewportState {
  const [dims, setDims] = useState(readWindowDims);

  useEffect(() => {
    const update = () => setDims(readWindowDims());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  if (previewMode === 'mobile') {
    return {
      width: 390,
      height: dims.height,
      isMobile: true,
      isTablet: false,
      isDesktop: false,
      previewMode,
    };
  }
  if (previewMode === 'tablet') {
    return {
      width: 840,
      height: dims.height,
      isMobile: false,
      isTablet: true,
      isDesktop: false,
      previewMode,
    };
  }
  if (previewMode === 'desktop') {
    return {
      width: Math.max(1200, dims.width),
      height: dims.height,
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      previewMode,
    };
  }

  return { width: dims.width, height: dims.height, ...classifyViewport(dims.width, dims.height), previewMode };
}
