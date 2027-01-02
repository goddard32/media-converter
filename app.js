
(function(){
  'use strict';

  // ---------------- 基础 ----------------
  var $ = function(id){ return document.getElementById(id); };
  var MIME_EXT = {
    'image/png':'png', 'image/jpeg':'jpg', 'image/webp':'webp', 'image/bmp':'bmp',
    'image/gif':'gif', 'image/tiff':'tif',
    'video/webm':'webm', 'video/mp4':'mp4'
  };
  var state = { items: [], seq: 0 };

  var IMG_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|tiff?|avif|heic)$/i;
  var VID_EXT_RE = /\.(mp4|m4v|webm|mov|mkv|avi|flv|wmv|mpe?g|ts|3gp)$/i;

  function kindOf(file){
    if (file.type && file.type.indexOf('image/') === 0) return 'image';
    if (file.type && file.type.indexOf('video/') === 0) return 'video';
    if (IMG_EXT_RE.test(file.name)) return 'image';
    if (VID_EXT_RE.test(file.name)) return 'video';
    return null;
  }
  function fmtBytes(n){
    if (n < 1024) return n + ' B';
    if (n < 1024*1024) return (n/1024).toFixed(1) + ' KB';
    if (n < 1024*1024*1024) return (n/1024/1024).toFixed(2) + ' MB';
    return (n/1024/1024/1024).toFixed(2) + ' GB';
  }
  function baseName(name){ return name.replace(/\.[^.]+$/, ''); }

  // ---------------- EXIF 解析（JPEG APP1 / TIFF） ----------------
  function parseExifFromBuffer(buffer){
    var dv = new DataView(buffer);
    if (dv.byteLength < 4) return null;
    // 必须是 JPEG：FF D8
    if (dv.getUint16(0) !== 0xFFD8) return null;
    var off = 2, n = dv.byteLength;
    while (off + 4 <= n) {
      if (dv.getUint8(off) !== 0xFF) { off++; continue; }
      var marker = dv.getUint8(off + 1);
      if (marker === 0xFF) { off++; continue; }              // 填充字节
      if (marker === 0xD8 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { off += 2; continue; }
      if (marker === 0xDA) break;                             // 图像数据开始，后面不再有 APP
      if (off + 4 > n) break;
      var segLen = dv.getUint16(off + 2);
      if (segLen < 2) break;
      if (marker === 0xE1) {
        var s = off + 4;
        if (s + 6 <= n && dv.getUint8(s) === 0x45 && dv.getUint8(s+1) === 0x78 &&
            dv.getUint8(s+2) === 0x69 && dv.getUint8(s+3) === 0x66 &&
            dv.getUint8(s+4) === 0 && dv.getUint8(s+5) === 0) {
          return parseTiff(dv, s + 6);
        }
      }
      off += 2 + segLen;
    }
    return null;
  }

  function parseTiff(dv, base){
    var n = dv.byteLength;
    if (base + 8 > n) return null;
    var bo = dv.getUint16(base);
    var little;
    if (bo === 0x4949) little = true;         // II
    else if (bo === 0x4D4D) little = false;   // MM
    else return null;
    if (dv.getUint16(base + 2, little) !== 42) return null;
    var ifd0Off = dv.getUint32(base + 4, little);

    function typeSize(t){ return ({1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8})[t] || 0; }

    function readValue(t, count, valOff){
      var i, a = [], v, s, c;
      if (t === 2) {                              // ASCII
        s = '';
        for (i = 0; i < count; i++) {
          c = dv.getUint8(valOff + i);
          if (c === 0) break;
          s += String.fromCharCode(c);
        }
        return s.replace(/\0+$/,'').trim();
      }
      if (t === 3) {                              // SHORT
        for (i = 0; i < count; i++) a.push(dv.getUint16(valOff + i*2, little));
        return count === 1 ? a[0] : a;
      }
      if (t === 4) {                              // LONG
        for (i = 0; i < count; i++) a.push(dv.getUint32(valOff + i*4, little));
        return count === 1 ? a[0] : a;
      }
      if (t === 5) {                              // RATIONAL
        for (i = 0; i < count; i++) {
          var num = dv.getUint32(valOff + i*8, little);
          var den = dv.getUint32(valOff + i*8 + 4, little);
          a.push(den ? num / den : 0);
        }
        return count === 1 ? a[0] : a;
      }
      if (t === 10) {                             // SRATIONAL
        for (i = 0; i < count; i++) {
          var sn = dv.getInt32(valOff + i*8, little);
          var sd = dv.getInt32(valOff + i*8 + 4, little);
          a.push(sd ? sn / sd : 0);
        }
        return count === 1 ? a[0] : a;
      }
      if (t === 9) {
        for (i = 0; i < count; i++) a.push(dv.getInt32(valOff + i*4, little));
        return count === 1 ? a[0] : a;
      }
      if (t === 1 || t === 7) {
        for (i = 0; i < count; i++) a.push(dv.getUint8(valOff + i));
        return count === 1 ? a[0] : a;
      }
      return null;
    }

    function readIfd(off){
      var tags = {};
      if (!off) return tags;
      var pos = base + off;
      if (pos + 2 > n) return tags;
      var cnt = dv.getUint16(pos, little);
      if (cnt > 512) return tags;
      for (var i = 0; i < cnt; i++) {
        var e = pos + 2 + i * 12;
        if (e + 12 > n) break;
        var tag = dv.getUint16(e, little);
        var type = dv.getUint16(e + 2, little);
        var count = dv.getUint32(e + 4, little);
        var size = typeSize(type) * count;
        if (!size) continue;
        var valOff;
        if (size <= 4) valOff = e + 8;
        else {
          valOff = base + dv.getUint32(e + 8, little);
          if (valOff + size > n) continue;
        }
        try { tags[tag] = readValue(type, count, valOff); } catch (err) { /* ignore */ }
      }
      return tags;
    }

    var ifd0 = readIfd(ifd0Off);
    var exif = ifd0[0x8769] ? readIfd(ifd0[0x8769]) : {};
    var gps  = ifd0[0x8825] ? readIfd(ifd0[0x8825]) : {};

    function gpsCoord(arr, ref){
      if (!arr || !arr.length) return null;
      var d = arr[0] || 0, m = arr[1] || 0, s = arr[2] || 0;
      var v = d + m/60 + s/3600;
      if (ref === 'S' || ref === 'W') v = -v;
      return v;
    }
    var lat = gpsCoord(gps[0x0002], gps[0x0001]);
    var lon = gpsCoord(gps[0x0004], gps[0x0003]);

    var out = {
      make: ifd0[0x010F] || '',
      model: ifd0[0x0110] || '',
      software: ifd0[0x0131] || '',
      orientation: ifd0[0x0112],
      datetime: exif[0x9003] || ifd0[0x0132] || '',
      exposure: exif[0x829A],
      fnumber: exif[0x829D],
      iso: exif[0x8827],
      focal: exif[0x920A],
      flash: exif[0x9209],
      wb: exif[0xA403],
      width: ifd0[0x0100] || exif[0xA002],
      height: ifd0[0x0101] || exif[0xA003],
      lat: lat,
      lon: lon
    };
    if (!out.exif_present) { /* marker */ }
    return out;
  }

  function exifRows(exif){
    if (!exif) return [];
    var rows = [];
    function add(k, v){ if (v !== undefined && v !== null && v !== '') rows.push([k, v]); }
    var maker = [exif.make, exif.model].filter(Boolean).join(' ');
    add('品牌/型号', maker);
    add('拍摄时间', exif.datetime);
    if (exif.exposure) add('快门', exif.exposure >= 1 ? (+exif.exposure).toFixed(1) + ' s' : '1/' + Math.max(1, Math.round(1 / exif.exposure)) + ' s');
    if (exif.fnumber) add('光圈', 'f/' + (+exif.fnumber).toFixed(1));
    add('ISO', exif.iso);
    if (exif.focal) add('焦距', (+exif.focal).toFixed(0) + ' mm');
    if (exif.flash !== undefined) add('闪光灯', (exif.flash & 1) ? '闪光' : '未闪光');
    if (exif.wb !== undefined) add('白平衡', exif.wb === 0 ? '自动' : (exif.wb === 1 ? '手动' : String(exif.wb)));
    if (exif.width && exif.height) add('像素尺寸', exif.width + ' × ' + exif.height);
    if (exif.orientation) add('方向', String(exif.orientation));
    if (exif.lat != null && exif.lon != null) add('GPS', exif.lat.toFixed(6) + ', ' + exif.lon.toFixed(6));
    add('软件', exif.software);
    return rows;
  }

  // ---------------- 相机品牌水印边框 ----------------
  var BRANDS = {
    leica:      { name: 'LEICA',      color: '#e20613', dot: '#e20613', font: 'Georgia, "Times New Roman", serif', spacing: 4, short: 'L' },
    canon:      { name: 'Canon',      color: '#c8102e', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 0, short: 'C' },
    nikon:      { name: 'Nikon',      color: '#111111', dot: '#ffd400', font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'N' },
    sony:       { name: 'SONY',       color: '#000000', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 2, short: 'S' },
    fujifilm:   { name: 'FUJIFILM',   color: '#0b8f8f', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'F' },
    hasselblad: { name: 'HASSELBLAD', color: '#111111', dot: null,      font: 'Georgia, "Times New Roman", serif', spacing: 4, short: 'H' },
    apple:      { name: 'iPhone',     color: '#4a4a4a', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 0, short: 'i' },
    pentax:     { name: 'PENTAX',     color: '#111111', dot: '#c8102e', font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'P' },
    panasonic:  { name: 'LUMIX',      color: '#111111', dot: '#c8102e', font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'L' },
    olympus:    { name: 'OLYMPUS',    color: '#111111', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'O' },
    xiaomi:     { name: 'Xiaomi',     color: '#ff6900', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 0, short: 'X' },
    huawei:     { name: 'HUAWEI',     color: '#111111', dot: '#c8102e', font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'H' },
    samsung:    { name: 'SAMSUNG',    color: '#1428a0', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'S' },
    other:      { name: 'CAMERA',     color: '#333333', dot: null,      font: 'Arial, "Helvetica Neue", sans-serif', spacing: 1, short: 'C' }
  };

  function showToast(text){
    var d = document.createElement('div');
    d.textContent = text;
    d.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);background:#111;color:#fff;padding:8px 14px;border-radius:8px;font-size:13px;z-index:9999;opacity:.95;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    document.body.appendChild(d);
    setTimeout(function(){ if (d.parentNode) d.parentNode.removeChild(d); }, 1800);
  }
  function renderTemplateMarket(){
    var host = document.getElementById('tmRows');
    if (!host) return;
    var keys = ['leica','canon','nikon','sony','fujifilm','hasselblad','apple','pentax','panasonic','olympus','xiaomi','huawei','samsung','other'];
    var html = '';
    keys.forEach(function(k){
      var b = BRANDS[k];
      if (!b) return;
      html += '<div class="tm-row">'
        + '<div class="tm-brand"><span class="tm-logo" style="background:' + b.color + '">' + (b.short || 'C') + '</span><span>' + b.name + '</span></div>'
        + '<div class="tm-card">'
        +   '<div class="tm-thumb"><div class="tm-thumb-img"></div>'
        +   '<div class="tm-thumb-info"><span style="color:' + b.color + ';font-weight:700">' + b.name + '</span><span>28mm f/2.8 1/250s ISO100</span></div></div>'
        +   '<button type="button" data-tm="' + k + '">使用此模板</button>'
        + '</div></div>';
    });
    host.innerHTML = html;
    Array.prototype.forEach.call(host.querySelectorAll('[data-tm]'), function(btn){
      btn.addEventListener('click', function(){
        var key = btn.getAttribute('data-tm');
        var sel = document.getElementById('borderFmt');
        if (sel) { sel.value = key; sel.dispatchEvent(new Event('change')); }
        try { window.scrollTo({top: 0, behavior: 'smooth'}); } catch (e) { window.scrollTo(0, 0); }
        showToast('已选用边框模板：' + BRANDS[key].name);
      });
    });
  }

  function detectBrand(make, model){
    var s = ((make || '') + ' ' + (model || '')).toUpperCase();
    if (s.indexOf('LEICA') >= 0) return 'leica';
    if (s.indexOf('CANON') >= 0) return 'canon';
    if (s.indexOf('NIKON') >= 0) return 'nikon';
    if (s.indexOf('SONY') >= 0) return 'sony';
    if (s.indexOf('FUJI') >= 0) return 'fujifilm';
    if (s.indexOf('HASSELBLAD') >= 0) return 'hasselblad';
    if (s.indexOf('APPLE') >= 0 || s.indexOf('IPHONE') >= 0) return 'apple';
    if (s.indexOf('PENTAX') >= 0 || s.indexOf('RICOH') >= 0) return 'pentax';
    if (s.indexOf('PANASONIC') >= 0 || s.indexOf('LUMIX') >= 0) return 'panasonic';
    if (s.indexOf('OLYMPUS') >= 0 || s.indexOf('OM DIGITAL') >= 0) return 'olympus';
    if (s.indexOf('XIAOMI') >= 0 || s.indexOf('REDMI') >= 0) return 'xiaomi';
    if (s.indexOf('HUAWEI') >= 0) return 'huawei';
    if (s.indexOf('SAMSUNG') >= 0) return 'samsung';
    return 'other';
  }

  function exifParamText(exif){
    if (!exif) return '';
    var parts = [];
    if (exif.focal) parts.push((+exif.focal).toFixed(0) + ' mm');
    if (exif.fnumber) parts.push('f/' + (+exif.fnumber).toFixed(1));
    if (exif.exposure) parts.push(exif.exposure >= 1 ? (+exif.exposure).toFixed(1) + ' s' : '1/' + Math.max(1, Math.round(1 / exif.exposure)) + ' s');
    if (exif.iso) parts.push('ISO ' + exif.iso);
    return parts.join('   ');
  }
  function exifDateText(exif){
    if (!exif || !exif.datetime) return '';
    return String(exif.datetime).replace(/^([0-9]{4}):([0-9]{2}):([0-9]{2})/, '$1-$2-$3');
  }

  function drawBorderCanvas(base, borderKey, exif){
    var key = borderKey === 'auto' ? detectBrand(exif && exif.make, exif && exif.model) : borderKey;
    var b = BRANDS[key] || BRANDS.other;
    var w = base.width, h = base.height;
    var short = Math.min(w, h);
    var margin = Math.max(14, Math.round(short * 0.045));
    var barH = Math.max(88, Math.round(short * 0.24));
    var out = document.createElement('canvas');
    out.width = w + margin * 2;
    out.height = h + margin + barH + Math.round(margin * 0.7);
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(base, margin, margin, w, h);

    var barTop = margin + h;
    var brandSize = Math.max(18, Math.round(short * 0.055));
    var smallSize = Math.max(12, Math.round(short * 0.025));
    var modelSize = Math.max(14, Math.round(short * 0.032));
    var leftX = margin;
    var rightX = out.width - margin;

    // 品牌文字（左侧）
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = b.color;
    ctx.font = 'bold ' + brandSize + 'px ' + b.font;
    var brandText = b.name;
    var textW = ctx.measureText(brandText).width;
    // 品牌 LOGO 徽标：品牌色圆角方块 + 品牌首字母
    var badge = Math.round(brandSize * 0.95);
    var bx = leftX, by = barTop + barH * 0.52 - badge / 2;
    var br = Math.round(badge * 0.24);
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.moveTo(bx + br, by);
    ctx.arcTo(bx + badge, by, bx + badge, by + badge, br);
    ctx.arcTo(bx + badge, by + badge, bx, by + badge, br);
    ctx.arcTo(bx, by + badge, bx, by, br);
    ctx.arcTo(bx, by, bx + badge, by, br);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold ' + Math.round(badge * 0.62) + 'px ' + b.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(b.short || 'C', bx + badge / 2, by + badge / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    leftX = bx + badge + Math.round(brandSize * 0.3);
    if ('letterSpacing' in ctx) { try { ctx.letterSpacing = (b.spacing || 0) + 'px'; } catch (e) {} }
    ctx.fillStyle = b.color;
    ctx.fillText(brandText, leftX, barTop + barH * 0.62);

    // 右侧信息：型号 / 参数 / 时间
    ctx.textAlign = 'right';
    if ('letterSpacing' in ctx) { try { ctx.letterSpacing = '0px'; } catch (e) {} }
    var line1 = (exif && exif.model) ? String(exif.model) : '';
    var line2 = exifParamText(exif);
    var line3 = exifDateText(exif);
    ctx.fillStyle = '#2b2b2b';
    ctx.font = 'bold ' + modelSize + 'px "Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif';
    if (line1) ctx.fillText(line1, rightX, barTop + barH * 0.36);
    ctx.fillStyle = '#5b5b5b';
    ctx.font = smallSize + 'px "Arial", "Helvetica Neue", "Microsoft YaHei", sans-serif';
    if (line2) ctx.fillText(line2, rightX, barTop + barH * 0.64);
    if (line3) ctx.fillText(line3, rightX, barTop + barH * 0.88);

    ctx.textAlign = 'left';
    return out;
  }

  // ---------------- 图片处理 ----------------
  function loadImageElement(file){
    return new Promise(function(resolve, reject){
      var img = new Image();
      img.onload = function(){ resolve(img); };
      img.onerror = function(){ reject(new Error('图片无法解码')); };
      img.src = URL.createObjectURL(file);
    });
  }

  function loadBitmap(file){
    if (typeof createImageBitmap !== 'function') return Promise.resolve(null);
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function(){
      return createImageBitmap(file).catch(function(){ return null; });
    });
  }

  function canvasToBMP(canvas){
    var w = canvas.width, h = canvas.height;
    var ctx = canvas.getContext('2d');
    var data = ctx.getImageData(0, 0, w, h).data;
    var rowSize = Math.floor((w * 3 + 3) / 4) * 4;
    var pixelSize = rowSize * h;
    var buf = new ArrayBuffer(54 + pixelSize);
    var dv = new DataView(buf);
    dv.setUint8(0, 0x42); dv.setUint8(1, 0x4D);            // "BM"
    dv.setUint32(2, 54 + pixelSize, true);
    dv.setUint32(10, 54, true);                            // 像素数据偏移
    dv.setUint32(14, 40, true);                            // BITMAPINFOHEADER 大小
    dv.setInt32(18, w, true);
    dv.setInt32(22, h, true);                              // 正数：自下而上
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true);
    dv.setUint32(30, 0, true);
    dv.setUint32(34, pixelSize, true);
    dv.setUint32(38, 2835, true);
    dv.setUint32(42, 2835, true);
    dv.setUint32(46, 0, true);
    dv.setUint32(50, 0, true);
    var off = 54, x, y, i;
    for (y = h - 1; y >= 0; y--) {
      for (x = 0; x < w; x++) {
        i = (y * w + x) * 4;
        dv.setUint8(off++, data[i + 2]);
        dv.setUint8(off++, data[i + 1]);
        dv.setUint8(off++, data[i]);
      }
      off += rowSize - w * 3;
    }
    return new Blob([buf], { type: 'image/bmp' });
  }

  function canvasToBlob(canvas, mime, quality){
    return new Promise(function(resolve){
      if (mime === 'image/bmp') { resolve(canvasToBMP(canvas)); return; }
      canvas.toBlob(function(b){ resolve(b); }, mime, quality);
    });
  }

  async function convertImage(item, fmt, quality){
    var bmp = await loadBitmap(item.file);
    var img = bmp || await loadImageElement(item.file);
    var w = img.width || img.naturalWidth;
    var h = img.height || img.naturalHeight;
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    if (img.close) try { img.close(); } catch (e) {}

    var hasBorder = item.border && item.border !== 'none';
    if (hasBorder) {
      canvas = drawBorderCanvas(canvas, item.border, item.exif);
    }
    if (fmt === 'keep' && !hasBorder) {
      // 保持原格式、不加边框：直接把原文件当结果（EXIF 也保留）
      return { blob: item.file, ext: (item.file.name.split('.').pop() || 'img').toLowerCase(), mime: item.file.type || 'application/octet-stream' };
    }
    if (fmt === 'keep') {
      // 加边框后无法保留原字节，按原格式的类型导出
      if (item.file.type === 'image/png') fmt = 'png';
      else if (item.file.type === 'image/webp') fmt = 'webp';
      else fmt = 'jpeg';
    }
    var mime = 'image/' + (fmt === 'jpeg' ? 'jpeg' : fmt);
    if (mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/png') {
      var blob = await canvasToBlob(canvas, mime, quality);
      if (!blob) throw new Error('当前浏览器不支持导出 ' + fmt.toUpperCase());
      return { blob: blob, ext: MIME_EXT[mime], mime: mime };
    }
    if (mime === 'image/bmp') {
      return { blob: canvasToBMP(canvas), ext: 'bmp', mime: 'image/bmp' };
    }
    throw new Error('不支持的图片格式: ' + fmt);
  }

  // ---------------- 视频处理 ----------------
  function pickRecorderMime(fmt){
    var list;
    if (fmt === 'mp4') {
      list = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
        'video/mp4;codecs=avc1',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4'
      ];
    } else {
      list = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm'
      ];
    }
    if (typeof MediaRecorder === 'undefined') return null;
    for (var i = 0; i < list.length; i++) {
      if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return null;
  }

  function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  async function convertVideo(item, fmt, quality, onProgress){
    if (typeof MediaRecorder === 'undefined') throw new Error('当前浏览器不支持 MediaRecorder，无法转码视频');
    if (fmt === 'keep') {
      return { blob: item.file, ext: (item.file.name.split('.').pop() || 'mp4').toLowerCase(), mime: item.file.type || 'video/mp4' };
    }
    var mime = pickRecorderMime(fmt);
    if (!mime) throw new Error('当前浏览器不支持导出 ' + fmt.toUpperCase() + '（Chrome/Edge 可试；Safari 不支持 MP4 录制）');

    var video = document.createElement('video');
    video.src = item.thumbUrl;
    video.playsInline = true;
    video.preload = 'auto';
    video.muted = false;
    video.style.position = 'fixed';
    video.style.left = '-9999px';
    video.style.width = '2px';
    video.style.height = '2px';
    document.body.appendChild(video);

    try {
      await new Promise(function(resolve, reject){
        if (video.readyState >= 1) { resolve(); return; }
        video.onloadedmetadata = function(){ resolve(); };
        video.onerror = function(){ reject(new Error('浏览器无法解码该视频（可能是不支持的封装/编码，如 avi/mkv）')); };
      });
      if (!isFinite(video.duration) || video.duration <= 0) throw new Error('视频时长无效');

      var w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) throw new Error('无法获取视频尺寸');
      var canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      var ctx = canvas.getContext('2d');

      var stream = canvas.captureStream(30);
      // 尝试把原视频音轨接进录制
      try {
        var vs = null;
        if (typeof video.captureStream === 'function') vs = video.captureStream();
        else if (typeof video.mozCaptureStream === 'function') vs = video.mozCaptureStream();
        if (vs) {
          vs.getAudioTracks().forEach(function(t){ stream.addTrack(t); });
        }
      } catch (e) { /* 没有音轨就录无声 */ }

      var bitrate = Math.max(500000, Math.round(800000 + 4000000 * quality));
      var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
      var chunks = [];
      rec.ondataavailable = function(e){ if (e.data && e.data.size) chunks.push(e.data); };
      var stopped = new Promise(function(resolve){ rec.onstop = resolve; });

      rec.start(500);

      // 播放
      await new Promise(function(resolve, reject){
        var started = false;
        function ok(){ if (started) return; started = true; resolve(); }
        video.onplaying = ok;
        video.onloadeddata = function(){ if (video.paused) { var p = video.play(); if (p && p.catch) p.catch(function(e){ reject(e); }); } };
        var p = video.play();
        if (p && p.then) p.then(ok).catch(function(e){ reject(e); });
        setTimeout(ok, 1500);
      });

      var raf = null;
      function draw(){
        if (video.ended) return;
        try { ctx.drawImage(video, 0, 0, w, h); } catch (e) {}
        raf = requestAnimationFrame(draw);
      }
      raf = requestAnimationFrame(draw);

      await new Promise(function(resolve){
        var timer = setInterval(function(){
          if (onProgress) onProgress(Math.min(1, (video.currentTime || 0) / video.duration));
          if (video.ended) { clearInterval(timer); resolve(); }
        }, 150);
        video.onended = function(){ clearInterval(timer); resolve(); };
        video.onerror = function(){ clearInterval(timer); resolve(); };
      });

      if (raf) cancelAnimationFrame(raf);
      try { ctx.drawImage(video, 0, 0, w, h); } catch (e) {}
      await sleep(120);
      rec.stop();
      await stopped;
      stream.getTracks().forEach(function(t){ try { t.stop(); } catch (e) {} });

      return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: (fmt === 'mp4' ? 'mp4' : 'webm'), mime: mime };
    } finally {
      try { video.pause(); } catch (e) {}
      try { document.body.removeChild(video); } catch (e) {}
    }
  }

  // ---------------- 界面渲染 ----------------
  function exifText(exif){
    var rows = exifRows(exif);
    if (!rows.length) return '<div class="note">未找到相机 EXIF 信息</div>';
    return rows.map(function(r){
      return '<div><b>' + esc(r[0]) + '：</b>' + esc(String(r[1])) + '</div>';
    }).join('');
  }
  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
    });
  }

  function render(){
    var list = $('list');
    if (!state.items.length) { list.innerHTML = '<div class="panel empty">还没有添加文件 —— 把图片/视频拖进上面的虚线框，或点击选择。</div>'; return; }
    var html = '';
    state.items.forEach(function(it){
      var fmtOptions = it.kind === 'image'
        ? '<option value="keep">保持原格式</option><option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option><option value="bmp">BMP</option>'
        : '<option value="keep">保持原格式</option><option value="webm">WebM</option><option value="mp4">MP4（H.264）</option>';
      var thumb = it.kind === 'image'
        ? '<img src="' + esc(it.thumbUrl) + '" alt="">'
        : '<video src="' + esc(it.thumbUrl) + '" muted preload="metadata" controls></video>';
      var borderOptions = '<option value="none">无边框</option>'
        + '<option value="auto">自动（按品牌）</option>'
        + '<option value="leica">LEICA</option><option value="canon">Canon</option><option value="nikon">Nikon</option>'
        + '<option value="sony">SONY</option><option value="fujifilm">FUJIFILM</option><option value="hasselblad">HASSELBLAD</option>'
        + '<option value="apple">iPhone</option><option value="pentax">PENTAX</option><option value="panasonic">LUMIX</option>'
        + '<option value="olympus">OLYMPUS</option><option value="xiaomi">Xiaomi</option><option value="huawei">HUAWEI</option>'
        + '<option value="samsung">SAMSUNG</option><option value="other">其他相机</option>';
      html += '<div class="card" data-id="' + it.id + '">'
        + '<div class="thumb">' + thumb + '</div>'
        + '<div>'
        + '<div class="name">' + esc(it.name) + '</div>'
        + '<div class="meta">' + (it.kind === 'image' ? '图片' : '视频') + ' · ' + fmtBytes(it.size)
        + (it.dims ? ' · ' + it.dims.w + '×' + it.dims.h : '') + (it.type ? ' · ' + esc(it.type) : '') + '</div>'
        + (it.kind === 'image' ? '<div class="exif" id="exif-' + it.id + '">' + exifText(it.exif) + '</div>' : '')
        + '<div class="row">'
        + '<label class="note">输出格式 <select class="cardFmt">' + fmtOptions + '</select></label>'
        + (it.kind === 'image' ? '<label class="note">边框 <select class="cardBorder">' + borderOptions + '</select></label>' : '')
        + '<button class="ok cardConvert">转换</button>'
        + '<div class="bar"><i></i></div>'
        + '<span class="status"></span>'
        + (it.dlUrl ? '<a class="dl" href="' + it.dlUrl + '" download="' + esc(it.dlName || 'out') + '">下载</a>' : '')
        + '<button class="cardRemove">移除</button>'
        + '</div>'
        + '</div></div>';
    });
    list.innerHTML = html;

    // 回填每个卡片当前选择的格式
    state.items.forEach(function(it){
      var card = list.querySelector('.card[data-id="' + it.id + '"]');
      if (!card) return;
      var sel = card.querySelector('.cardFmt');
      sel.value = it.fmt || (it.kind === 'image' ? $('imgFmt').value : $('vidFmt').value);
      it.fmt = sel.value;
      sel.addEventListener('change', function(){ it.fmt = sel.value; });
      var bsel = card.querySelector('.cardBorder');
      if (bsel) {
        bsel.value = it.border || $('borderFmt').value;
        it.border = bsel.value;
        bsel.addEventListener('change', function(){ it.border = bsel.value; });
      }
      card.querySelector('.cardConvert').addEventListener('click', function(){ convertItem(it); });
      card.querySelector('.cardRemove').addEventListener('click', function(){ removeItem(it); });
    });
  }

  function renderStatus(it){
    var card = $('list').querySelector('.card[data-id="' + it.id + '"]');
    if (!card) return;
    var st = card.querySelector('.status');
    st.textContent = it.status || '';
    st.className = 'status' + (it.statusKind ? ' ' + it.statusKind : '');
    var bar = card.querySelector('.bar');
    if (it.progress != null && it.progress >= 0) {
      bar.style.display = 'block';
      bar.querySelector('i').style.width = Math.round(it.progress * 100) + '%';
    } else {
      bar.style.display = 'none';
    }
    // 结果下载链接
    var dl = card.querySelector('a.dl');
    if (it.dlUrl && !dl) {
      dl = document.createElement('a');
      dl.className = 'dl';
      dl.textContent = '下载';
      var row = card.querySelector('.row');
      var rm = card.querySelector('.cardRemove');
      row.insertBefore(dl, rm);
    }
    if (dl) { dl.href = it.dlUrl; dl.download = it.dlName || 'out'; }
  }

  function addFiles(fileList){
    var added = 0;
    for (var i = 0; i < fileList.length; i++) {
      (function(file){
        var kind = kindOf(file);
        if (!kind) { return; }
        var it = {
          id: ++state.seq,
          file: file,
          kind: kind,
          name: file.name,
          size: file.size,
          type: file.type,
          thumbUrl: URL.createObjectURL(file),
          exif: null,
          dims: null,
          fmt: kind === 'image' ? $('imgFmt').value : $('vidFmt').value,
          border: kind === 'image' ? $('borderFmt').value : 'none',
          status: '',
          statusKind: '',
          progress: null,
          dlUrl: null,
          dlName: null
        };
        state.items.push(it);
        added++;
        analyzeItem(it);
      })(fileList[i]);
    }
    if (!added) { alert('没有识别到受支持的图片或视频文件'); }
    render();
  }

  async function analyzeItem(it){
    if (it.kind === 'image') {
      // EXIF
      try {
        var buf = await it.file.arrayBuffer();
        it.exif = parseExifFromBuffer(buf);
      } catch (e) { it.exif = null; }
      // 尺寸
      try {
        var bmp = await loadBitmap(it.file);
        if (bmp) { it.dims = { w: bmp.width, h: bmp.height }; if (bmp.close) bmp.close(); }
      } catch (e) {}
      if (!it.dims) {
        try {
          var img = await loadImageElement(it.file);
          it.dims = { w: img.naturalWidth, h: img.naturalHeight };
        } catch (e) {}
      }
      var exifEl = document.getElementById('exif-' + it.id);
      if (exifEl) exifEl.innerHTML = exifText(it.exif);
    } else {
      // 视频：拿一下尺寸/时长
      try {
        var v = document.createElement('video');
        v.preload = 'metadata';
        v.src = it.thumbUrl;
        await new Promise(function(resolve){
          v.onloadedmetadata = resolve;
          v.onerror = resolve;
          setTimeout(resolve, 2500);
        });
        if (v.videoWidth && v.videoHeight) it.dims = { w: v.videoWidth, h: v.videoHeight };
      } catch (e) {}
    }
    // 更新卡片里的尺寸
    var card = $('list').querySelector('.card[data-id="' + it.id + '"]');
    if (card && it.dims) {
      var m = card.querySelector('.meta');
      if (m && m.textContent.indexOf('×') === -1) m.textContent += ' · ' + it.dims.w + '×' + it.dims.h;
    }
  }

  function removeItem(it){
    if (it.dlUrl) URL.revokeObjectURL(it.dlUrl);
    if (it.thumbUrl) URL.revokeObjectURL(it.thumbUrl);
    var i = state.items.indexOf(it);
    if (i >= 0) state.items.splice(i, 1);
    render();
  }

  async function convertItem(it){
    if (it.busy) return;
    it.busy = true;
    it.status = '转换中…'; it.statusKind = 'busy'; it.progress = it.kind === 'video' ? 0 : null;
    renderStatus(it);
    try {
      var quality = parseFloat($('quality').value) || 0.9;
      var res;
      if (it.kind === 'image') {
        res = await convertImage(it, it.fmt || 'keep', quality);
      } else {
        res = await convertVideo(it, it.fmt || 'keep', quality, function(p){
          it.progress = p;
          renderStatus(it);
        });
      }
      if (it.dlUrl) URL.revokeObjectURL(it.dlUrl);
      it.dlUrl = URL.createObjectURL(res.blob);
      var base = baseName(it.name);
      it.dlName = base + '_out.' + res.ext;
      it.status = '完成 · ' + fmtBytes(res.blob.size) + ' → .' + res.ext;
      it.statusKind = 'ok';
      it.progress = it.kind === 'video' ? 1 : null;
      renderStatus(it);
    } catch (err) {
      it.status = '失败：' + (err && err.message ? err.message : err);
      it.statusKind = 'err';
      it.progress = null;
      renderStatus(it);
    } finally {
      it.busy = false;
    }
  }

  async function convertAll(){
    for (var i = 0; i < state.items.length; i++) {
      await convertItem(state.items[i]);
    }
  }

  // ---------------- 事件 ----------------
  $('picker').addEventListener('change', function(e){
    addFiles(e.target.files);
    e.target.value = '';
  });
  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function(ev){
    drop.addEventListener(ev, function(e){ e.preventDefault(); drop.classList.add('hover'); });
  });
  ['dragleave', 'drop'].forEach(function(ev){
    drop.addEventListener(ev, function(e){ e.preventDefault(); drop.classList.remove('hover'); });
  });
  drop.addEventListener('drop', function(e){
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });
  drop.addEventListener('click', function(){ $('picker').click(); });

  $('quality').addEventListener('input', function(){
    $('qval').textContent = Math.round(parseFloat(this.value) * 100) + '%';
  });

  $('imgFmt').addEventListener('change', function(){
    var v = this.value;
    state.items.forEach(function(it){ if (it.kind === 'image') { it.fmt = v; var card = $('list').querySelector('.card[data-id="' + it.id + '"]'); if (card) card.querySelector('.cardFmt').value = v; } });
  });
  $('vidFmt').addEventListener('change', function(){
    var v = this.value;
    state.items.forEach(function(it){ if (it.kind === 'video') { it.fmt = v; var card = $('list').querySelector('.card[data-id="' + it.id + '"]'); if (card) card.querySelector('.cardFmt').value = v; } });
  });
  $('borderFmt').addEventListener('change', function(){
    var v = this.value;
    state.items.forEach(function(it){
      if (it.kind !== 'image') return;
      it.border = v;
      var card = $('list').querySelector('.card[data-id="' + it.id + '"]');
      if (card) { var b = card.querySelector('.cardBorder'); if (b) b.value = v; }
    });
  });

  $('convertAll').addEventListener('click', function(){
    var btn = this; btn.disabled = true;
    convertAll().then(function(){ btn.disabled = false; }, function(){ btn.disabled = false; });
  });

  $('clearAll').addEventListener('click', function(){
    state.items.slice().forEach(function(it){ removeItem(it); });
  });

  render();
  renderTemplateMarket();
})();
