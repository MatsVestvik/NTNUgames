/**
 * Blokkskudd WebGL1 3D Renderer
 * Dependency-free voxel-style FPS renderer with procedural textures,
 * static map batching, directional + fog shading, voxel players,
 * 3D tracers, hardpoint beacons, and animated first-person viewmodels.
 */
(function () {
  "use strict";

  const VS_SRC = `
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute vec2 aUv;

    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;

    varying vec3 vNorm;
    varying vec2 vUv;
    varying float vDist;
    varying vec3 vWorldPos;

    void main() {
      vec4 worldPos = uModel * vec4(aPos, 1.0);
      vec4 viewPos = uView * worldPos;
      gl_Position = uProj * viewPos;
      vNorm = mat3(uModel) * aNorm;
      vUv = aUv;
      vDist = length(viewPos.xyz);
      vWorldPos = worldPos.xyz;
    }
  `;

  const FS_SRC = `
    precision mediump float;

    varying vec3 vNorm;
    varying vec2 vUv;
    varying float vDist;
    varying vec3 vWorldPos;

    uniform sampler2D uTex;
    uniform vec3 uColor;
    uniform float uAlpha;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    uniform float uUnlit;

    void main() {
      vec4 texel = texture2D(uTex, vUv);
      vec3 base = texel.rgb * uColor;

      if (uUnlit > 0.5) {
        gl_FragColor = vec4(base, texel.a * uAlpha);
        return;
      }

      vec3 n = normalize(vNorm);
      vec3 sunDir = normalize(vec3(0.45, 0.85, 0.32));
      float ndotl = max(dot(n, sunDir), 0.0);
      // Distinct Krunker-style side shading boost
      float hemi = 0.52 + 0.14 * n.y + 0.06 * abs(n.x);
      vec3 lit = base * (hemi + ndotl * 0.56);

      float fogFactor = clamp((vDist - uFogNear) / max(1.0, (uFogFar - uFogNear)), 0.0, 0.85);
      vec3 finalRgb = mix(lit, uFogColor, fogFactor);
      gl_FragColor = vec4(finalRgb, texel.a * uAlpha);
    }
  `;

  // Unit cube faces (pos[3], norm[3], uv[2]) centered at origin, size 1x1x1
  const CUBE_FACES = [
    // +Z front
    { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    // -Z back
    { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
    // +X right
    { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    // -X left
    { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    // +Y top
    { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    // -Y bottom
    { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  ];
  const QUAD_UV = [[0, 1], [1, 1], [1, 0], [0, 0]];
  const QUAD_IDX = [0, 1, 2, 0, 2, 3];

  function hexToRgb(hex) {
    const clean = String(hex || "#ffffff").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "f");
    const num = parseInt(full, 16) || 0xffffff;
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  // ---------------- Matrix4 Helpers (column-major Float32Array) ----------------
  function mat4Identity(out) {
    const o = out || new Float32Array(16);
    o.fill(0);
    o[0] = o[5] = o[10] = o[15] = 1;
    return o;
  }

  function mat4Perspective(out, fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1.0 / (near - far);
    out.fill(0);
    out[0] = f / Math.max(0.1, aspect);
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }

  function mat4LookAt(out, eye, center, up) {
    let zx = eye[0] - center[0];
    let zy = eye[1] - center[1];
    let zz = eye[2] - center[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  }

  function mat4Mul(out, a, b) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function mat4Translate(m, x, y, z) {
    m[12] += m[0] * x + m[4] * y + m[8] * z;
    m[13] += m[1] * x + m[5] * y + m[9] * z;
    m[14] += m[2] * x + m[6] * y + m[10] * z;
    m[15] += m[3] * x + m[7] * y + m[11] * z;
    return m;
  }

  function mat4RotateY(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    m[0] = a00 * c - a20 * s; m[1] = a01 * c - a21 * s; m[2] = a02 * c - a22 * s; m[3] = a03 * c - a23 * s;
    m[8] = a00 * s + a20 * c; m[9] = a01 * s + a21 * c; m[10] = a02 * s + a22 * c; m[11] = a03 * s + a23 * c;
    return m;
  }

  function mat4RotateX(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    const a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11];
    m[4] = a10 * c + a20 * s; m[5] = a11 * c + a21 * s; m[6] = a12 * c + a22 * s; m[7] = a13 * c + a23 * s;
    m[8] = a20 * c - a10 * s; m[9] = a21 * c - a11 * s; m[10] = a22 * c - a12 * s; m[11] = a23 * c - a13 * s;
    return m;
  }

  function mat4RotateZ(m, rad) {
    const s = Math.sin(rad), c = Math.cos(rad);
    const a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3];
    const a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7];
    m[0] = a00 * c + a10 * s; m[1] = a01 * c + a11 * s; m[2] = a02 * c + a12 * s; m[3] = a03 * c + a13 * s;
    m[4] = a10 * c - a00 * s; m[5] = a11 * c - a01 * s; m[6] = a12 * c - a02 * s; m[7] = a13 * c - a03 * s;
    return m;
  }

  function mat4Scale(m, sx, sy, sz) {
    m[0] *= sx; m[1] *= sx; m[2] *= sx; m[3] *= sx;
    m[4] *= sy; m[5] *= sy; m[6] *= sy; m[7] *= sy;
    m[8] *= sz; m[9] *= sz; m[10] *= sz; m[11] *= sz;
    return m;
  }

  // ---------------- Procedural Textures ----------------
  function makeProceduralTextures(gl) {
    const specs = [
      "solid", "sandstone", "crate", "concrete", "stone", "grass", "hazard",
      "container_red", "container_blue", "container_yellow", "container_teal",
      "floor_sand", "floor_asphalt", "floor_tile",
    ];
    const out = {};
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");

    // Deterministic noise helper
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (const id of specs) {
      if (id === "solid") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 128, 128);
      } else if (id === "sandstone") {
        ctx.fillStyle = "#d9b98b";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 420; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(255,245,220,0.22)" : "rgba(155,112,62,0.18)";
          ctx.fillRect(rnd() * 124, rnd() * 124, 4 + rnd() * 6, 3 + rnd() * 4);
        }
        ctx.strokeStyle = "rgba(120,82,42,0.35)";
        ctx.lineWidth = 3;
        for (let y = 0; y < 128; y += 32) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
          const off = (y / 32) % 2 === 0 ? 0 : 32;
          for (let x = off; x < 128; x += 64) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 32); ctx.stroke();
          }
        }
      } else if (id === "crate") {
        ctx.fillStyle = "#a16227";
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = "#b47333";
        ctx.fillRect(10, 10, 108, 108);
        ctx.strokeStyle = "#6b3c11";
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, 118, 118);
        ctx.beginPath(); ctx.moveTo(10, 10); ctx.lineTo(118, 118); ctx.stroke();
        ctx.lineWidth = 2;
        for (let y = 24; y < 112; y += 22) {
          ctx.beginPath(); ctx.moveTo(10, y); ctx.lineTo(118, y); ctx.stroke();
        }
      } else if (id === "concrete") {
        ctx.fillStyle = "#64748b";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 500; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.09)" : "rgba(15,23,42,0.12)";
          ctx.fillRect(rnd() * 124, rnd() * 124, 4, 4);
        }
        ctx.strokeStyle = "rgba(30,41,59,0.5)";
        ctx.lineWidth = 3;
        ctx.strokeRect(2, 2, 124, 124);
        ctx.beginPath(); ctx.moveTo(0, 64); ctx.lineTo(128, 64); ctx.stroke();
      } else if (id === "stone") {
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 320; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.15)" : "rgba(51,65,85,0.14)";
          ctx.fillRect(rnd() * 120, rnd() * 120, 6, 4);
        }
        ctx.strokeStyle = "rgba(51,65,85,0.45)";
        ctx.lineWidth = 2;
        for (let y = 0; y < 128; y += 32) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke();
          for (let x = ((y / 32) % 2) * 32; x < 128; x += 64) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 32); ctx.stroke();
          }
        }
      } else if (id === "grass") {
        ctx.fillStyle = "#16a34a";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 550; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "#22c55e" : "#15803d";
          ctx.fillRect(rnd() * 125, rnd() * 125, 3, 5);
        }
      } else if (id === "hazard") {
        ctx.fillStyle = "#facc15";
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = "#1e293b";
        for (let x = -128; x < 256; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x + 16, 0);
          ctx.lineTo(x + 144, 128);
          ctx.lineTo(x + 128, 128);
          ctx.closePath();
          ctx.fill();
        }
      } else if (id.startsWith("container_")) {
        const pal = {
          container_red: ["#dc2626", "#991b1b", "#f87171"],
          container_blue: ["#2563eb", "#1e40af", "#60a5fa"],
          container_yellow: ["#d97706", "#92400e", "#fbbf24"],
          container_teal: ["#0d9488", "#115e59", "#2dd4bf"],
        }[id];
        ctx.fillStyle = pal[0];
        ctx.fillRect(0, 0, 128, 128);
        for (let x = 0; x < 128; x += 16) {
          ctx.fillStyle = pal[1];
          ctx.fillRect(x, 0, 6, 128);
          ctx.fillStyle = pal[2];
          ctx.fillRect(x + 6, 0, 3, 128);
        }
        ctx.strokeStyle = pal[1];
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, 120, 120);
      } else if (id === "floor_sand") {
        ctx.fillStyle = "#e2caa2";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 400; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.22)" : "rgba(180,130,70,0.16)";
          ctx.fillRect(rnd() * 125, rnd() * 125, 3, 3);
        }
        ctx.strokeStyle = "rgba(160,120,70,0.18)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 126, 126);
      } else if (id === "floor_asphalt") {
        ctx.fillStyle = "#334155";
        ctx.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 500; i++) {
          ctx.fillStyle = rnd() > 0.5 ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.14)";
          ctx.fillRect(rnd() * 125, rnd() * 125, 3, 3);
        }
        ctx.strokeStyle = "rgba(15,23,42,0.32)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, 126, 126);
      } else if (id === "floor_tile") {
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = "#b6c4d6";
        ctx.fillRect(0, 0, 64, 64);
        ctx.fillRect(64, 64, 64, 64);
        ctx.strokeStyle = "rgba(71,85,105,0.28)";
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, 64, 64);
        ctx.strokeRect(64, 64, 64, 64);
      }

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      out[id] = tex;
    }
    return out;
  }

  function compileShader(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) || "Shader compile error");
    }
    return s;
  }

  class BlokkskuddRenderer3D {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl", { antialias: true, alpha: false })
        || canvas.getContext("experimental-webgl", { antialias: true, alpha: false });
      if (!gl) {
        this.supported = false;
        return;
      }
      this.supported = true;
      this.gl = gl;

      const vs = compileShader(gl, gl.VERTEX_SHADER, VS_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FS_SRC);
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog) || "Program link error");
      }
      this.prog = prog;
      gl.useProgram(prog);

      this.loc = {
        aPos: gl.getAttribLocation(prog, "aPos"),
        aNorm: gl.getAttribLocation(prog, "aNorm"),
        aUv: gl.getAttribLocation(prog, "aUv"),
        uProj: gl.getUniformLocation(prog, "uProj"),
        uView: gl.getUniformLocation(prog, "uView"),
        uModel: gl.getUniformLocation(prog, "uModel"),
        uTex: gl.getUniformLocation(prog, "uTex"),
        uColor: gl.getUniformLocation(prog, "uColor"),
        uAlpha: gl.getUniformLocation(prog, "uAlpha"),
        uFogColor: gl.getUniformLocation(prog, "uFogColor"),
        uFogNear: gl.getUniformLocation(prog, "uFogNear"),
        uFogFar: gl.getUniformLocation(prog, "uFogFar"),
        uUnlit: gl.getUniformLocation(prog, "uUnlit"),
      };

      this.textures = makeProceduralTextures(gl);
      this.unitCube = this._buildUnitCube();
      this.mapBatches = [];
      this.mapFogColor = [0.8, 0.85, 0.9];
      this.skyRgb = [0.55, 0.78, 0.95];

      this.projMat = mat4Identity();
      this.viewMat = mat4Identity();
      this.vpMat = mat4Identity();
      this.modelMat = mat4Identity();
      this.cssWidth = canvas.clientWidth || 800;
      this.cssHeight = canvas.clientHeight || 500;

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }

    _buildUnitCube() {
      const gl = this.gl;
      const verts = [];
      const indices = [];
      let baseIdx = 0;
      for (const f of CUBE_FACES) {
        for (let i = 0; i < 4; i++) {
          const v = f.v[i];
          const uv = QUAD_UV[i];
          verts.push(v[0], v[1], v[2], f.n[0], f.n[1], f.n[2], uv[0], uv[1]);
        }
        for (const k of QUAD_IDX) indices.push(baseIdx + k);
        baseIdx += 4;
      }
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);

      const ibo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

      return { vbo, ibo, count: indices.length };
    }

    loadMap(mapData) {
      if (!this.supported || !mapData) return;
      const gl = this.gl;
      // Dispose old batches
      for (const b of this.mapBatches) {
        gl.deleteBuffer(b.vbo);
        gl.deleteBuffer(b.ibo);
      }
      this.mapBatches = [];

      this.mapFogColor = hexToRgb(mapData.fogColor || "#cbd5e1");
      this.skyRgb = hexToRgb(mapData.skyBottom || "#7dd3fc");

      const byTex = {};
      const pushMesh = (texId, vertsArr, idxArr, x, y, z, w, h, d) => {
        // y is bottom! center is y + h*0.5
        const cy = y + h * 0.5;
        let baseIdx = vertsArr.length / 8;
        for (let fi = 0; fi < CUBE_FACES.length; fi++) {
          const f = CUBE_FACES[fi];
          // Tiling UV proportional to physical size in meters (1 repeat per 2.2m)
          let uScale = w / 2.2;
          let vScale = h / 2.2;
          if (fi === 2 || fi === 3) { uScale = d / 2.2; vScale = h / 2.2; }
          else if (fi === 4 || fi === 5) { uScale = w / 2.2; vScale = d / 2.2; }
          if (texId.startsWith("container_")) {
            uScale = Math.max(1, Math.round(uScale));
            vScale = 1;
          }
          for (let i = 0; i < 4; i++) {
            const c = f.v[i];
            const uv = QUAD_UV[i];
            vertsArr.push(
              x + c[0] * w,
              cy + c[1] * h,
              z + c[2] * d,
              f.n[0], f.n[1], f.n[2],
              uv[0] * uScale, uv[1] * vScale,
            );
          }
          for (const k of QUAD_IDX) idxArr.push(baseIdx + k);
          baseIdx += 4;
        }
      };

      const ensure = (texId) => {
        const key = this.textures[texId] ? texId : "concrete";
        if (!byTex[key]) byTex[key] = { verts: [], indices: [] };
        return byTex[key];
      };

      // Ground floor slab
      const mw = (mapData.size?.w || 40) + 4;
      const md = (mapData.size?.d || 40) + 4;
      const floorTex = mapData.floorTex || "floor_sand";
      const fb = ensure(floorTex);
      pushMesh(floorTex, fb.verts, fb.indices, 0, -0.5, 0, mw, 0.5, md);

      // Map boxes
      for (const bx of mapData.boxes || []) {
        const texId = bx.tex || "crate";
        const grp = ensure(texId);
        pushMesh(texId, grp.verts, grp.indices, bx.x, bx.y, bx.z, bx.w, bx.h, bx.d);
      }

      for (const [texId, data] of Object.entries(byTex)) {
        // Chunk if vertex count exceeds uint16 limit (65535)
        const vbo = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data.verts), gl.STATIC_DRAW);
        const ibo = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(data.indices), gl.STATIC_DRAW);
        this.mapBatches.push({ texId, vbo, ibo, count: data.indices.length });
      }
    }

    _bindMeshAttributes(vbo, ibo) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      const stride = 8 * 4;
      gl.enableVertexAttribArray(this.loc.aPos);
      gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.loc.aNorm);
      gl.vertexAttribPointer(this.loc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
      gl.enableVertexAttribArray(this.loc.aUv);
      gl.vertexAttribPointer(this.loc.aUv, 2, gl.FLOAT, false, stride, 6 * 4);
    }

    _drawBox(tx, ty, tz, rx, ry, rz, sx, sy, sz, rgb, alpha = 1.0, unlit = false) {
      const gl = this.gl;
      const m = this.modelMat;
      mat4Identity(m);
      mat4Translate(m, tx, ty, tz);
      if (ry) mat4RotateY(m, ry);
      if (rx) mat4RotateX(m, rx);
      if (rz) mat4RotateZ(m, rz);
      mat4Scale(m, sx, sy, sz);
      gl.uniformMatrix4fv(this.loc.uModel, false, m);
      gl.uniform3fv(this.loc.uColor, rgb);
      gl.uniform1f(this.loc.uAlpha, alpha);
      gl.uniform1f(this.loc.uUnlit, unlit ? 1.0 : 0.0);
      gl.drawElements(gl.TRIANGLES, this.unitCube.count, gl.UNSIGNED_SHORT, 0);
    }

    projectToScreen(wx, wy, wz) {
      const m = this.vpMat;
      const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
      const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
      const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
      if (cw <= 0.05) return null;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      if (ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) return null;
      return {
        x: (ndcX * 0.5 + 0.5) * this.cssWidth,
        y: (1.0 - (ndcY * 0.5 + 0.5)) * this.cssHeight,
        dist: cw,
      };
    }

    resize() {
      const canvas = this.canvas;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      this.cssWidth = w;
      this.cssHeight = h;
      const pw = Math.max(1, Math.floor(w * dpr));
      const ph = Math.max(1, Math.floor(h * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      if (this.supported) {
        this.gl.viewport(0, 0, pw, ph);
      }
    }

    render(scene) {
      if (!this.supported) return;
      this.resize();
      const gl = this.gl;
      const cam = scene.camera;

      gl.clearColor(this.skyRgb[0], this.skyRgb[1], this.skyRgb[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.prog);

      const fovRad = ((cam.fov || 78) * Math.PI) / 180;
      const aspect = this.cssWidth / Math.max(1, this.cssHeight);
      mat4Perspective(this.projMat, fovRad, aspect, 0.08, 180.0);

      const cp = Math.cos(cam.pitch);
      const sp = Math.sin(cam.pitch);
      const fx = Math.sin(cam.yaw) * cp;
      const fy = sp;
      const fz = -Math.cos(cam.yaw) * cp;
      mat4LookAt(
        this.viewMat,
        [cam.x, cam.y, cam.z],
        [cam.x + fx, cam.y + fy, cam.z + fz],
        [0, 1, 0],
      );
      mat4Mul(this.vpMat, this.projMat, this.viewMat);

      gl.uniformMatrix4fv(this.loc.uProj, false, this.projMat);
      gl.uniformMatrix4fv(this.loc.uView, false, this.viewMat);
      gl.uniform3fv(this.loc.uFogColor, this.mapFogColor);
      gl.uniform1f(this.loc.uFogNear, 28.0);
      gl.uniform1f(this.loc.uFogFar, 88.0);
      gl.uniform1i(this.loc.uTex, 0);
      gl.activeTexture(gl.TEXTURE0);

      // 1. Static map batches
      mat4Identity(this.modelMat);
      gl.uniformMatrix4fv(this.loc.uModel, false, this.modelMat);
      gl.uniform3f(this.loc.uColor, 1, 1, 1);
      gl.uniform1f(this.loc.uAlpha, 1.0);
      gl.uniform1f(this.loc.uUnlit, 0.0);
      for (const batch of this.mapBatches) {
        gl.bindTexture(gl.TEXTURE_2D, this.textures[batch.texId]);
        this._bindMeshAttributes(batch.vbo, batch.ibo);
        gl.drawElements(gl.TRIANGLES, batch.count, gl.UNSIGNED_SHORT, 0);
      }

      // Bind solid texture + unit cube for dynamic geometry
      gl.bindTexture(gl.TEXTURE_2D, this.textures.solid);
      this._bindMeshAttributes(this.unitCube.vbo, this.unitCube.ibo);

      // 2. Other players & bots (Krunker voxel characters)
      const nowSec = scene.timeSec || 0;
      for (const p of scene.players || []) {
        if (!p.alive || p.id === scene.myId) continue;
        const baseColor = p.teamColor ? hexToRgb(p.teamColor) : hexToRgb(p.color || "#f97316");
        const darkBody = [baseColor[0] * 0.68, baseColor[1] * 0.68, baseColor[2] * 0.68];
        const skin = [0.99, 0.87, 0.68];
        const visor = [0.08, 0.11, 0.17];
        const gunMetal = [0.18, 0.22, 0.28];

        const speed = Math.hypot(p.vx || 0, p.vz || 0);
        const legSwing = speed > 0.4 ? Math.sin(nowSec * 12.0 + (p.slot || 0)) * 0.45 : 0;
        const cScale = (p.crouching || p.sliding) ? 0.72 : 1.0;
        const ry = -(p.yaw || 0);
        const sinY = Math.sin(-ry); // sin(yaw)
        const cosY = Math.cos(-ry); // cos(yaw)

        const toWorld = (lx, ly, lz) => [
          p.x + lx * cosY - lz * sinY,
          p.y + ly * cScale,
          p.z + lx * sinY + lz * cosY,
        ];
        // Note: wait for exact rotation matching ry = -yaw:
        // x' = x*cos(ry) + z*sin(ry) = x*cos(yaw) - z*sin(yaw)
        // z' = -x*sin(ry) + z*cos(ry) = x*sin(yaw) + z*cos(yaw)
        // At lx=0, lz=-1: x' = +sin(yaw), z' = -cos(yaw) — matches camera forward!
        const wPos = (lx, ly, lz) => [
          p.x + lx * Math.cos(ry) + lz * Math.sin(ry),
          p.y + ly * cScale,
          p.z - lx * Math.sin(ry) + lz * Math.cos(ry),
        ];

        // Left & right legs
        const lLeg = wPos(-0.14, 0.33, 0);
        this._drawBox(lLeg[0], lLeg[1], lLeg[2], legSwing, ry, 0, 0.22, 0.66 * cScale, 0.24, darkBody);
        const rLeg = wPos(0.14, 0.33, 0);
        this._drawBox(rLeg[0], rLeg[1], rLeg[2], -legSwing, ry, 0, 0.22, 0.66 * cScale, 0.24, darkBody);

        // Torso
        const torso = wPos(0, 1.0, 0);
        this._drawBox(torso[0], torso[1], torso[2], 0, ry, 0, 0.56, 0.72 * cScale, 0.34, baseColor);

        // Head + visor + headband
        const head = wPos(0, 1.58, 0);
        this._drawBox(head[0], head[1], head[2], (p.pitch || 0) * 0.4, ry, 0, 0.44, 0.44, 0.44, skin);
        const vis = wPos(0, 1.60, -0.225);
        this._drawBox(vis[0], vis[1], vis[2], (p.pitch || 0) * 0.4, ry, 0, 0.36, 0.14, 0.04, visor);
        const band = wPos(0, 1.74, 0);
        this._drawBox(band[0], band[1], band[2], (p.pitch || 0) * 0.4, ry, 0, 0.46, 0.10, 0.46, baseColor);

        // Held weapon on right side pointing forward
        const gun = wPos(0.32, 1.06, -0.34);
        this._drawBox(gun[0], gun[1], gun[2], p.pitch || 0, ry, 0, 0.12, 0.14, 0.68, gunMetal);
      }

      // 3. Hardpoint glowing zone
      if (scene.hardpoint && scene.hardpoint.zone) {
        const hp = scene.hardpoint.zone;
        let hpCol = [0.22, 0.74, 0.97];
        if (scene.hardpoint.owner === scene.myId) hpCol = [0.13, 0.82, 0.55];
        else if (scene.hardpoint.owner === "contested") hpCol = [0.98, 0.75, 0.14];
        else if (scene.hardpoint.owner) hpCol = [0.94, 0.27, 0.27];

        gl.enable(gl.BLEND);
        gl.depthMask(false);
        gl.disable(gl.CULL_FACE);
        const pulse = 0.22 + 0.06 * Math.sin(nowSec * 4.5);
        this._drawBox(hp.x, hp.y + 1.4, hp.z, 0, 0, 0, hp.r * 1.6, 2.8, hp.r * 1.6, hpCol, pulse, true);
        gl.enable(gl.CULL_FACE);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      // 4. 3D Bullet Tracers & Particles
      for (const tr of scene.tracers || []) {
        const dx = tr.tx - tr.ox;
        const dy = tr.ty - tr.oy;
        const dz = tr.tz - tr.oz;
        const len = Math.hypot(dx, dy, dz);
        if (len < 0.1) continue;
        const mx = (tr.ox + tr.tx) * 0.5;
        const my = (tr.oy + tr.ty) * 0.5;
        const mz = (tr.oz + tr.tz) * 0.5;
        const tYaw = Math.atan2(dx, -dz);
        const tPitch = Math.asin(Math.max(-1, Math.min(1, dy / len)));
        const col = hexToRgb(tr.color || "#fbbf24");
        this._drawBox(mx, my, mz, tPitch, -tYaw, 0, 0.035, 0.035, len, col, 1.0, true);
      }

      for (const pt of scene.particles || []) {
        this._drawBox(pt.x, pt.y, pt.z, pt.rx || 0, pt.ry || 0, 0, pt.size, pt.size, pt.size, pt.rgb, 1.0, true);
      }

      // 5. First-person 3D weapon viewmodel (second pass over depth-cleared buffer)
      const vm = scene.viewmodel;
      if (vm && !vm.hidden) {
        gl.clear(gl.DEPTH_BUFFER_BIT);
        const vmProj = mat4Perspective(new Float32Array(16), (62 * Math.PI) / 180, aspect, 0.03, 10.0);
        const idView = mat4Identity();
        gl.uniformMatrix4fv(this.loc.uProj, false, vmProj);
        gl.uniformMatrix4fv(this.loc.uView, false, idView);
        gl.uniform1f(this.loc.uFogNear, 50.0);
        gl.uniform1f(this.loc.uFogFar, 100.0);

        this._drawViewModel(vm);
      }
    }

    _drawViewModel(vm) {
      const ads = vm.adsAlpha || 0;
      const recoil = vm.recoil || 0;
      const reload = vm.reloadAlpha || 0;
      const bobX = (vm.bobX || 0) * (1 - ads * 0.78);
      const bobY = (vm.bobY || 0) * (1 - ads * 0.78);

      const baseX = (0.28 * (1 - ads)) + bobX;
      const baseY = (-0.24 + 0.085 * ads) + bobY - Math.sin(reload * Math.PI) * 0.22;
      const baseZ = (-0.52 + 0.14 * ads) + recoil * 0.09;
      const tiltX = recoil * 0.22 - reload * 0.55;
      const tiltZ = (vm.slideTilt || 0) * 0.28;

      const dark = [0.14, 0.17, 0.22];
      const mid = [0.30, 0.35, 0.42];
      const accent = hexToRgb(vm.accentColor || "#f97316");
      const glow = hexToRgb(vm.tracerColor || "#fbbf24");

      const part = (ox, oy, oz, sx, sy, sz, rgb, unlit = false) => {
        const gl = this.gl;
        const m = this.modelMat;
        mat4Identity(m);
        mat4Translate(m, baseX, baseY, baseZ);
        if (tiltZ) mat4RotateZ(m, tiltZ);
        if (tiltX) mat4RotateX(m, tiltX);
        mat4Translate(m, ox, oy, oz);
        mat4Scale(m, sx, sy, sz);
        gl.uniformMatrix4fv(this.loc.uModel, false, m);
        gl.uniform3fv(this.loc.uColor, rgb);
        gl.uniform1f(this.loc.uAlpha, 1.0);
        gl.uniform1f(this.loc.uUnlit, unlit ? 1.0 : 0.0);
        gl.drawElements(gl.TRIANGLES, this.unitCube.count, gl.UNSIGNED_SHORT, 0);
      };

      const w = vm.weapon || "rifle";
      if (w === "sniper") {
        part(0, 0, 0, 0.075, 0.095, 0.55, dark);
        part(0, 0.015, -0.48, 0.035, 0.035, 0.48, mid);
        part(0, 0.095, -0.05, 0.055, 0.055, 0.26, dark);
        part(0, 0.095, 0.09, 0.06, 0.06, 0.02, [0.1, 0.65, 0.95], true);
        part(0, -0.06, 0.10, 0.05, 0.10, 0.09, accent);
      } else if (w === "smg") {
        part(0, 0, 0, 0.072, 0.09, 0.36, dark);
        part(0, 0.01, -0.24, 0.04, 0.04, 0.16, mid);
        part(0, -0.09, -0.04, 0.04, 0.16, 0.05, accent);
        part(0, 0.065, 0.02, 0.035, 0.03, 0.08, mid);
      } else if (w === "shotgun") {
        part(0, 0, 0.02, 0.09, 0.105, 0.46, [0.45, 0.26, 0.14]);
        part(0, 0.035, -0.32, 0.055, 0.055, 0.36, mid);
        part(0, -0.025, -0.24, 0.075, 0.05, 0.20, dark);
        part(0, 0.072, -0.44, 0.015, 0.02, 0.02, accent, true);
      } else if (w === "revolver") {
        part(0, -0.04, 0.08, 0.055, 0.13, 0.07, [0.42, 0.24, 0.12]);
        part(0, 0.035, -0.06, 0.065, 0.075, 0.12, mid);
        part(0, 0.05, -0.22, 0.042, 0.05, 0.26, [0.78, 0.82, 0.88]);
        part(0, 0.082, -0.32, 0.014, 0.018, 0.02, accent, true);
      } else if (w === "laser") {
        part(0, 0, 0, 0.08, 0.095, 0.44, [0.12, 0.16, 0.26]);
        part(0, 0.02, -0.26, 0.055, 0.045, 0.28, [0.22, 0.30, 0.44]);
        part(0, 0.035, -0.14, 0.088, 0.025, 0.34, glow, true);
        part(0, -0.07, 0.05, 0.048, 0.11, 0.065, dark);
      } else {
        // rifle
        part(0, 0, 0, 0.078, 0.095, 0.44, dark);
        part(0, 0.015, -0.34, 0.042, 0.042, 0.30, mid);
        part(0, -0.085, -0.05, 0.045, 0.14, 0.07, mid);
        part(0, 0.065, 0.02, 0.045, 0.04, 0.11, accent);
      }

      if (vm.muzzleFlash > 0) {
        const ms = 0.09 + vm.muzzleFlash * 0.08;
        part(0, 0.02, -0.52, ms, ms, ms * 1.4, glow, true);
      }
    }
  }

  window.BlokkskuddRenderer3D = BlokkskuddRenderer3D;
})();

