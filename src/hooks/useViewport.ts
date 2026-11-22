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

  const isMobile = dims.width <= 768;
  const isTablet = dims.width > 768 && dims.width <= 1100;
  return {
    width: dims.width,
    height: dims.height,
    isMobile,
    isTablet,
    isDesktop: !isMobile && !isTablet,
    previewMode,
  };
}
