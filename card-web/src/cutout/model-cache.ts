/** 为模型分片与双档蒙版提供IndexedDB缓存，按真实下载字节汇报进度。 */
export type CutoutTier = 'quick' | 'precise';
export type CutoutDevice = 'cpu' | 'gpu';
export type CutoutModel = 'isnet_quint8' | 'isnet_fp16';

export const CUTOUT_MODELS: Record<CutoutTier, CutoutModel> = {
  quick: 'isnet_fp16',
  precise: 'isnet_fp16',
};

export const RECOVERY_MODEL: CutoutModel = 'isnet_quint8';

interface ResourceEntry {
  size: number;
  chunks: Array<{ name: string; hash: string; offsets: [number, number] }>;
}

export const MODEL_PUBLIC_PATH = new URL(
  import.meta.env.BASE_URL + 'imgly/@imgly/background-removal-data/1.7.0/dist/',
  self.location.origin,
).href;
const nativeFetch = globalThis.fetch.bind(globalThis);
let databasePromise: Promise<IDBDatabase> | undefined;
const memory = new Map<string, Blob>();
const downloads = new Map<string, Promise<Blob>>();
let installed = false;

/** 打开资源和结果数据库。
 * @returns 已打开的数据库。
 * 副作用：按需创建IndexedDB仓库。
 */
function openDatabase(): Promise<IDBDatabase> {
  databasePromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('anime-card-model-cache', 2);
    request.onupgradeneeded = () => {
      for (const [name, keyPath] of [['resources', 'url'], ['masks', 'key']]) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, {keyPath});
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
  return databasePromise;
}

/** 读取持久化Blob，数据库不可用时使用内存。
 * @param store 资源或蒙版仓库。
 * @param key 完整URL或结果键。
 * @returns 命中的Blob。
 * 副作用：读取IndexedDB。
 */
export async function readCachedBlob(store: 'resources' | 'masks', key: string): Promise<Blob | undefined> {
  const memoryKey = store + ':' + key;
  if (memory.has(memoryKey)) return memory.get(memoryKey);
  try {
    const database = await openDatabase();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const request = database.transaction(store).objectStore(store).get(key);
      request.onsuccess = () => resolve((request.result as { blob?: Blob } | undefined)?.blob);
      request.onerror = () => reject(request.error);
    });
    if (blob && store === 'resources') memory.set(memoryKey, blob);
    return blob;
  } catch {
    return undefined;
  }
}

/** 保存经过校验的资源或结果。
 * @param store 目标仓库。
 * @param key 完整URL或结果键。
 * @param blob 缓存内容。
 * @returns 保存结束。
 * 副作用：写入IndexedDB，配额失败时保留内存副本。
 */
export async function saveCachedBlob(store: 'resources' | 'masks', key: string, blob: Blob): Promise<void> {
  if (store === 'resources') memory.set(store + ':' + key, blob);
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(store, 'readwrite');
      transaction.objectStore(store).put(store === 'resources' ? {url: key, blob} : {key, blob});
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch {
    memory.set(store + ':' + key, blob);
  }
}

/** 下载并校验一个模型分片，用ReadableStream累计实际接收字节。
 * @param url 分片地址。
 * @param size 索引中的字节数。
 * @param hash 索引中的SHA-256。
 * @param received 当前资源已收到的字节数回调。
 * @returns 完整分片。
 * 副作用：本地静态资源请求、完整性校验和缓存写入。
 */
async function downloadChunk(
  url: string, size: number, hash: string, received: (bytes: number) => void,
): Promise<Blob> {
  const cached = await readCachedBlob('resources', url);
  if (cached?.size === size) {
    received(size);
    return cached;
  }
  let pending = downloads.get(url);
  if (!pending) {
    pending = (async () => {
      const response = await nativeFetch(url);
      if (!response.ok || !response.body) throw new Error('模型资源读取失败：' + response.status);
      const reader = response.body.getReader();
      const parts: ArrayBuffer[] = [];
      let bytes = 0;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        parts.push(part.value.slice().buffer);
        bytes += part.value.byteLength;
        received(bytes);
      }
      const blob = new Blob(parts);
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      const actual = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
      if (blob.size !== size || actual !== hash) throw new Error('模型分片完整性校验失败');
      await saveCachedBlob('resources', url, blob);
      return blob;
    })();
    downloads.set(url, pending);
    void pending.finally(() => downloads.delete(url)).catch(() => undefined);
  }
  const blob = await pending;
  received(blob.size);
  return blob;
}

