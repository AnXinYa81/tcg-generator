# 星藏 · 收藏卡工坊

在浏览器里把喜欢的角色图片做成收藏卡。可调整卡面样式、背景和光泽，并导出 PNG。人物图片在浏览器本地处理，不会上传到应用服务器。

## 功能

- 上传、拖入或粘贴 JPG、PNG、WebP 人物图片，自动抠图并手动修整边缘。
- 选择卡面主题，编辑名称、副标题、稀有度和编号。
- 调整背景、全息光泽、金边、浮雕和人物位置。
- 拖动卡片查看光泽与层次效果。
- 导出四种规格的 PNG，或复制分享链接。分享链接只保存卡片参数，不包含图片。

## 技术栈

Vue 3、TypeScript、Vite、Pinia 和 Canvas 2D。图片抠图使用 `@imgly/background-removal` 与 ONNX Runtime Web，默认在浏览器中以
CPU 运行。项目没有后端服务。

## 本地运行

需要 Node.js 24 和 pnpm 11.25.0。首次使用时先安装固定版本的 pnpm，然后克隆仓库并进入主站目录：

```sh
git clone https://github.com/OWNER/REPOSITORY.git anime-card
cd anime-card/card-web
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm prepare:models
pnpm dev
```

将克隆命令中的 `OWNER/REPOSITORY` 替换成 GitHub 仓库地址。浏览器打开终端显示的本地地址。

首次运行 `pnpm prepare:models` 需要联网下载约160 MiB的抠图模型和运行时资源；脚本会校验下载文件。后续运行可复用本地文件。只启动开发服务器时，模型资源未准备完成前，自动抠图无法使用。

## 构建与预览

```sh
pnpm typecheck
pnpm build
pnpm verify:dist
pnpm preview
```

准备模型后再构建。构建产物位于 `dist/`，其中包含模型资源；`verify:dist` 会检查资源和响应头配置。

## Cloudflare Pages

- Root directory：`card-web`
- Build command：`pnpm install --frozen-lockfile && pnpm prepare:models && pnpm build && pnpm verify:dist`
- Build output directory：`dist`
- 环境变量：`NODE_VERSION=24`、`PNPM_VERSION=11.25.0`

## 许可与素材

本仓库未声明项目整体许可证。第三方依赖和示例图片分别受其自身许可或版权约束；公开分发前请确认使用权限。
