import { lstat, readFile, writeFile, mkdir, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, sep, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = 'hocpkg-info.json';
const entryLimit = 256 * 1024 * 1024;

export function checkPath(path) {
  if (path.length > 240 || path.split('/').some(s => !/^[a-z0-9](?:[a-z0-9_.-]*[a-z0-9])?$/i.test(s)
    || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))) throw Error('非法路径 ' + path);
  return path;
}

async function source(file, zip) {
  const stat = await lstat(file);
  if (stat.isDirectory()) {
    const base = await realpath(file);
    return { read: async path => {
      const target = await realpath(join(base, checkPath(path)));
      if (!target.startsWith(base + sep) || (await lstat(target)).size > entryLimit) throw Error(path);
      return readFile(target);
    }};
  }
  if (!stat.isFile() || stat.size > 512 * 1024 * 1024 || !/\.hocpkg$/i.test(file)) throw Error(file);
  const reader = new zip.ZipReader(new zip.Uint8ArrayReader(await readFile(file)), {useWebWorkers:false});
  const files = new Map();
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      const path = checkPath(entry.filename);
      if (files.has(path) || files.size >= 4097 || entry.encrypted || entry.uncompressedSize > entryLimit) throw Error(path);
      files.set(path,entry);
    }
    return { close: () => reader.close(), read: async path => {
      const entry = files.get(checkPath(path));
      if (!entry) throw Error('缺少 ' + path);
      let length = 0;
      const chunks = [];
      await entry.getData(new WritableStream({write(bytes) {
        length += bytes.length;
        if (length > entry.uncompressedSize) throw Error(path);
        chunks.push(Buffer.from(bytes));
      }}), {checkSignature:true});
      return Buffer.concat(chunks);
    }};
  } catch (error) { await reader.close(); throw error; }
}

export async function embed(root, mods, onlyMods = false) {
  const require = createRequire(join(root,'package.json'));
  const zip = require('@zip.js/zip.js');
  const { createServer } = await import(pathToFileURL(join(root,'node_modules/vite/dist/node/index.js')));
  const server = await createServer({root,configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}});
  try {
    const schema = await server.ssrLoadModule('/src/content/packages/schema.ts');
    const base = join(root,'public/characters');
    const indexFile = join(base,'packages.json');
    const index = JSON.parse(await readFile(indexFile));
    schema.BuiltinPackageIndexSchema.parse(index);
    if (onlyMods) {
      index.packages = [];
      delete index.defaultEnabled;
    }
    for (const entry of index.packages) {
      const path = join(base,checkPath(entry.manifest));
      const builtin = JSON.parse(await readFile(path));
      for (const f of builtin.files) {
        const target = join(dirname(path),checkPath(f.path));
        const body = await readFile(target);
        if (digest(body) === f.sha256) continue;
        const normalized = Buffer.from(body.toString('utf8').replaceAll('\r\n','\n'));
        if (digest(normalized) !== f.sha256) throw Error('Core 摘要不符 ' + f.path);
        await writeFile(target,normalized);
      }
    }
    const ids = new Set(index.packages.map(p => p.packageId));
    let total = 0;
    for (const [i,file] of mods.entries()) {
      console.log('校验', file);
      const input = await source(file, zip);
      try {
        const data = await input.read(manifest);
        if (data.length > 8*1024*1024) throw Error(manifest);
        const pkg = schema.HocpkgManifestSchema.parse(JSON.parse(data));
        const {authorId,packageName,version} = pkg.identity;
        const packageId = authorId + '/' + packageName;
        if (ids.has(packageId)) throw Error('重复模组 ' + packageId);
        ids.add(packageId);
        const folder = 'addon-' + i;
        const out = join(base,folder);
        await mkdir(out);
        await writeFile(join(out,manifest),data);
        const paths = new Set([manifest]);
        let bytes = 0;
        for (const item of pkg.files) {
          const path = checkPath(item.path);
          total += item.bytes;
          if (total > 1536*1024*1024 || paths.has(path.toLowerCase())) throw Error(path);
          paths.add(path.toLowerCase());
          const body = await input.read(path);
          if (body.length !== item.bytes || digest(body) !== item.sha256) throw Error('摘要或长度不符 ' + path);
          if (item.mediaType === 'application/json') JSON.parse(body);
          const target = join(out,path);
          await mkdir(dirname(target),{recursive:true});
          await writeFile(target,body);
          bytes += body.length;
        }
        index.packages.push({manifest:folder+'/'+manifest,packageId,version,bytes,contentDigest:digest(data)});
        index.defaultEnabled?.push(packageId);
        console.log(packageId,version,bytes);
      } finally { await input.close?.(); }
    }
    delete index.releaseDigest;
    schema.BuiltinPackageIndexSchema.parse(index);
    await writeFile(indexFile,JSON.stringify(index));
  } finally { await server.close(); }
}
