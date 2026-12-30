# 媒体格式转换器（Media Converter）

一个**纯前端、单文件**的网页小工具：浏览器里直接选图片/视频 → 读取相机 EXIF 参数 → 加相机品牌水印边框 → 导出成指定图片/视频格式。所有处理都在本机浏览器完成，**不上传服务器**。

## 功能

- **上传/拖拽**：图片 jpg / png / webp / bmp / gif / tiff，视频 mp4 / webm / mov / mkv / avi
- **读取相机 EXIF**：品牌/型号、拍摄时间、快门、光圈、ISO、焦距、闪光灯、白平衡、像素尺寸、方向、GPS
- **相机品牌水印边框**：按 EXIF 自动识别品牌（LEICA / Canon / Nikon / SONY / FUJIFILM / HASSELBLAD / iPhone / PENTAX / LUMIX / OLYMPUS / Xiaomi / HUAWEI / SAMSUNG / 其他），也可手动选择；白底边框 + 底部品牌字样、型号、参数、时间
- **输出格式**：图片 PNG / JPEG / WebP / BMP；视频 WebM / MP4（H.264，Chrome/Edge）
- 支持批量、单张/全部转换，转换完直接下载

## 文件

- `index.html` — 整个应用（HTML + CSS + JS 单文件，无外部依赖）
- `README.md` — 本说明
- `LICENSE` — MIT

## 本地打开

直接双击 `index.html` 用 Chrome/Edge 打开即可。

## 发布到 GitHub Pages

1. 在 GitHub 上新建仓库（Public），名称如 `media-converter`
2. 把本目录的全部文件上传到仓库（网页 “uploading an existing file” 或下面命令行）
3. 仓库 **Settings → Pages → Build and deployment**：
   - Source 选 **Deploy from a branch**
   - Branch 选 `main`，目录选 `/(root)` → Save
4. 等 1~2 分钟，访问：`https://<你的用户名>.github.io/media-converter/`

命令行方式：

```bash
cd media-converter-site
git init
git add .
git commit -m "media converter page"
git branch -M main
git remote add origin https://github.com/<你的用户名>/media-converter.git
git push -u origin main
```

（推送时密码位置填 GitHub 的 Personal Access Token）

## 其他部署方式

- **Netlify / Vercel / Cloudflare Pages**：把本文件夹拖进去，或连接 GitHub 仓库，无需构建命令，输出目录填 `/`
- 任何静态文件服务器：把 `index.html` 放到网站根目录即可
