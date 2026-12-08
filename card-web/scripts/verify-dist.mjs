/** 校验可部署静态产物、Pages单文件上限与同源模型完整性，不请求网络。 */
import {readFile, readdir, stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

const root = new URL('../dist/', import.meta.url);
const files = [];

/** 递归收集构建目录中的文件。 */
async function collect(directory) {
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    if (entry.isDirectory()) await collect(url);
    else files.push({url, bytes: (await stat(url)).size});
  }
}

await collect(root);
for (const file of files) {
  if (file.bytes > 25 * 1024 * 1024) throw new Error('超过Pages单文件25MiB：' + file.url.pathname);
}
if (files.length > 20_000) throw new Error('超过Pages免费计划文件数量');
await readFile(new URL('index.html', root));
const headers = await readFile(new URL('_headers', root), 'utf8');
for (const header of ['Cross-Origin-Opener-Policy: same-origin', 'Cross-Origin-Embedder-Policy: require-corp']) {
  if (!headers.includes(header)) throw new Error('缺少隔离响应头：' + header);
}
const modelRoot = new URL('imgly/@imgly/background-removal-data/1.7.0/dist/', root);
const manifest = JSON.parse(await readFile(new URL('resources.json', modelRoot), 'utf8'));
const required = ['/models/isnet_quint8', '/models/isnet_fp16', '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs', '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs'];
for (const key of required) {
  const entry = manifest[key];
  if (!entry?.chunks?.length) throw new Error('模型索引缺失：' + key);
  let bytes = 0;
  for (const chunk of entry.chunks) {
    const data = await readFile(new URL(chunk.name, modelRoot));
    if (data.length !== chunk.offsets[1] - chunk.offsets[0]
      || createHash('sha256').update(data).digest('hex') !== chunk.hash) {
      throw new Error('模型分片校验失败：' + chunk.name);
    }
    bytes += data.length;
  }
  if (bytes !== entry.size) throw new Error('模型资源总长不符：' + key);
}
const application = files.filter(file => /\.(?:js|css|html)$/.test(file.url.pathname));
let gzipBytes = 0;
for (const file of application) gzipBytes += gzipSync(await readFile(file.url)).length;
const largest = files.reduce((a, b) => a.bytes > b.bytes ? a : b);
process.stdout.write(JSON.stringify({
  files: files.length, totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
  largest: {path: largest.url.pathname.split('/dist/').at(-1), bytes: largest.bytes},
  allCodeGzipBytes: gzipBytes, modelEntries: required.length, status: 'passed',
}, null, 2) + '\n');
