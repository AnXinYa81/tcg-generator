/** 按官方资源索引准备两种精度模型和CPU/GPU运行时分片，校验后保存到本地静态目录。 */
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const base = new URL('../', import.meta.url);
const target = new URL('public/imgly/@imgly/background-removal-data/1.7.0/dist/', base);
const remote = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/';
const existingManifest = await readFile(new URL('resources.json', target), 'utf8').catch(() => undefined);
const existing = existingManifest ? JSON.parse(existingManifest) : undefined;
const manifest = existing?.['/models/isnet_fp16'] ? existing : await fetch(remote + 'resources.json').then(response => {
  if (!response.ok) throw new Error('资源索引下载失败：' + response.status);
  return response.json();
});
const keys = [
  '/models/isnet_quint8',
  '/models/isnet_fp16',
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
];
const selected = Object.fromEntries(keys.map(key => [key, manifest[key]]));
const chunks = [...new Map(Object.values(selected).flatMap(entry => entry.chunks).map(chunk => [chunk.name, chunk])).values()];
await mkdir(target, {recursive: true});
let cursor = 0;
let downloaded = 0;
let completed = 0;
await Promise.all(Array.from({length: 3}, async () => {
  while (cursor < chunks.length) {
    const chunk = chunks[cursor++];
    const destination = new URL(chunk.name, target);
    let data = await readFile(destination).catch(() => undefined);
    if (!data || createHash('sha256').update(data).digest('hex') !== chunk.hash) {
      const response = await fetch(new URL(chunk.name, remote), {signal: AbortSignal.timeout(180000)});
      if (!response.ok) throw new Error('资源下载失败：' + response.status + ' ' + chunk.name);
      data = Buffer.from(await response.arrayBuffer());
      if (data.length !== chunk.offsets[1] - chunk.offsets[0] ||
        createHash('sha256').update(data).digest('hex') !== chunk.hash) {
        throw new Error('资源完整性校验失败：' + chunk.name);
      }
      await writeFile(destination, data);
    }
    downloaded += data.length;
    process.stdout.write('资源校验完成 ' + (++completed) + '/' + chunks.length + '，累计 ' + downloaded + ' 字节\n');
  }
}));
await writeFile(new URL('resources.json', target), JSON.stringify(selected, null, 2).replace(/\n/g, '\r\n') + '\r\n');
process.stdout.write(JSON.stringify({files: chunks.length + 1, bytes: downloaded, directory: target.pathname}) + '\n');
