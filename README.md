# 媒体格式转换器（Media Converter）

一个**纯前端 + 可选 Node 图片库后端**的网页工具：浏览器里选图片/视频 → 读取相机 EXIF → 加相机品牌水印边框 → 导出指定格式；还能新建私人图片库，分享链接 + 密码给别人查看下载。转换功能全部在本机浏览器完成。

## 页面

- `index.html` 首页：上传/转换
- `library.html` 图片库：新建、上传、分享、密码访问
- `guide.html` 使用指南 · `brands.html` 边框样式 · `formats.html` 格式支持 · `about.html` 关于 · `changelog.html` 更新日志
- `style.css` / `app.js` 公共资源

## 图片库（需要 Node 后端）

```
cd media-converter-site
node server.js          # 默认 8080，可用环境变量 PORT 修改
# 浏览器打开 http://localhost:8080/library.html
```

- 数据保存在 `data/` 目录（每个库一个文件夹：`meta.json` + 图片文件）
- 密码用盐值 SHA-256 保存；访问用一次性 token（2 小时有效）
- 部署到有 Node.js 的服务器 / 容器即可公网访问；GitHub Pages 是纯静态托管，图库页会提示需要后端

## 发布到 GitHub Pages

仓库已配置 Pages（main 分支 / 根目录）。推送后 1~2 分钟自动生效：`https://<用户名>.github.io/media-converter/`

## 技术

- 无第三方依赖；EXIF 解析器自写；BMP 编码器自写；视频转码用 MediaRecorder
- 许可：MIT
