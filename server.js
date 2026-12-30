#!/usr/bin/env node
/*
 * 媒体格式转换器 —— 图片库后端（零依赖，Node.js 原生 http）
 * 运行：node server.js   （默认 8080，可用环境变量 PORT 修改）
 * 数据保存在同目录 data/ 下。
 *
 * API：
 *   POST   /api/gallery                     {name, password}      新建图片库
 *   POST   /api/gallery/:id/open            {password}            校验密码，返回 token
 *   GET    /api/gallery/:id/list?token=     图片列表
 *   POST   /api/gallery/:id/upload?token=   {files:[{name,type,data(b64)}]} 上传图片
 *   GET    /api/gallery/:id/image/:imgId?token=&download=1   查看/下载图片
 *   DELETE /api/gallery/:id/image/:imgId?token=             删除图片
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const MAX_BODY = 64 * 1024 * 1024;      // 单次请求最大 64MB
const MAX_FILE = 20 * 1024 * 1024;      // 单张图片最大 20MB
const SESSION_TTL = 2 * 60 * 60 * 1000; // token 有效期 2 小时

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const sessions = new Map(); // token -> { gid, exp }

function json(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(s),
    'Cache-Control': 'no-store'
  });
  res.end(s);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('请求太大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readJson(req) {
  return readBody(req).then((b) => {
    if (!b.length) return {};
    try { return JSON.parse(b.toString('utf8')); }
    catch (e) { throw new Error('JSON 格式错误'); }
  });
}

function hashPwd(salt, pwd) {
  return crypto.createHash('sha256').update(salt + ':' + pwd).digest('hex');
}

function galleryDir(id) { return path.join(DATA_DIR, id); }
function metaPath(id) { return path.join(galleryDir(id), 'meta.json'); }

function loadMeta(id) {
  try { return JSON.parse(fs.readFileSync(metaPath(id), 'utf8')); }
  catch (e) { return null; }
}
function saveMeta(id, m) {
  fs.writeFileSync(metaPath(id), JSON.stringify(m, null, 2));
}

function tokenOk(id, token) {
  const s = sessions.get(token);
  if (!s) return false;
  if (s.gid !== id) return false;
  if (s.exp < Date.now()) { sessions.delete(token); return false; }
  return true;
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end('forbidden'); return; }
  const base = path.basename(file);
  if (base === 'server.js' || file.startsWith(DATA_DIR)) { res.writeHead(404); res.end('not found'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('404 Not Found'); return; }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
    });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const pathname = u.pathname;
  const method = req.method || 'GET';

  try {
    // ---------- API ----------
    if (pathname.startsWith('/api/')) {
      // 新建图片库
      if (method === 'POST' && pathname === '/api/gallery') {
        readJson(req).then((body) => {
          const name = String(body.name || '').trim();
          const password = String(body.password || '');
          if (!name) return json(res, 400, { error: '缺少库名称' });
          if (password.length < 4) return json(res, 400, { error: '密码至少 4 位' });
          const id = crypto.randomBytes(4).toString('hex');
          const salt = crypto.randomBytes(8).toString('hex');
          fs.mkdirSync(galleryDir(id), { recursive: true });
          saveMeta(id, {
            id, name,
            salt,
            passwordHash: hashPwd(salt, password),
            created: Date.now(),
            images: []
          });
          return json(res, 200, { id, name });
        }).catch((e) => json(res, 400, { error: e.message }));
        return;
      }

      const mOpen = pathname.match(/^\/api\/gallery\/([A-Za-z0-9_\-]+)\/open$/);
      if (method === 'POST' && mOpen) {
        readJson(req).then((body) => {
          const id = mOpen[1];
          const meta = loadMeta(id);
          if (!meta) return json(res, 404, { error: '图片库不存在' });
          const pwd = String(body.password || '');
          if (hashPwd(meta.salt, pwd) !== meta.passwordHash) return json(res, 403, { error: '密码错误' });
          const token = crypto.randomUUID();
          sessions.set(token, { gid: id, exp: Date.now() + SESSION_TTL });
          return json(res, 200, { token, name: meta.name });
        }).catch((e) => json(res, 400, { error: e.message }));
        return;
      }

      const mList = pathname.match(/^\/api\/gallery\/([A-Za-z0-9_\-]+)\/list$/);
      if (method === 'GET' && mList) {
        const id = mList[1];
        if (!tokenOk(id, u.searchParams.get('token') || '')) return json(res, 403, { error: '未授权或登录已过期' });
        const meta = loadMeta(id);
        if (!meta) return json(res, 404, { error: '图片库不存在' });
        return json(res, 200, { name: meta.name, images: meta.images });
      }

      const mUp = pathname.match(/^\/api\/gallery\/([A-Za-z0-9_\-]+)\/upload$/);
      if (method === 'POST' && mUp) {
        const id = mUp[1];
        if (!tokenOk(id, u.searchParams.get('token') || '')) return json(res, 403, { error: '未授权或登录已过期' });
        const meta = loadMeta(id);
        if (!meta) return json(res, 404, { error: '图片库不存在' });
        readJson(req).then((body) => {
          const files = Array.isArray(body.files) ? body.files : [];
          if (!files.length) return json(res, 400, { error: '没有文件' });
          const saved = [];
          for (const f of files) {
            const name = String(f.name || 'image.jpg');
            const type = String(f.type || 'image/jpeg');
            let buf;
            try { buf = Buffer.from(String(f.data || ''), 'base64'); }
            catch (e) { return json(res, 400, { error: '文件数据错误' }); }
            if (!buf || !buf.length) return json(res, 400, { error: '文件为空' });
            if (buf.length > MAX_FILE) return json(res, 400, { error: '单张图片不能超过 20MB' });
            const imgId = crypto.randomBytes(6).toString('hex');
            const ext = (path.extname(name) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
            fs.writeFileSync(path.join(galleryDir(id), imgId + ext), buf);
            const item = { id: imgId, name, type, ext, size: buf.length, ts: Date.now() };
            meta.images.push(item);
            saved.push(item);
          }
          saveMeta(id, meta);
          return json(res, 200, { images: meta.images, saved: saved.length });
        }).catch((e) => json(res, 400, { error: e.message }));
        return;
      }

      const mImg = pathname.match(/^\/api\/gallery\/([A-Za-z0-9_\-]+)\/image\/([A-Za-z0-9_\-]+)$/);
      if (mImg) {
        const id = mImg[1], imgId = mImg[2];
        if (!tokenOk(id, u.searchParams.get('token') || '')) return json(res, 403, { error: '未授权或登录已过期' });
        const meta = loadMeta(id);
        if (!meta) return json(res, 404, { error: '图片库不存在' });
        const item = meta.images.find((x) => x.id === imgId);
        if (!item) return json(res, 404, { error: '图片不存在' });
        const file = path.join(galleryDir(id), imgId + (item.ext || '.jpg'));
        if (!fs.existsSync(file)) return json(res, 404, { error: '文件不存在' });
        const st = fs.statSync(file);
        const dl = u.searchParams.get('download') === '1';
        const headers = {
          'Content-Type': item.type || 'application/octet-stream',
          'Content-Length': st.size,
          'Cache-Control': 'no-store'
        };
        if (dl) {
          const fn = encodeURIComponent(item.name || (imgId + '.jpg'));
          headers['Content-Disposition'] = "attachment; filename*=UTF-8''" + fn;
        }
        if (method === 'GET') {
          res.writeHead(200, headers);
          fs.createReadStream(file).pipe(res);
          return;
        }
        if (method === 'DELETE') {
          try { fs.unlinkSync(file); } catch (e) {}
          meta.images = meta.images.filter((x) => x.id !== imgId);
          saveMeta(id, meta);
          return json(res, 200, { ok: true });
        }
        return json(res, 405, { error: '不支持的请求' });
      }

      const mMeta = pathname.match(/^\/api\/gallery\/([A-Za-z0-9_\-]+)\/meta$/);
      if (method === 'GET' && mMeta) {
        const meta = loadMeta(mMeta[1]);
        if (!meta) return json(res, 404, { error: '图片库不存在' });
        return json(res, 200, { id: meta.id, name: meta.name, count: meta.images.length });
      }

      return json(res, 404, { error: '未知接口' });
    }

    // ---------- 静态文件 ----------
    if (method === 'GET' || method === 'HEAD') return serveStatic(req, res, pathname);
    res.writeHead(405); res.end('Method Not Allowed');
  } catch (e) {
    try { json(res, 500, { error: '服务器错误：' + e.message }); } catch (e2) { res.end(); }
  }
});

server.listen(PORT, () => {
  console.log('[media-converter] http://localhost:' + PORT + '/');
  console.log('[media-converter] 图片库页面：http://localhost:' + PORT + '/library.html');
  console.log('[media-converter] 数据目录：' + DATA_DIR);
});
