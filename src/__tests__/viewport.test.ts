import { describe, expect, it } from 'vitest';
import { classifyViewport } from '../hooks/useViewport';

describe('classifyViewport', () => {
  it.each([
    [360, 640, 'mobile'],
    [390, 844, 'mobile'],
    [768, 1024, 'mobile'],
    [844, 390, 'mobile'], // rotated phone: short height must not get desktop chrome
    [915, 412, 'mobile'], // rotated large phone
    [1024, 768, 'tablet'],
    [1366, 768, 'desktop'],
    [1920, 1080, 'desktop'],
    [1280, 500, 'desktop'], // a short desktop window is not a phone
  ])('%ix%i is %s', (w, h, kind) => {
    const c = classifyViewport(w, h);
    expect(c.isMobile).toBe(kind === 'mobile');
    expect(c.isTablet).toBe(kind === 'tablet');
    expect(c.isDesktop).toBe(kind === 'desktop');
  });
});
