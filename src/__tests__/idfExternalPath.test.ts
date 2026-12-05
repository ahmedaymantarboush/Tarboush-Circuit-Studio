// @vitest-environment node
// Boundary tests for resolveExternalProjectDir: the absolute-path build (folderPath) accepts a project
// anywhere on disk except inside the app, the ESP-IDF install, the app data folder and Projects/.
// Each test pins one refusal or one acceptance, and each refusal names the reason it refuses for, so a
// later reordering of the checks shows up here instead of silently widening the boundary.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveExternalProjectDir, setIdfPath } from '../../server/idfBuild.mjs';

let tmp: string, root: string, projects: string, data: string, idf: string, external: string;

const cmake = (dir: string) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.16)\n');
};

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'idfpath-')));
  root = path.join(tmp, 'root');
  projects = path.join(root, 'Projects');
  data = path.join(root, '.studio');
  idf = path.join(tmp, 'esp-idf');
  fs.mkdirSync(projects, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(idf, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(idf, 'export.sh'), '#!/bin/sh\n');
  fs.writeFileSync(path.join(idf, 'tools', 'idf.py'), '#!/usr/bin/env python3\n');
  setIdfPath(root, idf, projects);
  external = path.join(tmp, 'work', 'project');
  cmake(external);
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('resolveExternalProjectDir', () => {
  it('accepts a project outside the app and returns its real path', () => {
    expect(resolveExternalProjectDir(external, root, projects, data)).toBe(external);
  });

  it('refuses a relative path', () => {
    expect(() => resolveExternalProjectDir('work/project', root, projects, data)).toThrow(/must be an absolute path/);
  });

  it('refuses a path with a control character', () => {
    expect(() => resolveExternalProjectDir(`${external}\n`, root, projects, data)).toThrow(/control character/);
    expect(() => resolveExternalProjectDir(`${external}\0`, root, projects, data)).toThrow(/control character/);
  });

  it('refuses a folder that does not exist', () => {
    expect(() => resolveExternalProjectDir(path.join(tmp, 'nope'), root, projects, data)).toThrow(/not found/);
  });

  it('refuses a file rather than a folder', () => {
    const file = path.join(tmp, 'work', 'notes.txt');
    fs.writeFileSync(file, 'x');
    expect(() => resolveExternalProjectDir(file, root, projects, data)).toThrow(/is not a folder/);
  });

  it('refuses a folder with no CMakeLists.txt', () => {
    const plain = path.join(tmp, 'work', 'plain');
    fs.mkdirSync(plain, { recursive: true });
    expect(() => resolveExternalProjectDir(plain, root, projects, data)).toThrow(/has no CMakeLists\.txt/);
  });

  // Ordering pin: the CMakeLists check runs before the forbidden-folder check, so the app folder itself is
  // reported as a missing project file rather than as an app-folder escape. If someone moves the checks
  // around, this test fails and the new reason has to be chosen deliberately.
  it('refuses the app folder, reported as a missing project file', () => {
    expect(() => resolveExternalProjectDir(root, root, projects, data)).toThrow(/has no CMakeLists\.txt/);
  });

  it('refuses a symlink that lands inside the app folder', () => {
    const inside = path.join(root, 'inside');
    cmake(inside);
    const link = path.join(tmp, 'work', 'link-inside');
    fs.symlinkSync(inside, link);
    expect(() => resolveExternalProjectDir(link, root, projects, data)).toThrow(/resolves inside the app folder/);
  });

  // Ordering pin for the reviewer's case: a symlink into the app folder whose target has no CMakeLists.txt
  // is refused as a missing project file today, not as an app-folder escape.
  it('refuses a symlink into the app folder with no CMakeLists.txt, reported as a missing project file', () => {
    const empty = path.join(root, 'empty');
    fs.mkdirSync(empty, { recursive: true });
    const link = path.join(tmp, 'work', 'link-empty');
    fs.symlinkSync(empty, link);
    expect(() => resolveExternalProjectDir(link, root, projects, data)).toThrow(/has no CMakeLists\.txt/);
  });

  it('refuses a folder inside the ESP-IDF install', () => {
    const inIdf = path.join(idf, 'examples', 'hello');
    cmake(inIdf);
    expect(() => resolveExternalProjectDir(inIdf, root, projects, data)).toThrow(/resolves inside the ESP-IDF install folder/);
  });

  // Ordering pin: with the default layout Projects/ and .studio/ live inside the app folder, and the app
  // folder is checked first, so both are reported as an app-folder escape. A refactor that reorders the
  // list changes the sentence the user sees, and this fails first.
  it('refuses a folder inside Projects/, reported as inside the app folder', () => {
    const inProjects = path.join(projects, 'demo');
    cmake(inProjects);
    expect(() => resolveExternalProjectDir(inProjects, root, projects, data)).toThrow(/resolves inside the app folder/);
  });

  it('refuses a folder inside a Projects/ folder that sits outside the app folder', () => {
    const outProjects = path.join(tmp, 'projects-out');
    const inProjects = path.join(outProjects, 'demo');
    cmake(inProjects);
    expect(() => resolveExternalProjectDir(inProjects, root, outProjects, data)).toThrow(/resolves inside the projects folder/);
  });

  it('refuses a folder inside the app data folder', () => {
    const inData = path.join(data, 'tmp-proj');
    cmake(inData);
    expect(() => resolveExternalProjectDir(inData, root, projects, data)).toThrow(/resolves inside the app folder/);
  });

  it('refuses a folder inside an app data folder that sits outside the app folder', () => {
    const outData = path.join(tmp, 'data-out');
    const inData = path.join(outData, 'tmp-proj');
    cmake(inData);
    expect(() => resolveExternalProjectDir(inData, root, projects, outData)).toThrow(/resolves inside the app data folder/);
  });

  it('refuses a folder that contains the app folder', () => {
    cmake(tmp);
    expect(() => resolveExternalProjectDir(tmp, root, projects, data)).toThrow(/contains the app folder/);
  });

  it('accepts a path with .. that resolves to a real external project', () => {
    const withDots = path.join(external, 'sub', '..');
    fs.mkdirSync(path.join(external, 'sub'), { recursive: true });
    expect(resolveExternalProjectDir(withDots, root, projects, data)).toBe(external);
  });

  it('accepts a symlink to a real external project, returning the target', () => {
    const link = path.join(tmp, 'work', 'link-out');
    fs.symlinkSync(external, link);
    expect(resolveExternalProjectDir(link, root, projects, data)).toBe(external);
  });
});
