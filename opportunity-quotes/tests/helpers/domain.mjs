import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadDomain(entry = 'src/domain/quote.ts') {
  const root = await mkdtemp(resolve(tmpdir(), 'quote-domain-'));
  try {
    const outfile = resolve(root, 'domain.mjs');
    await build({ entryPoints: [entry], bundle: true, outfile, format: 'esm', platform: 'node', nodePaths: [resolve('node_modules')] });
    return await import(pathToFileURL(outfile).href);
  } finally { await rm(root, { recursive: true, force: true }); }
}
