/**
 * Dependency-free ISO/IEC 18004 QR Code Generator (Byte Mode, Error Correction Level L, Versions 1–6).
 * Exports window.BlokkskuddQR = { encodeMatrix(text), renderSvg(text, size) }
 */
(function (root) {
  "use strict";

  // GF(256) with primitive polynomial 0x11D
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(data.length + ecLen);
    rem.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = rem[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          rem[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return Array.from(rem.slice(data.length));
  }

  // Version specs for EC Level L (Versions 1..6)
  // blocks: number of equal blocks; dataPerBlock, ecPerBlock
  const VERSIONS_L = [
    { ver: 1, size: 21, totalData: 19, blocks: 1, dataPerBlock: 19, ecPerBlock: 7, align: [] },
    { ver: 2, size: 25, totalData: 34, blocks: 1, dataPerBlock: 34, ecPerBlock: 10, align: [6, 18] },
    { ver: 3, size: 29, totalData: 55, blocks: 1, dataPerBlock: 55, ecPerBlock: 15, align: [6, 22] },
    { ver: 4, size: 33, totalData: 80, blocks: 1, dataPerBlock: 80, ecPerBlock: 20, align: [6, 26] },
    { ver: 5, size: 37, totalData: 108, blocks: 1, dataPerBlock: 108, ecPerBlock: 26, align: [6, 30] },
    { ver: 6, size: 41, totalData: 136, blocks: 2, dataPerBlock: 68, ecPerBlock: 18, align: [6, 34] },
  ];

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(String(str)));
    }
    const s = unescape(encodeURIComponent(String(str)));
    const out = [];
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  function buildCodewords(bytes) {
    // 4 bits mode + 8 bits len = 12 bits overhead -> needs ceil((12 + 8*N)/8) <= totalData
    let spec = null;
    for (const v of VERSIONS_L) {
      if (bytes.length + 2 <= v.totalData) {
        spec = v;
        break;
      }
    }
    if (!spec) {
      throw new Error("QR payload too long (max 134 bytes)");
    }

    const bits = [];
    const pushBits = (val, count) => {
      for (let i = count - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);

    const maxBits = spec.totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byteVal = 0;
      for (let b = 0; b < 8; b++) byteVal = (byteVal << 1) | bits[i + b];
      data.push(byteVal);
    }
    const pads = [0xec, 0x11];
    let pi = 0;
    while (data.length < spec.totalData) {
      data.push(pads[pi++ % 2]);
    }

    // Split into blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < spec.blocks; b++) {
      const blk = data.slice(offset, offset + spec.dataPerBlock);
      offset += spec.dataPerBlock;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEC(blk, spec.ecPerBlock));
    }

    const interleaved = [];
    for (let i = 0; i < spec.dataPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) interleaved.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) interleaved.push(ecBlocks[b][i]);
    }

    const bitStream = [];
    for (const cw of interleaved) {
      for (let i = 7; i >= 0; i--) bitStream.push((cw >> i) & 1);
    }
    // Reminder bits: 0 for V1, 7 for V2..V6
    const remBits = spec.ver === 1 ? 0 : 7;
    for (let i = 0; i < remBits; i++) bitStream.push(0);

    return { spec, bitStream };
  }

  function createEmptyMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, isFunc, ox, oy) {
    const size = mat.length;
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const x = ox + dx;
        const y = oy + dy;
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        isFunc[y][x] = 1;
        if (dx === -1 || dx === 7 || dy === -1 || dy === 7) {
          mat[y][x] = 0;
        } else if (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)) {
          mat[y][x] = 1;
        } else {
          mat[y][x] = 0;
        }
      }
    }
  }

  function placeAlignment(mat, isFunc, cx, cy) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        isFunc[y][x] = 1;
        mat[y][x] = (Math.max(Math.abs(dx), Math.abs(dy)) === 2 || (dx === 0 && dy === 0)) ? 1 : 0;
      }
    }
  }

  function buildFunctionPatterns(spec) {
    const size = spec.size;
    const mat = createEmptyMatrix(size);
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    placeFinder(mat, isFunc, 0, 0);
    placeFinder(mat, isFunc, size - 7, 0);
    placeFinder(mat, isFunc, 0, size - 7);

    // Alignment patterns
    for (const cy of spec.align) {
      for (const cx of spec.align) {
        if (isFunc[cy][cx]) continue;
        placeAlignment(mat, isFunc, cx, cy);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      const bit = (i % 2 === 0) ? 1 : 0;
      if (!isFunc[6][i]) { isFunc[6][i] = 1; mat[6][i] = bit; }
      if (!isFunc[i][6]) { isFunc[i][6] = 1; mat[i][6] = bit; }
    }

    // Dark module & reserve format info strips
    isFunc[size - 8][8] = 1;
    mat[size - 8][8] = 1;
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      isFunc[8][size - 1 - i] = 1;
      isFunc[size - 1 - i][8] = 1;
    }
    return { mat, isFunc };
  }

  function placeDataBits(mat, isFunc, bitStream) {
    const size = mat.length;
    let bi = 0;
    let up = true;
    for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (let step = 0; step < size; step++) {
        const y = up ? (size - 1 - step) : step;
        for (let k = 0; k < 2; k++) {
          const x = rightCol - k;
          if (!isFunc[y][x]) {
            mat[y][x] = bi < bitStream.length ? bitStream[bi++] : 0;
          }
        }
      }
      up = !up;
    }
  }

  function maskFn(maskId, r, c) {
    switch (maskId) {
      case 0: return ((r + c) % 2) === 0;
      case 1: return (r % 2) === 0;
      case 2: return (c % 3) === 0;
      case 3: return ((r + c) % 3) === 0;
      case 4: return ((Math.floor(r / 2) + Math.floor(c / 3)) % 2) === 0;
      case 5: return (((r * c) % 2) + ((r * c) % 3)) === 0;
      case 6: return ((((r * c) % 2) + ((r * c) % 3)) % 2) === 0;
      case 7: return ((((r + c) % 2) + ((r * c) % 3)) % 2) === 0;
      default: return false;
    }
  }

  function formatInfoBits(maskId) {
    // EC Level L = 01
    const data = (0b01 << 3) | (maskId & 7);
    let rem = data << 10;
    const gen = 0x537;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= gen << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function applyFormatInfo(mat, maskId) {
    const size = mat.length;
    const fmt = formatInfoBits(maskId);
    for (let i = 0; i < 15; i++) {
      const bit = (fmt >> i) & 1;
      // Copy 1: around top-left finder (bits 0..14)
      if (i < 6) mat[i][8] = bit;
      else if (i === 6) mat[7][8] = bit;
      else if (i === 7) mat[8][8] = bit;
      else if (i === 8) mat[8][7] = bit;
      else mat[8][14 - i] = bit;

      // Copy 2: top-right horizontal (0..7) + bottom-left vertical (8..14)
      if (i < 8) mat[8][size - 1 - i] = bit;
      else mat[size - 15 + i][8] = bit;
    }
  }

  function computePenalty(mat) {
    const n = mat.length;
    let pen = 0;

    // Rule 1: runs >= 5 in row/col
    for (let y = 0; y < n; y++) {
      let runCol = mat[y][0];
      let runLen = 1;
      let runColV = mat[0][y];
      let runLenV = 1;
      for (let x = 1; x < n; x++) {
        if (mat[y][x] === runCol) {
          runLen++;
          if (runLen === 5) pen += 3;
          else if (runLen > 5) pen += 1;
        } else {
          runCol = mat[y][x];
          runLen = 1;
        }
        if (mat[x][y] === runColV) {
          runLenV++;
          if (runLenV === 5) pen += 3;
          else if (runLenV > 5) pen += 1;
        } else {
          runColV = mat[x][y];
          runLenV = 1;
        }
      }
    }

    // Rule 2: 2x2 blocks
    for (let y = 0; y < n - 1; y++) {
      for (let x = 0; x < n - 1; x++) {
        const c = mat[y][x];
        if (c === mat[y][x + 1] && c === mat[y + 1][x] && c === mat[y + 1][x + 1]) pen += 3;
      }
    }

    // Rule 4: dark ratio deviation
    let dark = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (mat[y][x]) dark++;
      }
    }
    const pct = (dark * 100) / (n * n);
    const k = Math.floor(Math.abs(pct - 50) / 5);
    pen += k * 10;
    return pen;
  }

  function encodeMatrix(text) {
    const bytes = toUtf8Bytes(text);
    const { spec, bitStream } = buildCodewords(bytes);
    const { mat: baseMat, isFunc } = buildFunctionPatterns(spec);
    placeDataBits(baseMat, isFunc, bitStream);

    let bestMat = null;
    let bestPen = Infinity;
    for (let maskId = 0; maskId < 8; maskId++) {
      const cand = baseMat.map((row) => Int8Array.from(row));
      for (let r = 0; r < spec.size; r++) {
        for (let c = 0; c < spec.size; c++) {
          if (!isFunc[r][c] && maskFn(maskId, r, c)) {
            cand[r][c] ^= 1;
          }
        }
      }
      applyFormatInfo(cand, maskId);
      const pen = computePenalty(cand);
      if (pen < bestPen) {
        bestPen = pen;
        bestMat = cand;
      }
    }
    return bestMat.map((row) => Array.from(row));
  }

  function renderSvg(text, pxSize = 200) {
    const mat = encodeMatrix(text);
    const n = mat.length;
    const quiet = 3;
    const total = n + quiet * 2;
    let paths = "";
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (mat[y][x] === 1) {
          paths += `M${x + quiet},${y + quiet}h1v1h-1z`;
        }
      }
    }
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pxSize}" height="${pxSize}" shape-rendering="crispEdges" role="img" aria-label="QR-kode for mobilkontroller">` +
      `<rect width="${total}" height="${total}" fill="#ffffff" rx="2"/>` +
      `<path d="${paths}" fill="#0f172a"/>` +
      `</svg>`
    );
  }

  const api = { encodeMatrix, renderSvg };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.BlokkskuddQR = api;
})(typeof window !== "undefined" ? window : globalThis);
