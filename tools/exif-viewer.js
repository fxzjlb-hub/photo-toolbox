/* ==========================================================================
   光影工具箱 · 本地 EXIF 元数据查看器（支持 JPG 与主流相机 RAW）
   支持格式：JPG / ARW / CR2 / CR3 / NEF / NRW / RAF / DNG / ORF / RW2 / PEF / SRW / 3FR / RWL
   100% 浏览器本地按需切片解析，大体积 RAW 毫秒级读取，图片绝不上传服务器
   ========================================================================== */
(function (root) {
  'use strict';

  var M = root.ExposureMath;

  var RAW_FORMAT_LABELS = {
    arw: 'Sony ARW (RAW)',
    cr2: 'Canon CR2 (RAW)',
    cr3: 'Canon CR3 (RAW)',
    nef: 'Nikon NEF (RAW)',
    nrw: 'Nikon NRW (RAW)',
    raf: 'Fujifilm RAF (RAW)',
    dng: 'Adobe / 通用 DNG (RAW)',
    orf: 'Olympus / OM ORF (RAW)',
    rw2: 'Panasonic RW2 (RAW)',
    pef: 'Pentax PEF (RAW)',
    srw: 'Samsung SRW (RAW)',
    '3fr': 'Hasselblad 3FR (RAW)',
    rwl: 'Leica RWL (RAW)',
    jpg: 'JPEG',
    jpeg: 'JPEG',
    png: 'PNG',
    webp: 'WebP'
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getFileExt(name) {
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
  }

  function readAscii(view, offset, length) {
    var out = '';
    var end = Math.min(view.byteLength, offset + length);
    for (var i = offset; i < end; i++) {
      var code = view.getUint8(i);
      if (code === 0) break;
      out += String.fromCharCode(code);
    }
    return out.trim();
  }

  function readFourCC(view, offset) {
    if (offset + 4 > view.byteLength) return '';
    return String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
  }

  function readHex(view, offset, length) {
    var s = '';
    for (var i = 0; i < length && offset + i < view.byteLength; i++) {
      s += view.getUint8(offset + i).toString(16).padStart(2, '0');
    }
    return s;
  }

  function readSliceBuffer(file, start, length) {
    var safeStart = Math.max(0, start);
    var safeEnd = Math.min(file.size, safeStart + length);
    if (safeEnd <= safeStart) return Promise.resolve(new ArrayBuffer(0));
    var blob = file.slice(safeStart, safeEnd);
    if (typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer();
    }
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = reject;
      r.readAsArrayBuffer(blob);
    });
  }

  // ---------- TIFF / IFD 通用解析（支持标准 TIFF、CR2、ARW、NEF、DNG、ORF、RW2、PEF、CMT） ----------
  function isSupportedTiffHeader(view, offset) {
    if (offset + 8 > view.byteLength) return null;
    var bo = view.getUint16(offset, false);
    var littleEndian;
    if (bo === 0x4949) littleEndian = true;       // 'II'
    else if (bo === 0x4D4D) littleEndian = false; // 'MM'
    else return null;

    var magic = view.getUint16(offset + 2, littleEndian);
    // 0x002A: 标准 TIFF / ARW / NEF / CR2 / DNG / PEF / 3FR / RWL / SRW
    // 0x4F52 ('RO' LE) / 0x524F ('OR' BE) / 0x5352: Olympus ORF
    // 0x0055: Panasonic RW2
    var validMagic = (magic === 42 || magic === 0x4F52 || magic === 0x524F || magic === 0x5352 || magic === 0x0055);
    if (!validMagic) return null;

    return {
      littleEndian: littleEndian,
      magic: magic,
      firstIfdOffset: view.getUint32(offset + 4, littleEndian)
    };
  }

  function readTagRawInfo(view, entryOffset, tiffStart, littleEndian) {
    var tag = view.getUint16(entryOffset, littleEndian);
    var type = view.getUint16(entryOffset + 2, littleEndian);
    var count = view.getUint32(entryOffset + 4, littleEndian);
    var typeSizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
    var unitSize = typeSizes[type] || 1;
    var totalBytes = unitSize * count;
    var valOffset = totalBytes <= 4
      ? (entryOffset + 8)
      : (tiffStart + view.getUint32(entryOffset + 8, littleEndian));

    return {
      tag: tag,
      type: type,
      count: count,
      totalBytes: totalBytes,
      valOffset: valOffset
    };
  }

  function readTagValue(view, entryOffset, tiffStart, littleEndian) {
    var info = readTagRawInfo(view, entryOffset, tiffStart, littleEndian);
    var type = info.type;
    var count = info.count;
    var valOffset = info.valOffset;

    // 特殊处理 Panasonic RW2 内嵌预览图（tag 0x002E 往往很大，直接返回切片描述符）
    if (info.tag === 0x002E && info.totalBytes > 512) {
      return { __blobSlice: true, offset: valOffset, length: info.totalBytes };
    }

    if (count > 2048 || valOffset < 0 || valOffset + info.totalBytes > view.byteLength) return null;

    if (type === 2) {
      return readAscii(view, valOffset, count);
    }
    if (type === 1 || type === 7) {
      if (count === 1) return view.getUint8(valOffset);
      var arr1 = [];
      for (var i1 = 0; i1 < Math.min(count, 64); i1++) arr1.push(view.getUint8(valOffset + i1));
      return arr1;
    }
    if (type === 3) {
      if (count === 1) return view.getUint16(valOffset, littleEndian);
      var arr3 = [];
      for (var i3 = 0; i3 < count; i3++) arr3.push(view.getUint16(valOffset + i3 * 2, littleEndian));
      return arr3;
    }
    if (type === 4 || type === 13) {
      if (count === 1) return view.getUint32(valOffset, littleEndian);
      var arr4 = [];
      for (var i4 = 0; i4 < count; i4++) arr4.push(view.getUint32(valOffset + i4 * 4, littleEndian));
      return arr4;
    }
    if (type === 5) {
      var readRat = function (off) {
        var num = view.getUint32(off, littleEndian);
        var den = view.getUint32(off + 4, littleEndian);
        return den ? num / den : 0;
      };
      if (count === 1) return readRat(valOffset);
      var arr5 = [];
      for (var i5 = 0; i5 < count; i5++) arr5.push(readRat(valOffset + i5 * 8));
      return arr5;
    }
    if (type === 8) {
      return view.getInt16(valOffset, littleEndian);
    }
    if (type === 9) {
      return view.getInt32(valOffset, littleEndian);
    }
    if (type === 10) {
      var readSRat = function (off) {
        var num = view.getInt32(off, littleEndian);
        var den = view.getInt32(off + 4, littleEndian);
        return den ? num / den : 0;
      };
      if (count === 1) return readSRat(valOffset);
      var arr10 = [];
      for (var i10 = 0; i10 < count; i10++) arr10.push(readSRat(valOffset + i10 * 8));
      return arr10;
    }
    return null;
  }

  function readIfdWithNext(view, ifdOffset, tiffStart, littleEndian) {
    var tags = {};
    if (ifdOffset < 0 || ifdOffset + 2 > view.byteLength) {
      return { tags: tags, nextOffset: 0 };
    }
    var entries = view.getUint16(ifdOffset, littleEndian);
    if (entries > 512) return { tags: tags, nextOffset: 0 };

    for (var i = 0; i < entries; i++) {
      var entryOff = ifdOffset + 2 + i * 12;
      if (entryOff + 12 > view.byteLength) break;
      var tag = view.getUint16(entryOff, littleEndian);
      tags[tag] = readTagValue(view, entryOff, tiffStart, littleEndian);
    }
    var nextPtrOff = ifdOffset + 2 + entries * 12;
    var nextOffset = (nextPtrOff + 4 <= view.byteLength)
      ? view.getUint32(nextPtrOff, littleEndian)
      : 0;
    return { tags: tags, nextOffset: nextOffset };
  }

  function collectPreviewCandidate(list, ifdTags, tiffStart, baseFileOffset) {
    // 1. Panasonic RW2 JpgFromRaw (0x002E)
    if (ifdTags[0x002E] && ifdTags[0x002E].__blobSlice) {
      list.push({
        offset: baseFileOffset + ifdTags[0x002E].offset,
        length: ifdTags[0x002E].length
      });
    }
    // 2. 标准 JPEGInterchangeFormat (0x0201 / 0x0202) — ARW / NEF / DNG / ORF / PEF
    if (typeof ifdTags[0x0201] === 'number' && typeof ifdTags[0x0202] === 'number' && ifdTags[0x0202] > 1024) {
      list.push({
        offset: baseFileOffset + tiffStart + ifdTags[0x0201],
        length: ifdTags[0x0202]
      });
    }
    // 3. Canon CR2 / DNG / NEF 单片 JPEG Strip (0x0111 / 0x0117, compression 6 或 7)
    var comp = ifdTags[0x0103];
    if (comp === 6 || comp === 7 || comp === undefined) {
      var so = Array.isArray(ifdTags[0x0111]) ? ifdTags[0x0111][0] : ifdTags[0x0111];
      var sc = Array.isArray(ifdTags[0x0117]) ? ifdTags[0x0117][0] : ifdTags[0x0117];
      if (typeof so === 'number' && typeof sc === 'number' && sc > 2048 && sc < 25 * 1024 * 1024) {
        list.push({
          offset: baseFileOffset + tiffStart + so,
          length: sc,
          needsJpegCheck: true
        });
      }
    }
  }

  function updateBestDim(dimObj, w, h) {
    if (typeof w === 'number' && typeof h === 'number' && w >= 64 && h >= 64 && w < 50000 && h < 50000) {
      if (w * h > dimObj.width * dimObj.height) {
        dimObj.width = Math.round(w);
        dimObj.height = Math.round(h);
      }
    }
  }

  function parseTiffBlock(view, tiffStart, baseFileOffset) {
    var hdr = isSupportedTiffHeader(view, tiffStart);
    if (!hdr) return null;
    var le = hdr.littleEndian;
    var base = baseFileOffset || 0;

    var ifd0Res = readIfdWithNext(view, tiffStart + hdr.firstIfdOffset, tiffStart, le);
    var ifd0 = ifd0Res.tags;
    var exifIfd = ifd0[0x8769] ? readIfdWithNext(view, tiffStart + ifd0[0x8769], tiffStart, le).tags : {};
    var gpsIfd = ifd0[0x8825] ? readIfdWithNext(view, tiffStart + ifd0[0x8825], tiffStart, le).tags : {};

    var previews = [];
    var bestDim = { width: 0, height: 0 };

    // Panasonic RW2 常见传感器尺寸标签 (0x0002/0x0003 或 0x0006/0x0007)
    updateBestDim(bestDim, ifd0[0x0002], ifd0[0x0003]);
    updateBestDim(bestDim, ifd0[0x0100], ifd0[0x0101]);
    updateBestDim(bestDim, exifIfd[0xA002], exifIfd[0xA003]);
    collectPreviewCandidate(previews, ifd0, tiffStart, base);

    // 遍历 SubIFDs（ARW / NEF / DNG 常见高像素尺寸与全尺寸预览所在位置）
    var subIfdsRaw = ifd0[0x014A];
    var subIfds = Array.isArray(subIfdsRaw) ? subIfdsRaw : (typeof subIfdsRaw === 'number' ? [subIfdsRaw] : []);
    subIfds.forEach(function (subOff) {
      if (typeof subOff !== 'number' || subOff <= 0) return;
      var sRes = readIfdWithNext(view, tiffStart + subOff, tiffStart, le);
      updateBestDim(bestDim, sRes.tags[0x0100], sRes.tags[0x0101]);
      collectPreviewCandidate(previews, sRes.tags, tiffStart, base);
    });

    // 遍历后续 IFD 链（IFD1 / IFD2 / IFD3，最多 5 层防死循环）
    var nextOff = ifd0Res.nextOffset;
    var guard = 0;
    while (nextOff > 0 && guard < 5) {
      guard++;
      var nRes = readIfdWithNext(view, tiffStart + nextOff, tiffStart, le);
      updateBestDim(bestDim, nRes.tags[0x0100], nRes.tags[0x0101]);
      collectPreviewCandidate(previews, nRes.tags, tiffStart, base);
      if (!Object.keys(exifIfd).length && nRes.tags[0x8769]) {
        exifIfd = readIfdWithNext(view, tiffStart + nRes.tags[0x8769], tiffStart, le).tags;
      }
      if (!Object.keys(gpsIfd).length && nRes.tags[0x8825]) {
        gpsIfd = readIfdWithNext(view, tiffStart + nRes.tags[0x8825], tiffStart, le).tags;
      }
      if (nRes.nextOffset === nextOff) break;
      nextOff = nRes.nextOffset;
    }

    // DNG 裁剪后有效尺寸优先参考
    if (Array.isArray(ifd0[0xC620]) && ifd0[0xC620].length >= 2) {
      updateBestDim(bestDim, ifd0[0xC620][0], ifd0[0xC620][1]);
    }

    return {
      hasExif: Object.keys(ifd0).length > 0 || Object.keys(exifIfd).length > 0,
      ifd0: ifd0,
      exif: exifIfd,
      gps: gpsIfd,
      previews: previews,
      bestDim: bestDim
    };
  }

  // ---------- JPEG APP1 解析 ----------
  function parseJpegExifFromBuffer(buffer) {
    var view = new DataView(buffer);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xFFD8) {
      return { hasExif: false, reason: '非 JPEG 格式或不包含标准 EXIF 头' };
    }

    var offset = 2;
    while (offset + 4 < view.byteLength) {
      if (view.getUint8(offset) !== 0xFF) break;
      var marker = view.getUint8(offset + 1);
      if (marker === 0xDA || marker === 0xD9) break;
      var segLen = view.getUint16(offset + 2, false);
      if (marker === 0xE1 && readAscii(view, offset + 4, 6) === 'Exif') {
        var res = parseTiffBlock(view, offset + 10, 0);
        if (res && res.hasExif) return res;
        return { hasExif: false, reason: 'EXIF TIFF 头结构无效' };
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
    return { hasExif: false, reason: '该图片未检测到 EXIF 元数据（可能已被社交软件清除）' };
  }

  // ---------- Fujifilm RAF 解析（按偏移直接读取内嵌 JPEG + EXIF） ----------
  function parseFujiRaf(file, headView) {
    if (headView.byteLength < 96) {
      return Promise.resolve({ hasExif: false, reason: 'RAF 文件头不完整' });
    }
    var jpegOffset = headView.getUint32(84, false);
    var jpegLength = headView.getUint32(88, false);
    if (!jpegOffset || !jpegLength || jpegOffset + jpegLength > file.size) {
      return Promise.resolve({ hasExif: false, reason: 'RAF 内嵌 JPEG 偏移异常' });
    }
    return readSliceBuffer(file, jpegOffset, jpegLength).then(function (jpegBuf) {
      var parsed = parseJpegExifFromBuffer(jpegBuf);
      parsed.previews = [{ offset: jpegOffset, length: jpegLength }];
      parsed.formatLabel = 'Fujifilm RAF (RAW)';
      return parsed;
    });
  }

  // ---------- Canon CR3 (ISO BMFF) 解析：按顶层 box 跳过 mdat，仅读 moov/uuid ----------
  var UUID_CANON_META = '85c0b687820f11e08111f4ce462b6a48';
  var UUID_CANON_PRVW = 'eaf42b5e1c984b88b9fbb7dc406e4d16';

  function scanBoxes(view, start, end, onBox) {
    var pos = start;
    while (pos + 8 <= end) {
      var size = view.getUint32(pos, false);
      var type = readFourCC(view, pos + 4);
      var headerSize = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        var hi = view.getUint32(pos + 8, false);
        var lo = view.getUint32(pos + 12, false);
        size = hi * 4294967296 + lo;
        headerSize = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerSize || pos + size > end) break;
      onBox(type, pos + headerSize, pos + size);
      pos += size;
    }
  }

  function parseCanonCr3(file) {
    // 遍历文件顶层 box，只读取 moov 与 prvw uuid（跳过几十 MB 的 mdat 原始像素数据）
    var targetBoxes = [];
    var pos = 0;

    function walkTop() {
      if (pos + 8 > file.size) return Promise.resolve();
      return readSliceBuffer(file, pos, 32).then(function (buf) {
        var v = new DataView(buf);
        if (v.byteLength < 8) return;
        var size = v.getUint32(0, false);
        var type = readFourCC(v, 4);
        var headerSize = 8;
        if (size === 1 && v.byteLength >= 16) {
          size = v.getUint32(8, false) * 4294967296 + v.getUint32(12, false);
          headerSize = 16;
        } else if (size === 0) {
          size = file.size - pos;
        }
        if (size < headerSize) return;

        if (type === 'moov') {
          targetBoxes.push({ type: 'moov', start: pos, size: size });
        } else if (type === 'uuid' && v.byteLength >= headerSize + 16) {
          var u = readHex(v, headerSize, 16);
          if (u === UUID_CANON_PRVW || u === UUID_CANON_META) {
            targetBoxes.push({ type: 'uuid', uuid: u, start: pos, headerSize: headerSize, size: size });
          }
        }
        pos += size;
        return walkTop();
      });
    }

    return walkTop().then(function () {
      var result = {
        hasExif: false,
        ifd0: {},
        exif: {},
        gps: {},
        previews: [],
        bestDim: { width: 0, height: 0 },
        formatLabel: 'Canon CR3 (RAW)'
      };

      var chain = Promise.resolve();
      targetBoxes.forEach(function (box) {
        chain = chain.then(function () {
          // 单个元数据/预览 box 通常在几百 KB ~ 4 MB，上限保护 16 MB
          if (box.size > 16 * 1024 * 1024) return;
          return readSliceBuffer(file, box.start, box.size).then(function (buf) {
            var v = new DataView(buf);
            if (box.type === 'moov') {
              scanBoxes(v, 8, v.byteLength, function (t, s, e) {
                if (t === 'uuid' && s + 16 <= e) {
                  var u = readHex(v, s, 16);
                  if (u === UUID_CANON_META) {
                    scanBoxes(v, s + 16, e, function (ct, cs, ce) {
                      if (ct === 'CMT1') {
                        var p1 = parseTiffBlock(v, cs, box.start);
                        if (p1) {
                          Object.assign(result.ifd0, p1.ifd0);
                          updateBestDim(result.bestDim, p1.bestDim.width, p1.bestDim.height);
                          result.hasExif = true;
                        }
                      } else if (ct === 'CMT2') {
                        var p2 = parseTiffBlock(v, cs, box.start);
                        if (p2) {
                          // CMT2 的 IFD0 实际直接存放 ExifIFD 标签
                          Object.assign(result.exif, p2.ifd0, p2.exif);
                          updateBestDim(result.bestDim, p2.ifd0[0xA002], p2.ifd0[0xA003]);
                          result.hasExif = true;
                        }
                      } else if (ct === 'CMT4') {
                        var p4 = parseTiffBlock(v, cs, box.start);
                        if (p4) Object.assign(result.gps, p4.ifd0, p4.gps);
                      } else if (ct === 'THMB' && cs + 16 < ce) {
                        // THMB box 内部含缩略图 JPEG
                        var jpegPos = findJpegSoi(v, cs, Math.min(ce, cs + 64));
                        if (jpegPos >= 0) {
                          result.previews.push({ offset: box.start + jpegPos, length: ce - jpegPos });
                        }
                      }
                    });
                  }
                }
              });
            } else if (box.type === 'uuid' && box.uuid === UUID_CANON_PRVW) {
              // PRVW box 内嵌高清预览 JPEG
              var prvwStart = box.headerSize + 16;
              scanBoxes(v, prvwStart, v.byteLength, function (pt, ps, pe) {
                if (pt === 'PRVW' && ps + 16 < pe) {
                  var jPos = findJpegSoi(v, ps, Math.min(pe, ps + 64));
                  if (jPos >= 0) {
                    result.previews.push({ offset: box.start + jPos, length: pe - jPos });
                  }
                }
              });
            }
          });
        });
      });

      return chain.then(function () {
        if (!result.hasExif) result.reason = '未能从 CR3 文件中读取到 CMT1/CMT2 元数据';
        return result;
      });
    });
  }

  function findJpegSoi(view, start, end) {
    for (var i = start; i + 2 < end; i++) {
      if (view.getUint8(i) === 0xFF && view.getUint8(i + 1) === 0xD8 && view.getUint8(i + 2) === 0xFF) {
        return i;
      }
    }
    return -1;
  }

  // ---------- 挑选并验证最佳内嵌 JPEG 预览图 ----------
  function extractBestPreviewBlob(file, candidates) {
    if (!candidates || !candidates.length) return Promise.resolve(null);
    // 按体积降序排序，优先挑选最清晰的内嵌预览（忽略超过 25MB 的异常偏移）
    var sorted = candidates
      .filter(function (c) {
        return c && c.offset >= 0 && c.length > 1024 && c.length < 25 * 1024 * 1024 && c.offset + c.length <= file.size;
      })
      .sort(function (a, b) { return b.length - a.length; });

    var idx = 0;
    function tryNext() {
      if (idx >= sorted.length) return Promise.resolve(null);
      var cand = sorted[idx++];
      return readSliceBuffer(file, cand.offset, 4).then(function (magicBuf) {
        var mv = new DataView(magicBuf);
        if (mv.byteLength >= 3 && mv.getUint8(0) === 0xFF && mv.getUint8(1) === 0xD8 && mv.getUint8(2) === 0xFF) {
          return file.slice(cand.offset, cand.offset + cand.length, 'image/jpeg');
        }
        return tryNext();
      });
    }
    return tryNext();
  }

  // ---------- 统一多格式入口 ----------
  function parseAnyPhotoFile(file) {
    var ext = getFileExt(file.name);
    var label = RAW_FORMAT_LABELS[ext] || (ext ? ext.toUpperCase() : '图像文件');
    var isRaw = ['arw', 'cr2', 'cr3', 'nef', 'nrw', 'raf', 'dng', 'orf', 'rw2', 'pef', 'srw', '3fr', 'rwl'].indexOf(ext) >= 0;

    // 先读文件前 128 字节做格式签名嗅探
    return readSliceBuffer(file, 0, 128).then(function (sigBuf) {
      var sig = new DataView(sigBuf);

      // 1. Fujifilm RAF
      if (sig.byteLength >= 16 && readAscii(sig, 0, 16) === 'FUJIFILMCCD-RAW') {
        return parseFujiRaf(file, sig).then(function (r) {
          r.isRaw = true;
          r.formatLabel = 'Fujifilm RAF (RAW)';
          return r;
        });
      }

      // 2. Canon CR3 (ISO BMFF ftyp crx)
      if (sig.byteLength >= 12 && readFourCC(sig, 4) === 'ftyp' && readFourCC(sig, 8) === 'crx ') {
        return parseCanonCr3(file).then(function (r) {
          r.isRaw = true;
          return r;
        });
      }

      // 3. JPEG (0xFFD8)
      if (sig.byteLength >= 2 && sig.getUint16(0, false) === 0xFFD8) {
        var readLen = Math.min(file.size, 2 * 1024 * 1024);
        return readSliceBuffer(file, 0, readLen).then(function (buf) {
          var r = parseJpegExifFromBuffer(buf);
          r.isRaw = false;
          r.formatLabel = 'JPEG';
          return r;
        });
      }

      // 4. TIFF 系列 RAW（ARW / NEF / NRW / CR2 / DNG / ORF / RW2 / PEF / SRW / 3FR / RWL）
      if (isSupportedTiffHeader(sig, 0)) {
        // 先读前 8 MB（绝大多数相机 RAW 的 IFD0/ExifIFD/GPSIFD/SubIFD 均在此区间内）
        var chunkSize = Math.min(file.size, 8 * 1024 * 1024);
        return readSliceBuffer(file, 0, chunkSize).then(function (buf) {
          var view = new DataView(buf);
          var r = parseTiffBlock(view, 0, 0);
          if (!r) return { hasExif: false, isRaw: isRaw, formatLabel: label, reason: '无法解析 TIFF RAW 结构' };
          // 如果 ExifIFD 偏移超出 8MB（极少数特殊文件），再补读完整头部
          if (!Object.keys(r.exif).length && r.ifd0[0x8769] && r.ifd0[0x8769] >= chunkSize && file.size <= 160 * 1024 * 1024) {
            return readSliceBuffer(file, 0, file.size).then(function (fullBuf) {
              var r2 = parseTiffBlock(new DataView(fullBuf), 0, 0) || r;
              r2.isRaw = true;
              r2.formatLabel = label;
              return r2;
            });
          }
          r.isRaw = true;
          r.formatLabel = label;
          return r;
        });
      }

      return {
        hasExif: false,
        isRaw: isRaw,
        formatLabel: label,
        reason: isRaw
          ? ('暂未识别此 ' + label + ' 内部封装结构，请确认文件完整')
          : '该文件格式不含标准 EXIF（仅支持 JPEG 与主流相机 RAW 格式）'
      };
    });
  }

  function dmsToDecimal(dms, ref) {
    if (!Array.isArray(dms) || dms.length < 3) return null;
    var val = dms[0] + dms[1] / 60 + dms[2] / 3600;
    if (ref === 'S' || ref === 'W') val = -val;
    return isFinite(val) ? val : null;
  }

  function mapExposureProgram(code) {
    var map = { 0: '未定义', 1: '手动 (M)', 2: '程序自动 (P)', 3: '光圈优先 (A/Av)', 4: '快门优先 (S/Tv)', 5: '创意程序', 6: '运动模式', 7: '人像模式', 8: '风光模式' };
    return map[code] || '—';
  }

  function mapMeteringMode(code) {
    var map = { 1: '平均测光', 2: '中央重点平均', 3: '点测光', 4: '多点测光', 5: '评价/矩阵测光', 6: '局部测光' };
    return map[code] || '—';
  }

  function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    return Math.round(bytes / 1024) + ' KB';
  }

  function render(mount, ctx) {
    var currentObjectUrl = null;
    var currentFile = null;
    var currentImgEl = null;
    var currentIsRaw = false;
    var currentSummary = '';

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">本地 EXIF 元数据查看器</h1>' +
          '</div>' +
          '<p class="page-subtitle">纯浏览器本地解析 JPEG 与主流相机 RAW（ARW / CR2 / CR3 / NEF / RAF / DNG / ORF / RW2 / PEF），自动提取内嵌预览图且图片绝不上传。</p>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">选择或拖入本地照片 / RAW 原片</h2>' +
              '</div>' +
              '<span class="card-meta">按需切片读取 · 零隐私上传</span>' +
            '</div>' +

            '<div class="drop-zone" id="exifDropZone" tabindex="0" role="button" aria-label="点击或拖拽选择照片或 RAW 文件">' +
              '<input type="file" id="exifFileInput" accept=".jpg,.jpeg,.arw,.cr2,.cr3,.nef,.nrw,.raf,.dng,.orf,.rw2,.pef,.srw,.3fr,.rwl,.png,.webp,image/*" hidden />' +
              '<div class="drop-zone-icon" aria-hidden="true">🖼</div>' +
              '<div class="drop-zone-title">点击选择文件，或将 JPG / RAW 原片拖到此处</div>' +
              '<div class="drop-zone-sub">支持索尼 ARW · 佳能 CR2/CR3 · 尼康 NEF/NRW · 富士 RAF · 通用 DNG · 奥林巴斯 ORF · 松下 RW2 · 宾得 PEF · 哈苏 3FR</div>' +
            '</div>' +

            '<div class="exif-preview-box" id="exifPreviewBox" style="display:none;">' +
              '<img id="exifPreviewImg" alt="已选择照片预览" />' +
              '<div class="exif-preview-meta" id="exifFileMeta"></div>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span>核心拍摄参数</span>' +
              '<span class="ev-chip info" id="exifStatusChip">等待导入文件</span>' +
            '</div>' +
            '<div class="hero-speed" id="exifHeroTitle" style="font-size:clamp(22px,2.8vw,32px);">请先选择一张照片或 RAW</div>' +
            '<div class="hero-secondary" id="exifHeroSub">导入后将自动解析机型、镜头、焦距、光圈、快门、ISO 及 RAW 内嵌预览图</div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell"><span class="metric-label">焦距</span><span class="metric-val" id="exFocal">—</span></div>' +
              '<div class="metric-cell"><span class="metric-label">光圈</span><span class="metric-val" id="exAp">—</span></div>' +
              '<div class="metric-cell"><span class="metric-label">快门</span><span class="metric-val" id="exSh">—</span></div>' +
              '<div class="metric-cell"><span class="metric-label">ISO</span><span class="metric-val" id="exIso">—</span></div>' +
              '<div class="metric-cell"><span class="metric-label">曝光补偿</span><span class="metric-val" id="exBias">—</span></div>' +
              '<div class="metric-cell"><span class="metric-label">分辨率</span><span class="metric-val" id="exRes">—</span></div>' +
            '</div>' +

            '<div class="scene-tip" id="exifGpsTip"><strong>隐私与性能说明：</strong>对于几十 MB 的 RAW 原片，仅在浏览器本地切片读取头部元数据与内嵌预览图，毫秒级完成且永不上传网络。</div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnCopyWatermark" disabled>复制水印参数文案</button>' +
              '<button type="button" class="btn" id="btnExportClean" disabled>导出无 EXIF 脱敏副本</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +

      '<section class="card" id="exifDetailCard" style="margin-top:18px;display:none;">' +
        '<div class="card-header">' +
          '<div class="card-title-group">' +
            '<span class="step-tag">EXIF</span>' +
            '<h2 class="card-title">完整元数据明细</h2>' +
          '</div>' +
          '<span class="card-meta" id="exifFormatMeta"></span>' +
        '</div>' +
        '<div id="exifDetailTable"></div>' +
      '</section>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var dropZone = $('exifDropZone');
    var fileInput = $('exifFileInput');
    var previewBox = $('exifPreviewBox');
    var previewImg = $('exifPreviewImg');
    var btnCopy = $('btnCopyWatermark');
    var btnExport = $('btnExportClean');

    function cleanupObjectUrl() {
      if (currentObjectUrl) {
        URL.revokeObjectURL(currentObjectUrl);
        currentObjectUrl = null;
      }
    }

    function loadPreviewBlob(blob, file, knownDim) {
      cleanupObjectUrl();
      currentImgEl = null;
      btnExport.disabled = true;

      if (!blob) {
        previewBox.style.display = 'none';
        return;
      }

      currentObjectUrl = URL.createObjectURL(blob);
      previewImg.src = currentObjectUrl;
      previewBox.style.display = 'flex';

      var img = new Image();
      img.onload = function () {
        currentImgEl = img;
        btnExport.disabled = false;
        btnExport.textContent = currentIsRaw ? '导出无 EXIF 预览 JPG' : '导出无 EXIF 脱敏副本';
        var w = (knownDim && knownDim.width > 0) ? knownDim.width : img.naturalWidth;
        var h = (knownDim && knownDim.height > 0) ? knownDim.height : img.naturalHeight;
        var mp = ((w * h) / 1e6).toFixed(1);
        $('exRes').textContent = w + '×' + h;
        $('exifFileMeta').textContent =
          file.name + ' · ' + formatBytes(file.size) + ' · ' + mp + ' MP' +
          (currentIsRaw ? ('（预览图 ' + img.naturalWidth + '×' + img.naturalHeight + '）') : '');
      };
      img.onerror = function () {
        previewBox.style.display = 'none';
      };
      img.src = currentObjectUrl;
    }

    function handleFile(file) {
      if (!file) return;
      currentFile = file;
      currentImgEl = null;
      btnCopy.disabled = true;
      btnExport.disabled = true;
      $('exifStatusChip').className = 'ev-chip info';
      $('exifStatusChip').textContent = '解析中...';
      $('exRes').textContent = '—';

      parseAnyPhotoFile(file).then(function (parsed) {
        currentIsRaw = !!parsed.isRaw;
        renderParsed(file, parsed);

        if (parsed.isRaw) {
          extractBestPreviewBlob(file, parsed.previews).then(function (previewBlob) {
            if (previewBlob) {
              loadPreviewBlob(previewBlob, file, parsed.bestDim);
            } else {
              previewBox.style.display = 'none';
            }
          });
        } else {
          loadPreviewBlob(file, file, parsed.bestDim);
        }
      }).catch(function (err) {
        $('exifStatusChip').className = 'ev-chip warn';
        $('exifStatusChip').textContent = '读取失败';
        $('exifHeroTitle').textContent = file.name;
        $('exifHeroSub').textContent = '文件解析出错：' + (err && err.message ? err.message : '未知错误');
      });
    }

    function renderParsed(file, parsed) {
      var fmt = parsed.formatLabel || '未知格式';
      $('exifFormatMeta').textContent = fmt + ' · ' + formatBytes(file.size);
      $('exifFileMeta').textContent = file.name + ' · ' + formatBytes(file.size) + ' · ' + fmt;

      if (!parsed.hasExif) {
        $('exifStatusChip').className = 'ev-chip warn';
        $('exifStatusChip').textContent = '无 EXIF 信息';
        $('exifHeroTitle').textContent = file.name;
        $('exifHeroSub').textContent = parsed.reason || '未检测到 EXIF 元数据';
        ['exFocal', 'exAp', 'exSh', 'exIso', 'exBias'].forEach(function (id) { $(id).textContent = '—'; });
        $('exifGpsTip').innerHTML = '<strong>未检测到 EXIF：</strong>' + escapeHtml(parsed.reason || '无元数据') + '。';
        $('exifDetailCard').style.display = 'none';
        currentSummary = '';
        btnCopy.disabled = true;
        return;
      }

      var i0 = parsed.ifd0 || {};
      var ex = parsed.exif || {};
      var gps = parsed.gps || {};

      var make = i0[0x010F] || '';
      var model = i0[0x0110] || '';
      var cameraTitle = model
        ? (make && model.toLowerCase().indexOf(make.toLowerCase()) === -1 ? (make + ' ' + model) : model)
        : (make || '未知机型');
      var lens = ex[0xA434] || i0[0xA434] || '';
      var focal = typeof ex[0x920A] === 'number' ? Math.round(ex[0x920A] * 10) / 10 : null;
      var focal35 = typeof ex[0xA405] === 'number' && ex[0xA405] > 0 ? ex[0xA405] : null;
      var fNum = typeof ex[0x829D] === 'number' ? Math.round(ex[0x829D] * 10) / 10 : null;
      var expTime = typeof ex[0x829A] === 'number' ? ex[0x829A] : null;
      var isoRaw = ex[0x8827] || ex[0x8833] || i0[0x0017];
      var iso = Array.isArray(isoRaw) ? isoRaw[0] : isoRaw;
      var bias = typeof ex[0x9204] === 'number' ? ex[0x9204] : null;
      var dateStr = ex[0x9003] || i0[0x0132] || '—';

      if (parsed.bestDim && parsed.bestDim.width > 0 && parsed.bestDim.height > 0) {
        $('exRes').textContent = parsed.bestDim.width + '×' + parsed.bestDim.height;
      }

      $('exifStatusChip').className = 'ev-chip ok';
      $('exifStatusChip').textContent = parsed.isRaw ? (fmt + ' 解析成功') : 'EXIF 解析成功';
      $('exifHeroTitle').textContent = cameraTitle;
      $('exifHeroSub').innerHTML =
        '<span>镜头：<strong>' + escapeHtml(lens || '未记录镜头型号') + '</strong></span>' +
        '<span>拍摄时间：<strong>' + escapeHtml(dateStr) + '</strong></span>';

      $('exFocal').textContent = focal != null ? (focal + ' mm' + (focal35 && Math.abs(focal35 - focal) >= 2 ? ' (等效' + focal35 + ')' : '')) : '—';
      $('exAp').textContent = fNum != null ? ('f/' + fNum) : '—';
      $('exSh').textContent = expTime != null ? M.formatShutter(expTime, { precise: true }) : '—';
      $('exIso').textContent = iso != null ? ('ISO ' + iso) : '—';
      $('exBias').textContent = bias != null ? ((bias > 0 ? '+' : '') + bias.toFixed(1) + ' EV') : '—';

      var lat = dmsToDecimal(gps[0x0002], gps[0x0001]);
      var lng = dmsToDecimal(gps[0x0004], gps[0x0003]);
      var alt = typeof gps[0x0006] === 'number' ? gps[0x0006] : null;
      if (lat !== null && lng !== null) {
        $('exifGpsTip').innerHTML =
          '<strong>检测到 GPS 位置信息：</strong>纬度 ' + lat.toFixed(5) + '，经度 ' + lng.toFixed(5) +
          (alt !== null ? '，海拔 ' + Math.round(alt) + ' m' : '') +
          '。公开发布前建议点击下方按钮导出无 EXIF 脱敏副本。';
      } else {
        $('exifGpsTip').innerHTML =
          '<strong>解析完成（' + escapeHtml(fmt) + '）：</strong>未检测到 GPS 经纬度坐标；' +
          (parsed.isRaw ? '已自动从 RAW 文件中提取内嵌预览图（如存在），可一键导出无 EXIF 预览 JPG。' : '所有解析均在本地完成。');
      }

      var parts = [cameraTitle];
      if (lens) parts.push(lens);
      if (focal != null) parts.push(focal + 'mm');
      if (fNum != null) parts.push('f/' + fNum);
      if (expTime != null) parts.push(M.formatShutter(expTime, { precise: true }));
      if (iso != null) parts.push('ISO ' + iso);
      currentSummary = parts.join(' · ');
      btnCopy.disabled = false;

      var rows = [
        ['文件格式', fmt],
        ['文件体积', formatBytes(file.size)],
        ['相机品牌', make || '—'],
        ['相机型号', model || '—'],
        ['镜头型号', lens || '—'],
        ['拍摄时间', dateStr],
        ['曝光模式', mapExposureProgram(ex[0x8822])],
        ['测光模式', mapMeteringMode(ex[0x9207])],
        ['白平衡', ex[0xA403] === 0 ? '自动' : (ex[0xA403] === 1 ? '手动' : '—')],
        ['闪光灯', typeof ex[0x9209] === 'number' ? ((ex[0x9209] & 1) ? '已触发' : '未触发') : '—'],
        ['色彩空间', ex[0xA001] === 1 ? 'sRGB' : (ex[0xA001] === 65535 ? '未校准 / AdobeRGB' : '—')],
        ['固件 / 软件', i0[0x0131] || '—'],
        ['GPS 坐标', lat !== null && lng !== null ? (lat.toFixed(6) + ', ' + lng.toFixed(6)) : '无']
      ];

      $('exifDetailCard').style.display = 'block';
      $('exifDetailTable').innerHTML =
        '<div class="table-wrap"><table class="ref-table"><thead><tr><th>元数据字段</th><th>解析值</th></tr></thead><tbody>' +
        rows.map(function (r) {
          return '<tr><td>' + escapeHtml(r[0]) + '</td><td style="text-align:left;">' + escapeHtml(r[1]) + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    dropZone.addEventListener('click', function () { fileInput.click(); });
    dropZone.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fileInput.click(); }
    });
    fileInput.addEventListener('change', function () {
      if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
    });
    dropZone.addEventListener('dragover', function (ev) {
      ev.preventDefault();
      dropZone.classList.add('is-dragover');
    });
    dropZone.addEventListener('dragleave', function () {
      dropZone.classList.remove('is-dragover');
    });
    dropZone.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dropZone.classList.remove('is-dragover');
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0]) {
        handleFile(ev.dataTransfer.files[0]);
      }
    });

    btnCopy.addEventListener('click', function () {
      if (currentSummary) ctx.copy(currentSummary, '已复制拍摄参数水印文案');
    });

    btnExport.addEventListener('click', function () {
      if (!currentImgEl || !currentFile) return;
      var canvas = document.createElement('canvas');
      canvas.width = currentImgEl.naturalWidth;
      canvas.height = currentImgEl.naturalHeight;
      var c2d = canvas.getContext('2d');
      c2d.drawImage(currentImgEl, 0, 0);
      canvas.toBlob(function (blob) {
        if (!blob) { ctx.toast('导出失败'); return; }
        var a = document.createElement('a');
        var cleanName = currentFile.name.replace(/\.[^.]+$/, '') + '_clean.jpg';
        var url = URL.createObjectURL(blob);
        a.href = url;
        a.download = cleanName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        ctx.toast('已导出无 EXIF 脱敏 JPG：' + cleanName);
      }, 'image/jpeg', 0.94);
    });

    return function cleanup() {
      cleanupObjectUrl();
    };
  }

  // 暴露解析器供单元测试与复用
  root.PhotoExifParser = {
    parseAnyPhotoFile: parseAnyPhotoFile,
    parseJpegExifFromBuffer: parseJpegExifFromBuffer,
    parseTiffBlock: parseTiffBlock
  };

  root.PhotoToolbox.registerTool({
    id: 'exif',
    name: '本地 EXIF 查看器',
    shortDesc: 'JPG / RAW 解析 · 脱敏',
    category: '器材存储',
    homeDesc: '纯浏览器本地解析 JPEG 与主流相机 RAW（ARW / CR2 / CR3 / NEF / RAF / DNG / ORF / RW2）的拍摄参数与内嵌预览图。',
    highlights: '支持主流 RAW · 零上传 · 脱敏导出',
    icon: 'ⓘ',
    group: 'ready',
    render: render
  });
})(window);
