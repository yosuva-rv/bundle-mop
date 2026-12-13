// Package versions for npm, Yarn and Bun layouts (0.4.0): recorded from node_modules at capture time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { normalizePath, packageRoot, parseNextAnalyzeExport } from '../src/adapter/index.js';
import { collectPackageVersions, readPackageVersions, versionsFileFor, writePackageVersions } from '../src/capture/versions.js';
import { readCachedVersions, writeCache } from '../src/commands/compare.js';
import { diffSnapshots } from '../src/model/diff.js';
import { frameworkNote } from '../src/report/notes.js';
import { runRules } from '../src/rules/index.js';
import { fakeExportText } from './helpers/fake-export.js';
import type { FakePart } from './helpers/fake-export.js';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-versions-'));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

describe('packageRoot', () => {
  it('finds the installed package folder under [project]/', () => {
    expect(packageRoot('[project]/node_modules/next/dist/client/index.js')).toBe('node_modules/next');
    expect(packageRoot('[project]/node_modules/@swc/helpers/cjs/x.cjs')).toBe('node_modules/@swc/helpers');
    expect(packageRoot('[project]/node_modules/a/node_modules/react-is/index.js')).toBe('node_modules/a/node_modules/react-is');
    expect(packageRoot('[project]/apps/web/node_modules/next/dist/x.js')).toBe('apps/web/node_modules/next');
    expect(packageRoot('[project]/node_modules/next/dist/x.js [app-client] (ecmascript)')).toBe('node_modules/next');
    expect(packageRoot('[project]/app/page.tsx')).toBeUndefined();
    expect(packageRoot('[turbopack]/browser/runtime.ts')).toBeUndefined();
  });
});

describe('normalizePath with recorded versions', () => {
  const versions = { 'node_modules/next': '16.5.1', 'node_modules/a/node_modules/react-is': '18.3.1' };

  it('fills in versions for npm-style paths, keyed by install folder', () => {
    expect(normalizePath('[project]/node_modules/next/dist/x.js', '', versions)).toMatchObject({ key: 'pkg:next/dist/x.js', packageVersion: '16.5.1' });
    expect(normalizePath('[project]/node_modules/a/node_modules/react-is/index.js', '', versions).packageVersion).toBe('18.3.1');
    expect(normalizePath('[project]/node_modules/react-is/index.js', '', versions).packageVersion).toBeUndefined();
    expect(normalizePath('[project]/node_modules/next/dist/x.js', '').packageVersion).toBeUndefined();
  });

  it("keeps pnpm's own version from the path", () => {
    const p = '[project]/node_modules/.pnpm/next@16.4.6/node_modules/next/dist/x.js';
    expect(normalizePath(p, '', { 'node_modules/.pnpm/next@16.4.6/node_modules/next': '9.9.9' }).packageVersion).toBe('16.4.6');
  });
});

