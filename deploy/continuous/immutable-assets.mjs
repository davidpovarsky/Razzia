import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function assetUrlPrefix(value) {
  if (!value.startsWith('/') || value.includes('//')) {
    throw new Error(`Expected an absolute asset URL prefix, received ${value}`);
  }
  const parts = value.split('/').filter(Boolean);
  if (parts.some((part) => !/^[A-Za-z0-9._~-]+$/.test(part) || part === '.' || part === '..')) {
    throw new Error(`Invalid asset URL prefix ${value}`);
  }
  return parts.length === 0 ? '' : `/${parts.join('/')}`;
}

async function fileDigest(filename) {
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw new Error(`Asset must be a regular file ${filename}`);
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      hash.update(chunk);
    }
    const after = await handle.stat({ bigint: true });
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      throw new Error(`Asset changed while reading ${filename}`);
    }
    return hash.digest('hex');
  } finally {
    await handle.close();
  }
}

async function collect(directory, url, manifest) {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((first, second) => first.name.localeCompare(second.name, 'en'));
  for (const entry of entries) {
    const filename = path.join(directory, entry.name);
    const assetUrl = `${url}/${encodeURIComponent(entry.name)}`;
    if (entry.isDirectory()) {
      const checked = await lstat(filename);
      if (!checked.isDirectory()) throw new Error(`Asset directory changed ${filename}`);
      await collect(filename, assetUrl, manifest);
    } else {
      if (!entry.isFile()) throw new Error(`Unsupported asset entry ${filename}`);
      const digest = await fileDigest(filename);
      const existing = manifest.get(assetUrl);
      if (existing && existing !== digest) throw new Error(`Conflicting asset URL ${assetUrl}`);
      manifest.set(assetUrl, digest);
    }
  }
}

export async function buildAssetManifest(mounts) {
  if (mounts.length === 0) throw new Error('At least one asset mount is required');
  const manifest = new Map();
  for (const { prefix, directory } of mounts) {
    const resolved = path.resolve(directory);
    if (resolved !== await realpath(resolved) || !(await lstat(resolved)).isDirectory()) {
      throw new Error(`Asset mount must be a real directory ${resolved}`);
    }
    await collect(resolved, assetUrlPrefix(prefix), manifest);
  }
  if (manifest.size === 0) throw new Error('No assets found in build output');
  return Object.fromEntries([...manifest].sort(([first], [second]) => first.localeCompare(second, 'en')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const mounts = process.argv.slice(2).map((argument) => {
      const separator = argument.indexOf('=');
      if (separator < 1 || separator === argument.length - 1) {
        throw new Error('Use /asset-prefix=/absolute/build-directory for each mount');
      }
      return { prefix: argument.slice(0, separator), directory: argument.slice(separator + 1) };
    });
    const manifest = await buildAssetManifest(mounts);
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
