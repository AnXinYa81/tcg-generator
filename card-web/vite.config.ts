/** 配置 Vite 开发服务器与 Vue 单文件组件插件。 */
import {defineConfig} from 'vite';
import vue from '@vitejs/plugin-vue';

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** 返回 Vue 项目的 Vite 配置。
 * @returns Vite 配置对象。
 * @副作用 无。
 */
export default defineConfig({
  cacheDir: '.tmp/vite-cache',
  plugins: [vue()],
  // 仅开发服务器预打包代码，避免首次Worker动态导入触发整页重载；不预载浏览器模型。
  optimizeDeps: {include: ['@imgly/background-removal', 'onnxruntime-web']},
  server: {
    headers: isolationHeaders,
    watch: {
      ignored: ['**/.tmp/**'],
    },
  },
  worker: {
    format: 'es',
  },
  preview: {headers: isolationHeaders},
});