describe('collectPackageVersions', () => {
  const install = (root: string, folder: string, version: string) => {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    fs.writeFileSync(path.join(root, folder, 'package.json'), JSON.stringify({ name: path.basename(folder), version }));
  };
  const line = (r: object) => JSON.stringify(r);

  it('reads versions from the monorepo root that [project]/ points at', () => {
    const repo = path.join(tmpRoot, 'mono');
    const appDir = path.join(repo, 'apps', 'web');
    install(repo, 'node_modules/next', '16.5.1');
    install(repo, 'node_modules/@swc/helpers', '0.5.24');
    install(repo, 'node_modules/a/node_modules/react-is', '18.3.1');
    const exportText = [
      line({ type: 'meta', schema_version: 1 }),
      line({ type: 'module', ident: '[project]/apps/web/app/layout.tsx [app-rsc] (ecmascript)', path: '[project]/apps/web/app/layout.tsx' }),
      line({ type: 'module', ident: 'x', path: '[project]/node_modules/next/dist/client/index.js' }),
      line({ type: 'part', source_path: '[project]/node_modules/@swc/helpers/cjs/_interop.cjs', size: 10 }),
      line({ type: 'part', source_path: '[project]/node_modules/a/node_modules/react-is/index.js', size: 10 }),
      line({ type: 'part', source_path: '[project]/node_modules/not-installed/index.js', size: 10 }),
      line({ type: 'part', source_path: '[project]/node_modules/.pnpm/b@1.0.0/node_modules/b/index.js', size: 10 }),
    ].join('\n');
    expect(collectPackageVersions(Buffer.from(exportText), appDir)).toEqual({
      'node_modules/@swc/helpers': '0.5.24',
      'node_modules/a/node_modules/react-is': '18.3.1',
      'node_modules/next': '16.5.1',
    });
  });

  it('writes and reads the sidecar file; a missing or broken one is undefined', () => {
    const file = path.join(tmpRoot, 'head.jsonl');
    expect(readPackageVersions(file)).toBeUndefined();
    writePackageVersions(file, { 'node_modules/next': '16.5.1' });
    expect(versionsFileFor(file)).toBe(`${file}.versions.json`);
    expect(readPackageVersions(file)).toEqual({ 'node_modules/next': '16.5.1' });
    fs.writeFileSync(versionsFileFor(file), '[1,2]');
    expect(readPackageVersions(file)).toBeUndefined();
  });

  it('compare caches the base versions next to the base export', () => {
    const app = path.join(tmpRoot, 'cache-app');
    expect(readCachedVersions(app, 'abc')).toBeUndefined();
    writeCache(app, 'abc', '{"type":"meta"}\n', { 'node_modules/next': '16.4.6' });
    expect(readCachedVersions(app, 'abc')).toEqual({ 'node_modules/next': '16.4.6' });
  });
});

// npm layout: one route that ships next plus whatever the case adds.
const page: FakePart = { path: '[project]/app/page.tsx', size: 2_000 };
const next: FakePart = { path: '[project]/node_modules/next/dist/client/index.js', size: 100_000 };
const snap = (name: string, parts: FakePart[], packageVersions?: Record<string, string>) =>
  parseNextAnalyzeExport(fakeExportText(name, { '/': parts }), packageVersions ? { packageVersions } : {});

describe('version changes need versions on both sides', () => {
  it('npm layout: reports a Next.js upgrade, and the framework note says so', () => {
    const d = diffSnapshots(snap('b', [page, next], { 'node_modules/next': '16.4.6' }), snap('p', [page, next], { 'node_modules/next': '16.5.1' }));
    expect(d.routes[0]?.packages.find((p) => p.packageName === 'next')?.versions).toEqual({ base: ['16.4.6'], pr: ['16.5.1'] });
    expect(frameworkNote(d)).toContain('Next.js 16.4.6 → 16.5.1');
  });

  it('shows no change when one side has no versions (a cache from before 0.4.0), instead of "16.4.6 → ?"', () => {
    const d = diffSnapshots(snap('b', [page, next]), snap('p', [page, next], { 'node_modules/next': '16.5.1' }));
    expect(d.routes[0]?.packages.find((p) => p.packageName === 'next')?.versions).toBeUndefined();
    expect(frameworkNote(d)).toBeUndefined();
  });
});

describe('duplicate-package on npm layouts', () => {
  const top: FakePart = { path: '[project]/node_modules/react-is/index.js', size: 2_000 };
  const nested: FakePart = { path: '[project]/node_modules/a/node_modules/react-is/index.js', size: 2_100 };
  const v = { 'node_modules/react-is': '19.0.0', 'node_modules/a/node_modules/react-is': '18.3.1' };
  const findings = (base: ReturnType<typeof snap>, pr: ReturnType<typeof snap>) => runRules(diffSnapshots(base, pr), base, pr);

  it('fires when a nested copy with another version is new in this PR', () => {
    const f = findings(snap('b', [page, top], v), snap('p', [page, top, nested], v));
    expect(f[0]).toMatchObject({ ruleId: 'duplicate-package', title: 'react-is ships in 2 versions: 18.3.1, 19.0.0' });
    expect(f[0]?.suggestion).toContain('npm explain react-is');
  });

  it('stays quiet when the base shipped the package but has no versions recorded', () => {
    expect(findings(snap('b', [page, top, nested]), snap('p', [page, top, nested], v))).toEqual([]);
  });
});
