// media:// scheme: allowlisted opaque URLs, hand-written Range/206 handler with CORS (RESEARCH §7.1, SPEC §11).
import { protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { getPaths, isSafeId, resolveInside } from './paths.ts';

/** Must run before app ready, once, with every privileged scheme. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
  ]);
}

export interface MediaResolver {
  originalPath(assetId: string): string | null;
  previewPath(assetId: string): string | null;
  stretchedPath(assetId: string, key: string): string | null;
  projectDir(projectId: string): string;
}

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm',
  avi: 'video/x-msvideo', mts: 'video/mp2t', m2ts: 'video/mp2t', '3gp': 'video/3gpp',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif',
  json: 'application/json', bin: 'application/octet-stream', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
};

const plain = (status: number, text: string, extra: Record<string, string> = {}) =>
  new Response(text, { status, headers: { ...CORS, 'Content-Type': 'text/plain', ...extra } });

/** Serve `file` honouring a single `Range` header. Exported for tests. */
export async function serveFile(file: string, req: Request): Promise<Response> {
  let size: number;
  try {
    const st = await fs.promises.stat(file);
    if (!st.isFile()) return plain(404, 'not found');
    size = st.size;
  } catch {
    return plain(404, 'not found');
  }
  const type = MIME[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';
  const base = { ...CORS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  const head = req.method === 'HEAD';
  const range = req.headers.get('range');
  const body = (start: number, end: number) =>
    head || size === 0 ? null : (Readable.toWeb(fs.createReadStream(file, { start, end })) as unknown as ReadableStream);
  if (!range) {
    return new Response(body(0, Math.max(0, size - 1)), { status: 200, headers: { ...base, 'Content-Length': String(size) } });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const unsatisfiable = () => new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
  if (!m || (m[1] === '' && m[2] === '')) return unsatisfiable();
  let start: number;
  let end: number;
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  if (start >= size || start > end) return unsatisfiable();
  return new Response(body(start, end), {
    status: 206,
    headers: { ...base, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` },
  });
}

/** Map a media:// URL to a file on disk (null = forbidden). Pure apart from the resolver. */
export function resolveMediaUrl(url: string, r: MediaResolver): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  // Reject traversal before URL normalisation hides it.
  const rawPath = url.replace(/^media:\/\/[^/]*/i, '').split(/[?#]/)[0];
  if (/(^|\/)\.\.?(\/|$)|%2e%2e|%2f|%5c|\\/i.test(rawPath)) return null;
  const parts = u.pathname.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const host = u.hostname.toLowerCase();
  if (host === 'asset') {
    const [id, variant, key] = parts;
    if (!isSafeId(id)) return null;
    if (variant === 'original' && parts.length === 2) return r.originalPath(id);
    if (variant === 'preview' && parts.length === 2) return r.previewPath(id);
    if (variant === 'stretched' && parts.length === 3 && key) return r.stretchedPath(id, key);
    return null;
  }
  if (host === 'cache') {
    const [fp, file] = parts;
    if (parts.length !== 2 || !/^[0-9a-f]{40}$/.test(fp ?? '') || !/^[\w.-]+$/.test(file ?? '') || file.startsWith('.')) return null;
    return resolveInside(path.join(getPaths().mediaCache, fp), file);
  }
  if (host === 'project') {
    const [id, ...rest] = parts;
    if (!isSafeId(id) || !rest.length) return null;
    if (rest.some((s) => s.startsWith('.') || s.includes('/') || s.includes('\\'))) return null;
    return resolveInside(r.projectDir(id), rest.join('/'));
  }
  return null;
}

export function registerMediaProtocol(r: MediaResolver): void {
  protocol.handle('media', async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'method not allowed');
    const file = resolveMediaUrl(req.url, r);
    if (!file) return plain(403, 'forbidden');
    return serveFile(file, req);
  });
}
