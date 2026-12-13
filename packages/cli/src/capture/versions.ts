// Installed package versions, read from node_modules at capture time. npm, Yarn and Bun install paths carry no version
// (pnpm's `.pnpm/<name>@<version>` paths do), so without this a Next.js upgrade shows as "16.4.6 → ?" or not at all.
import fs from 'node:fs';
import path from 'node:path';
import { bufferLines, detectAppRoot } from '../adapter/index.js';
import { packageRoot } from '../adapter/paths.js';

/** Package folder (relative to Turbopack's `[project]/` root) → installed version. */
export type PackageVersions = Record<string, string>;

const PATH_FIELD = /"(?:path|source_path)":"(\[project\]\/[^"]*)"/g;
const LAYOUT = /\/app\/layout\.(?:tsx|ts|jsx|js)$/;

/** Sidecar file next to an export: `base.jsonl` → `base.jsonl.versions.json`. */
export const versionsFileFor = (exportFile: string) => `${exportFile}.versions.json`;

/**
 * Reads the version of every installed package an export mentions, from `<project root>/<package folder>/package.json`.
 * The project root is `appDir` minus the app's place under `[project]/` (monorepos: e.g. `apps/web/`). pnpm folders
 * are skipped: their paths already carry the version. Unreadable package.json files are skipped too.
 */
export function collectPackageVersions(exportBytes: Uint8Array, appDir: string): PackageVersions {
  const roots = new Set<string>();
  const layouts: string[] = [];
  for (const line of bufferLines(exportBytes)) {
    if (!line.includes('[project]/')) continue;
    for (const m of line.matchAll(PATH_FIELD)) {
      const p = m[1] as string;
      if (p.includes('/node_modules/')) {
        const root = packageRoot(p);
        if (root && !root.includes('/.pnpm/') && !root.startsWith('node_modules/.pnpm/')) roots.add(root);
      } else if (LAYOUT.test(p)) layouts.push(p);
    }
  }
  const appRoot = detectAppRoot(layouts);
  const projectRoot = path.resolve(appDir, ...appRoot.split('/').filter(Boolean).map(() => '..'));
  const out: PackageVersions = {};
  for (const root of [...roots].sort()) {
    try {
      const { version } = JSON.parse(fs.readFileSync(path.join(projectRoot, root, 'package.json'), 'utf8')) as { version?: unknown };
      if (typeof version === 'string' && version) out[root] = version;
    } catch {
      // not installed here (or unreadable): leave it unversioned
    }
  }
  return out;
}

/** Writes the sidecar for an export. Best-effort: versions are extra detail, never a reason to fail a run. */
export function writePackageVersions(exportFile: string, versions: PackageVersions): void {
  try {
    fs.writeFileSync(versionsFileFor(exportFile), JSON.stringify(versions));
  } catch {
    // best-effort
  }
}

/** Reads an export's sidecar; undefined when there is none (older captures, or exports saved by hand). */
export function readPackageVersions(exportFile: string): PackageVersions | undefined {
  try {
    const v = JSON.parse(fs.readFileSync(versionsFileFor(exportFile), 'utf8')) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as PackageVersions) : undefined;
  } catch {
    return undefined;
  }
}
