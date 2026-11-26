// A board's camera setting (what the camera sees) must survive a project save and load, and a project file must not be able to
// smuggle anything else in through it (remote picture URLs, extra fields, wrong shapes).
import { describe, expect, it } from 'vitest';
import { MAX_CAMERA_IMAGE_CHARS, checkCameraImage, normalizeTcsProject } from '../services/exportService';

const raw = (camera?: unknown) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'cam', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-cam', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [], ...(camera !== undefined ? { camera } : {}) }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [], wires: [],
});
const load = (camera?: unknown) => normalizeTcsProject(JSON.parse(JSON.stringify(raw(camera)))).project.boards[0].camera;
const PNG = 'data:image/png;base64,AAAA';

describe('normalizeTcsProject keeps a valid board.camera', () => {
  it('keeps a pattern, an uploaded image and the webcam source through JSON save and load', () => {
    expect(load({ source: 'pattern' })).toEqual({ source: 'pattern' });
    expect(load({ source: 'image', imageDataUrl: PNG })).toEqual({ source: 'image', imageDataUrl: PNG });
    expect(load({ source: 'webcam' })).toEqual({ source: 'webcam' });
  });
  it('a board saved without a camera setting stays without one', () => {
    expect(load()).toBeUndefined();
  });
});

describe('normalizeTcsProject rejects a malformed board.camera', () => {
  it('drops the camera when the source is not pattern, image or webcam', () => {
    expect(load({ source: 'screen' })).toBeUndefined();
    expect(load({ source: 7 })).toBeUndefined();
    expect(load({})).toBeUndefined();
  });
  it('drops an array, a string and null', () => {
    expect(load([{ source: 'pattern' }])).toBeUndefined();
    expect(load('webcam')).toBeUndefined();
    expect(load(null)).toBeUndefined();
  });
  it('a remote picture URL is not kept (no tracking pixel); an image source without a valid picture falls back to the test pattern', () => {
    expect(load({ source: 'image', imageDataUrl: 'https://tracker.example/p.gif?u=1' })).toEqual({ source: 'pattern' });
    expect(load({ source: 'image', imageDataUrl: 'javascript:alert(1)' })).toEqual({ source: 'pattern' });
    expect(load({ source: 'image', imageDataUrl: 42 })).toEqual({ source: 'pattern' });
    expect(load({ source: 'image' })).toEqual({ source: 'pattern' });
  });
  it('a picture on a non-image source is dropped', () => {
    expect(load({ source: 'pattern', imageDataUrl: PNG })).toEqual({ source: 'pattern' });
    expect(load({ source: 'webcam', imageDataUrl: PNG })).toEqual({ source: 'webcam' });
  });
  it('extra fields are dropped', () => {
    expect(load({ source: 'pattern', evil: 'x', onload: 'y' })).toEqual({ source: 'pattern' });
    expect(Object.keys(load({ source: 'image', imageDataUrl: PNG, extra: 1 })!).sort()).toEqual(['imageDataUrl', 'source']);
  });
  it('a picture over the size cap is not kept', () => {
    const big = `data:image/png;base64,${'A'.repeat(MAX_CAMERA_IMAGE_CHARS)}`;
    expect(load({ source: 'image', imageDataUrl: big })).toEqual({ source: 'pattern' });
    const ok = `data:image/png;base64,${'A'.repeat(MAX_CAMERA_IMAGE_CHARS - 30)}`;
    expect(load({ source: 'image', imageDataUrl: ok })!.imageDataUrl).toBe(ok);
  });
  it('data:text/html and data:application/ pictures are rejected on load', () => {
    for (const bad of ['data:text/html;base64,PHNjcmlwdD4=', 'data:application/pdf;base64,AAAA', 'data:application/javascript,1', 'javascript:alert(1)', 'https://x.test/a.png']) {
      expect(load({ source: 'image', imageDataUrl: bad })).toEqual({ source: 'pattern' });
    }
  });
  it('the upload check names the reason: ok, too big, or not a picture', () => {
    expect(checkCameraImage(PNG)).toBe('ok');
    expect(checkCameraImage(`data:image/png;base64,${'A'.repeat(MAX_CAMERA_IMAGE_CHARS)}`)).toBe('too-big');
    expect(checkCameraImage('data:text/html;base64,AAAA')).toBe('not-image');
    expect(checkCameraImage('data:application/pdf;base64,AAAA')).toBe('not-image');
    expect(checkCameraImage('')).toBe('not-image');
  });
  it('the upload check and the load check agree on the boundary', () => {
    const edge = `data:image/png;base64,${'A'.repeat(MAX_CAMERA_IMAGE_CHARS - 22)}`;
    expect(edge.length).toBe(MAX_CAMERA_IMAGE_CHARS);
    expect(checkCameraImage(edge)).toBe('ok');
    expect(load({ source: 'image', imageDataUrl: edge })!.imageDataUrl).toBe(edge);
  });
});