/** 预取指定设备、精度需要的模型和WASM，进度来自分片实际字节。
 * @param device 运行设备。
 * @param progress 真实已完成字节与总字节回调。
 * @param model 本轮实际使用的模型精度。
 * @returns 所有资源已校验并缓存。
 * 副作用：静态资源请求及IndexedDB写入，不调用库的进度回调。
 */
export async function prepareModelResources(
  device: CutoutDevice, progress: (loaded: number, total: number) => void,
  model: CutoutModel = 'isnet_quint8',
): Promise<void> {
  const manifestUrl = new URL('resources.json', MODEL_PUBLIC_PATH).href;
  let manifestBlob = await readCachedBlob('resources', manifestUrl);
  if (!manifestBlob) {
    const response = await nativeFetch(manifestUrl);
    if (!response.ok) throw new Error('模型资源索引不可用，请检查本地imgly资源');
    manifestBlob = await response.blob();
    await saveCachedBlob('resources', manifestUrl, manifestBlob);
  }
  const manifest = JSON.parse(await manifestBlob.text()) as Record<string, ResourceEntry>;
  const runtime = '/onnxruntime-web/ort-wasm-simd-threaded' + (device === 'gpu' ? '.jsep' : '');
  // 索引可能来自升级前的持久化缓存；缺少新模型时重新读取同源完整索引。
  if (!manifest['/models/' + model]) {
    const updatedUrl = new URL(manifestUrl);
    // 发布目录保留同一库版本；查询版本绕过旧resources.json的一年immutable缓存。
    updatedUrl.searchParams.set('models', 'fp16-quint8-v1');
    const response = await nativeFetch(updatedUrl.href, {cache: 'reload'});
    if (!response.ok) throw new Error('模型资源索引更新失败');
    const updated = await response.blob();
    Object.assign(manifest, JSON.parse(await updated.text()) as Record<string, ResourceEntry>);
    await saveCachedBlob('resources', manifestUrl, updated);
  }
  const entries = ['/models/' + model, runtime + '.wasm', runtime + '.mjs'].map(key => {
    const entry = manifest[key];
    if (!entry) throw new Error('模型索引缺少资源：' + key);
    return entry;
  });
  const chunks = entries.flatMap(entry => entry.chunks);
  const total = entries.reduce((sum, entry) => sum + entry.size, 0);
  const loaded = new Map<string, number>();
  progress(0, total);
  // 分片并发受限，避免下载占用全部连接或产生过多临时内存。
  let cursor = 0;
  await Promise.all(Array.from({length: Math.min(3, chunks.length)}, async () => {
    while (cursor < chunks.length) {
      const chunk = chunks[cursor++];
      await downloadChunk(new URL(chunk.name, MODEL_PUBLIC_PATH).href,
        chunk.offsets[1] - chunk.offsets[0], chunk.hash, bytes => {
          loaded.set(chunk.name, bytes);
          progress([...loaded.values()].reduce((sum, value) => sum + value, 0), total);
        });
    }
  }));
}

/** 让IMG.LY读取已预取的资源，避免再次网络下载。
 * @returns 无返回值。
 * 副作用：仅代理本项目imgly路径的GET请求。
 */
export function installModelCacheFetch(): void {
  if (installed) return;
  installed = true;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input), self.location.href).href;
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.startsWith(MODEL_PUBLIC_PATH) && method === 'GET') {
      const blob = await readCachedBlob('resources', url);
      if (blob) return new Response(blob, {headers: {'Content-Length': String(blob.size)}});
    }
    return nativeFetch(input, init);
  };
}
