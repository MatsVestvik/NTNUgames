/**
 * Kartkamp 3D WebGL1 Renderer
 * First-person Formula 1 & Splitscreen 3D renderer with curved spline tracks,
 * elevation, curbs, scenery, boost pads, detailed F1 cars, cockpit nose & front wheels,
 * subtle corner roll, speed-scaled FOV, and per-viewport nametag projection.
 */
(function () {
  "use strict";

  const VS_SRC = `
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute vec2 aUv;
    attribute vec3 aColor;

    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;

    varying vec3 vNorm;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vDist;

    void main() {
      vec4 worldPos = uModel * vec4(aPos, 1.0);
      vec4 viewPos = uView * worldPos;
      gl_Position = uProj * viewPos;
      vNorm = mat3(uModel) * aNorm;
      vUv = aUv;
      vColor = aColor;
      vDist = length(viewPos.xyz);
    }
  `;

  const FS_SRC = `
    precision mediump float;

    varying vec3 vNorm;
    varying vec2 vUv;
    varying vec3 vColor;
    varying float vDist;

    uniform sampler2D uTex;
    uniform vec3 uTint;
    uniform float uAlpha;
    uniform vec3 uFogColor;
    uniform float uFogNear;
    uniform float uFogFar;
    uniform float uUnlit;

    void main() {
      vec4 texel = texture2D(uTex, vUv);
      vec3 base = texel.rgb * vColor * uTint;

      if (uUnlit > 0.5) {
        gl_FragColor = vec4(base, texel.a * uAlpha);
        return;
      }

      vec3 n = normalize(vNorm);
      vec3 sunDir = normalize(vec3(0.45, 0.85, 0.35));
      float ndotl = max(dot(n, sunDir), 0.0);
      float hemi = 0.54 + 0.14 * n.y + 0.05 * abs(n.x);
      vec3 lit = base * (hemi + ndotl * 0.55);

      float fogFactor = clamp((vDist - uFogNear) / max(1.0, (uFogFar - uFogNear)), 0.0, 0.85);
      vec3 finalRgb = mix(lit, uFogColor, fogFactor);
      gl_FragColor = vec4(finalRgb, texel.a * uAlpha);
    }
  `;

  const CUBE_FACES = [
    { n: [0, 0, 1], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], v: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
    { n: [1, 0, 0], v: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { n: [-1, 0, 0], v: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, 1, 0], v: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { n: [0, -1, 0], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
  ];
  const FACE_UVS = [[0, 1], [1, 1], [1, 0], [0, 0]];

  function hexToRgb(hex) {
    const clean = String(hex || "#ef4444").replace("#", "");
    if (clean.length === 3) {
      return [
        parseInt(clean[0] + clean[0], 16) / 255,
        parseInt(clean[1] + clean[1], 16) / 255,
        parseInt(clean[2] + clean[2], 16) / 255,
      ];
    }
    const n = parseInt(clean.padEnd(6, "0").slice(0, 6), 16) || 0xef4444;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function hslToRgb(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [r + m, g + m, b + m];
  }

  function matIdentity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  function matPerspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function matLookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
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

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function matCompose(tx, ty, tz, yaw, pitch, roll, sx, sy, sz) {
    const cy = Math.cos(yaw), syaw = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);

    // Rotation order Y (yaw) * X (pitch) * Z (roll)
    const r00 = (cy * cr + syaw * sp * sr) * sx;
    const r01 = (sr * cp) * sx;
    const r02 = (-syaw * cr + cy * sp * sr) * sx;

    const r10 = (-cy * sr + syaw * sp * cr) * sy;
    const r11 = (cr * cp) * sy;
    const r12 = (sr * syaw + cy * sp * cr) * sy;

    const r20 = (syaw * cp) * sz;
    const r21 = (-sp) * sz;
    const r22 = (cy * cp) * sz;

    return new Float32Array([
      r00, r01, r02, 0,
      r10, r11, r12, 0,
      r20, r21, r22, 0,
      tx, ty, tz, 1,
    ]);
  }

  function matMul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function pushVertex(arr, p, n, uv, col) {
    arr.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], col[0], col[1], col[2]);
  }

  function pushQuad(arr, p0, p1, p2, p3, n, uv0, uv1, uv2, uv3, col) {
    pushVertex(arr, p0, n, uv0, col);
    pushVertex(arr, p1, n, uv1, col);
    pushVertex(arr, p2, n, uv2, col);
    pushVertex(arr, p0, n, uv0, col);
    pushVertex(arr, p2, n, uv2, col);
    pushVertex(arr, p3, n, uv3, col);
  }

  function pushBox(arr, cx, cy, cz, sx, sy, sz, col, yaw = 0) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const face of CUBE_FACES) {
      const fn = face.n;
      const rn = [fn[0] * c + fn[2] * s, fn[1], -fn[0] * s + fn[2] * c];
      const worldVerts = face.v.map((v) => {
        const lx = v[0] * sx;
        const ly = v[1] * sy;
        const lz = v[2] * sz;
        return [
          cx + lx * c + lz * s,
          cy + ly,
          cz - lx * s + lz * c,
        ];
      });
      pushQuad(arr, worldVerts[0], worldVerts[1], worldVerts[2], worldVerts[3], rn, FACE_UVS[0], FACE_UVS[1], FACE_UVS[2], FACE_UVS[3], col);
    }
  }

  class KartkampRenderer3D {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = canvas.getContext("webgl", { antialias: true, powerPreference: "high-performance" })
        || canvas.getContext("experimental-webgl");
      if (!gl) {
        throw new Error("Nettleseren støtter ikke WebGL.");
      }
      this.gl = gl;
      this.program = this._createProgram(VS_SRC, FS_SRC);
      gl.useProgram(this.program);

      this.loc = {
        aPos: gl.getAttribLocation(this.program, "aPos"),
        aNorm: gl.getAttribLocation(this.program, "aNorm"),
        aUv: gl.getAttribLocation(this.program, "aUv"),
        aColor: gl.getAttribLocation(this.program, "aColor"),
        uProj: gl.getUniformLocation(this.program, "uProj"),
        uView: gl.getUniformLocation(this.program, "uView"),
        uModel: gl.getUniformLocation(this.program, "uModel"),
        uTex: gl.getUniformLocation(this.program, "uTex"),
        uTint: gl.getUniformLocation(this.program, "uTint"),
        uAlpha: gl.getUniformLocation(this.program, "uAlpha"),
        uFogColor: gl.getUniformLocation(this.program, "uFogColor"),
        uFogNear: gl.getUniformLocation(this.program, "uFogNear"),
        uFogFar: gl.getUniformLocation(this.program, "uFogFar"),
        uUnlit: gl.getUniformLocation(this.program, "uUnlit"),
      };

      this.textures = this._buildTextures();
      this.cubeMesh = this._buildUnitCubeMesh();
      this.kartMeshes = this._buildKartMeshes();
      this.cockpitMeshes = this._buildCockpitMeshes();

      this.staticTrackGroups = [];
      this.track = null;
      this.skyColor = [0.32, 0.66, 0.96];
      this.fogColor = [0.64, 0.84, 0.98];

      // Per-viewport camera state & screen projection cache (1 or 2 splitscreen views)
      this.viewStates = [
        { camFovDeg: 68, camRoll: 0 },
        { camFovDeg: 68, camRoll: 0 },
      ];
      this.viewRects = [];
      this.remoteInterp = new Map();
    }

    _compileShader(type, src) {
      const gl = this.gl;
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || "Shader compile failed");
      }
      return sh;
    }

    _createProgram(vsSrc, fsSrc) {
      const gl = this.gl;
      const prog = gl.createProgram();
      gl.attachShader(prog, this._compileShader(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(prog, this._compileShader(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(prog) || "Program link failed");
      }
      return prog;
    }

    _makeCanvasTexture(size, drawFn, repeat = true) {
      const gl = this.gl;
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d");
      drawFn(ctx, size);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    }

    _buildTextures() {
      const texWhite = this._makeCanvasTexture(4, (ctx, s) => {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, s, s);
      });

      const texAsphalt = this._makeCanvasTexture(128, (ctx, s) => {
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(0, 0, s, s);
        // Subtle grain
        for (let i = 0; i < 420; i++) {
          ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.09)";
          ctx.fillRect((i * 37) % s, (i * 53) % s, 2, 2);
        }
        // Crisp white edge lines
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(2, 0, 5, s);
        ctx.fillRect(s - 7, 0, 5, s);
        // Dashed center divider
        ctx.fillStyle = "rgba(255,255,255,0.65)";
        ctx.fillRect(s / 2 - 2, 8, 4, s / 2 - 14);
        ctx.fillRect(s / 2 - 2, s / 2 + 8, 4, s / 2 - 14);
      });

      const texRainbowRoad = this._makeCanvasTexture(128, (ctx, s) => {
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 4;
        for (let y = 0; y <= s; y += 32) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke();
        }
        for (let x = 0; x <= s; x += 32) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, s); ctx.stroke();
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, 6, s);
        ctx.fillRect(s - 6, 0, 6, s);
      });

      const texChecker = this._makeCanvasTexture(128, (ctx, s) => {
        const cell = s / 4;
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? "#f8fafc" : "#0f172a";
            ctx.fillRect(x * cell, y * cell, cell, cell);
          }
        }
      });

      const texBoost = this._makeCanvasTexture(128, (ctx, s) => {
        ctx.fillStyle = "#0284c7";
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 14;
        ctx.lineCap = "round";
        for (let yOff = 18; yOff <= s; yOff += 52) {
          ctx.beginPath();
          ctx.moveTo(16, yOff + 24);
          ctx.lineTo(s / 2, yOff - 4);
          ctx.lineTo(s - 16, yOff + 24);
          ctx.stroke();
        }
      }, false);

      const texGround = this._makeCanvasTexture(128, (ctx, s) => {
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.fillRect(0, 0, s / 2, s / 2);
        ctx.fillRect(s / 2, s / 2, s / 2, s / 2);
      });

      return { texWhite, texAsphalt, texRainbowRoad, texChecker, texBoost, texGround };
    }

    _uploadMesh(floatData) {
      const gl = this.gl;
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(floatData), gl.STATIC_DRAW);
      return { buf, count: floatData.length / 11 };
    }

    _buildUnitCubeMesh() {
      const v = [];
      pushBox(v, 0, 0, 0, 1, 1, 1, [1, 1, 1], 0);
      return this._uploadMesh(v);
    }

    _buildKartMeshes() {
      // Sleek open-wheel Formula 1 exterior chassis (white vertex base tinted via uTint)
      const body = [];
      // Main monocoque tub & tapered nose cone (+Z forward)
      pushBox(body, 0, 0.36, 0.25, 0.64, 0.34, 2.75, [1.0, 1.0, 1.0]);
      pushBox(body, 0, 0.30, 1.82, 0.34, 0.20, 0.76, [0.96, 0.96, 0.96]);
      // Sidepods
      pushBox(body, -0.58, 0.35, -0.35, 0.48, 0.34, 1.38, [0.90, 0.90, 0.90]);
      pushBox(body, 0.58, 0.35, -0.35, 0.48, 0.34, 1.38, [0.90, 0.90, 0.90]);
      // Engine cover, shark fin & airbox intake
      pushBox(body, 0, 0.72, -0.68, 0.36, 0.46, 1.08, [0.95, 0.95, 0.95]);
      pushBox(body, 0, 1.02, -0.25, 0.30, 0.24, 0.40, [0.88, 0.88, 0.88]);
      // Front wing main plane & endplates
      pushBox(body, 0, 0.19, 2.02, 2.16, 0.10, 0.44, [1.0, 1.0, 1.0]);
      pushBox(body, -1.06, 0.28, 2.00, 0.08, 0.28, 0.52, [0.92, 0.92, 0.92]);
      pushBox(body, 1.06, 0.28, 2.00, 0.08, 0.28, 0.52, [0.92, 0.92, 0.92]);
      // Rear wing upper plane & endplates
      pushBox(body, 0, 0.98, -1.52, 1.54, 0.12, 0.42, [1.0, 1.0, 1.0]);
      pushBox(body, -0.76, 0.74, -1.52, 0.08, 0.62, 0.46, [0.92, 0.92, 0.92]);
      pushBox(body, 0.76, 0.74, -1.52, 0.08, 0.62, 0.46, [0.92, 0.92, 0.92]);
      // Driver helmet
      pushBox(body, 0, 0.94, 0.14, 0.36, 0.34, 0.38, [0.98, 0.98, 0.98]);

      const trim = [];
      // Carbon floor plank, rear diffuser & DRS support pillar
      pushBox(trim, 0, 0.14, -0.05, 1.58, 0.08, 3.05, [0.12, 0.14, 0.18]);
      pushBox(trim, 0, 0.60, -1.48, 0.14, 0.72, 0.18, [0.15, 0.17, 0.22]);
      // Halo hoop around cockpit + visor
      pushBox(trim, 0, 0.92, 0.64, 0.08, 0.24, 0.10, [0.14, 0.16, 0.20]);
      pushBox(trim, -0.26, 1.02, 0.24, 0.08, 0.08, 0.86, [0.14, 0.16, 0.20]);
      pushBox(trim, 0.26, 1.02, 0.24, 0.08, 0.08, 0.86, [0.14, 0.16, 0.20]);
      pushBox(trim, 0, 0.95, 0.34, 0.30, 0.13, 0.06, [0.06, 0.10, 0.18]);
      // Front & rear suspension wishbones
      pushBox(trim, -0.54, 0.36, 1.24, 0.56, 0.06, 0.24, [0.18, 0.20, 0.25]);
      pushBox(trim, 0.54, 0.36, 1.24, 0.56, 0.06, 0.24, [0.18, 0.20, 0.25]);
      pushBox(trim, -0.52, 0.36, -1.12, 0.56, 0.07, 0.26, [0.18, 0.20, 0.25]);
      pushBox(trim, 0.52, 0.36, -1.12, 0.56, 0.07, 0.26, [0.18, 0.20, 0.25]);
      // Wide rear F1 slick tires + wheel hubs + rear rain light
      pushBox(trim, -0.94, 0.42, -1.12, 0.44, 0.80, 0.80, [0.09, 0.10, 0.12]);
      pushBox(trim, 0.94, 0.42, -1.12, 0.44, 0.80, 0.80, [0.09, 0.10, 0.12]);
      pushBox(trim, -0.96, 0.42, -1.12, 0.46, 0.40, 0.40, [0.65, 0.70, 0.78]);
      pushBox(trim, 0.96, 0.42, -1.12, 0.46, 0.40, 0.40, [0.65, 0.70, 0.78]);
      pushBox(trim, 0, 0.46, -1.70, 0.14, 0.14, 0.08, [0.92, 0.16, 0.16]);

      const frontWheel = [];
      pushBox(frontWheel, 0, 0, 0, 0.36, 0.76, 0.76, [0.09, 0.10, 0.12]);
      pushBox(frontWheel, 0, 0, 0, 0.38, 0.38, 0.38, [0.70, 0.75, 0.82]);
      pushBox(frontWheel, 0, 0, 0, 0.37, 0.54, 0.54, [0.82, 0.16, 0.18]);

      return {
        body: this._uploadMesh(body),
        trim: this._uploadMesh(trim),
        frontWheel: this._uploadMesh(frontWheel),
      };
    }

    _buildCockpitMeshes() {
      // First-person cockpit forward nose, front wing, suspension wishbones & side mirrors
      // Kept low (y <= 0.72) so driver-eye at y = 1.08 has full unobstructed track visibility.
      const body = [];
      pushBox(body, 0, 0.42, 1.15, 0.54, 0.24, 1.48, [1.0, 1.0, 1.0]);
      pushBox(body, 0, 0.34, 2.02, 0.32, 0.18, 0.62, [0.96, 0.96, 0.96]);
      pushBox(body, 0, 0.24, 2.18, 2.08, 0.08, 0.38, [1.0, 1.0, 1.0]);
      pushBox(body, -1.04, 0.33, 2.16, 0.07, 0.25, 0.46, [0.92, 0.92, 0.92]);
      pushBox(body, 1.04, 0.33, 2.16, 0.07, 0.25, 0.46, [0.92, 0.92, 0.92]);
      // Side mirror housings
      pushBox(body, -0.62, 0.72, 0.66, 0.22, 0.10, 0.14, [0.95, 0.95, 0.95]);
      pushBox(body, 0.62, 0.72, 0.66, 0.22, 0.10, 0.14, [0.95, 0.95, 0.95]);

      const trim = [];
      // Carbon cockpit rim, front suspension arms, mirror stalks & aerodynamic bargeboards
      pushBox(trim, -0.34, 0.60, 0.56, 0.09, 0.12, 0.85, [0.12, 0.14, 0.18]);
      pushBox(trim, 0.34, 0.60, 0.56, 0.09, 0.12, 0.85, [0.12, 0.14, 0.18]);
      pushBox(trim, -0.58, 0.38, 1.24, 0.62, 0.06, 0.22, [0.16, 0.18, 0.24]);
      pushBox(trim, 0.58, 0.38, 1.24, 0.62, 0.06, 0.22, [0.16, 0.18, 0.24]);
      pushBox(trim, -0.48, 0.68, 0.66, 0.22, 0.04, 0.06, [0.15, 0.17, 0.22]);
      pushBox(trim, 0.48, 0.68, 0.66, 0.22, 0.04, 0.06, [0.15, 0.17, 0.22]);
      // Thin reflective mirror glass facing driver
      pushBox(trim, -0.62, 0.72, 0.58, 0.18, 0.08, 0.02, [0.45, 0.72, 0.92]);
      pushBox(trim, 0.62, 0.72, 0.58, 0.18, 0.08, 0.02, [0.45, 0.72, 0.92]);

      return {
        body: this._uploadMesh(body),
        trim: this._uploadMesh(trim),
      };
    }

    setTrack(track) {
      if (!track || (this.track && this.track.id === track.id)) return;
      this.track = track;
      this.skyColor = track.skyColor || [0.32, 0.66, 0.96];
      this.fogColor = track.fogColor || [0.64, 0.84, 0.98];

      const roadVerts = [];
      const curbVerts = [];
      const checkerVerts = [];
      const boostVerts = [];
      const propVerts = [];
      const groundVerts = [];

      const pts = track.points || [];
      const n = pts.length;
      const isRainbow = track.theme === "rainbow";
      const gCol = track.groundColor || [0.20, 0.58, 0.24];
      const groundY = isRainbow ? -45.0 : -0.18;

      // Ground plane
      pushQuad(
        groundVerts,
        [-420, groundY, 420], [420, groundY, 420], [420, groundY, -420], [-420, groundY, -420],
        [0, 1, 0],
        [0, 26], [26, 26], [26, 0], [0, 0],
        gCol
      );

      // Beach ocean horizon ring for Solkysten
      if (track.theme === "beach") {
        pushQuad(
          groundVerts,
          [-460, -0.35, -140], [460, -0.35, -140], [460, -0.35, -460], [-460, -0.35, -460],
          [0, 1, 0],
          [0, 12], [12, 12], [12, 0], [0, 0],
          [0.08, 0.58, 0.84]
        );
      }

      const roadBaseCol = track.roadColor || [0.25, 0.28, 0.34];
      const curbA = track.curbColorA || [0.92, 0.18, 0.18];
      const curbB = track.curbColorB || [0.97, 0.97, 0.98];

      for (let i = 0; i < n; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % n];
        const hw0 = p0.width * 0.5;
        const hw1 = p1.width * 0.5;

        const l0 = [p0.x - p0.nx * hw0, p0.y, p0.z - p0.nz * hw0];
        const r0 = [p0.x + p0.nx * hw0, p0.y, p0.z + p0.nz * hw0];
        const l1 = [p1.x - p1.nx * hw1, p1.y, p1.z - p1.nz * hw1];
        const r1 = [p1.x + p1.nx * hw1, p1.y, p1.z + p1.nz * hw1];

        const segCol = isRainbow ? hslToRgb((i * 12) % 360, 0.86, 0.60) : roadBaseCol;
        // Raised underside slab on Rainbow Road so elevated bridges look solid
        if (isRainbow) {
          pushQuad(
            roadVerts,
            l1, r1, r0, l0,
            [0, 1, 0],
            [0, i + 1], [1, i + 1], [1, i], [0, i],
            segCol
          );
          const botCol = [segCol[0] * 0.45, segCol[1] * 0.45, segCol[2] * 0.55];
          const lb0 = [l0[0], l0[1] - 1.1, l0[2]];
          const rb0 = [r0[0], r0[1] - 1.1, r0[2]];
          const lb1 = [l1[0], l1[1] - 1.1, l1[2]];
          const rb1 = [r1[0], r1[1] - 1.1, r1[2]];
          pushQuad(roadVerts, lb0, rb0, rb1, lb1, [0, -1, 0], [0, 0], [1, 0], [1, 1], [0, 1], botCol);
        } else {
          pushQuad(
            roadVerts,
            l1, r1, r0, l0,
            [0, 1, 0],
            [0, i + 1], [1, i + 1], [1, i], [0, i],
            segCol
          );
        }

        // Raised curbs on both sides
        const curbW = isRainbow ? 0.85 : 1.5;
        const curbH = isRainbow ? 0.25 : 0.48;
        const curbCol = (i % 2 === 0) ? curbA : curbB;

        for (const side of [-1, 1]) {
          const inOff0 = side * hw0;
          const outOff0 = side * (hw0 + curbW);
          const inOff1 = side * hw1;
          const outOff1 = side * (hw1 + curbW);

          const topA = [p0.x + p0.nx * inOff0, p0.y + curbH, p0.z + p0.nz * inOff0];
          const topB = [p0.x + p0.nx * outOff0, p0.y + curbH, p0.z + p0.nz * outOff0];
          const topC = [p1.x + p1.nx * outOff1, p1.y + curbH, p1.z + p1.nz * outOff1];
          const topD = [p1.x + p1.nx * inOff1, p1.y + curbH, p1.z + p1.nz * inOff1];

          if (side === 1) {
            pushQuad(curbVerts, topD, topC, topB, topA, [0, 1, 0], [0, 1], [1, 1], [1, 0], [0, 0], curbCol);
            const baseIn0 = [p0.x + p0.nx * inOff0, p0.y - 0.5, p0.z + p0.nz * inOff0];
            const baseIn1 = [p1.x + p1.nx * inOff1, p1.y - 0.5, p1.z + p1.nz * inOff1];
            pushQuad(curbVerts, baseIn0, topA, topD, baseIn1, [-p0.nx, 0, -p0.nz], [0, 0], [0, 1], [1, 1], [1, 0], curbCol);
          } else {
            pushQuad(curbVerts, topC, topD, topA, topB, [0, 1, 0], [0, 1], [1, 1], [1, 0], [0, 0], curbCol);
            const baseIn0 = [p0.x + p0.nx * inOff0, p0.y - 0.5, p0.z + p0.nz * inOff0];
            const baseIn1 = [p1.x + p1.nx * inOff1, p1.y - 0.5, p1.z + p1.nz * inOff1];
            pushQuad(curbVerts, baseIn1, topD, topA, baseIn0, [p0.nx, 0, p0.nz], [0, 0], [0, 1], [1, 1], [1, 0], curbCol);
          }
        }
      }

      // Checkered Start/Finish line & overhead gantry arch at point 0
      if (n > 2) {
        const sp0 = pts[0];
        const sp1 = pts[1];
        const hw = sp0.width * 0.49;
        const cl0 = [sp0.x - sp0.nx * hw, sp0.y + 0.04, sp0.z - sp0.nz * hw];
        const cr0 = [sp0.x + sp0.nx * hw, sp0.y + 0.04, sp0.z + sp0.nz * hw];
        const cl1 = [sp1.x - sp1.nx * hw, sp1.y + 0.04, sp1.z - sp1.nz * hw];
        const cr1 = [sp1.x + sp1.nx * hw, sp1.y + 0.04, sp1.z + sp1.nz * hw];
        pushQuad(checkerVerts, cl1, cr1, cr0, cl0, [0, 1, 0], [0, 1], [4, 1], [4, 0], [0, 0], [1, 1, 1]);

        const archYaw = Math.atan2(sp0.tx, sp0.tz);
        const pillarOff = sp0.width * 0.5 + 1.2;
        pushBox(propVerts, sp0.x - sp0.nx * pillarOff, sp0.y + 4.4, sp0.z - sp0.nz * pillarOff, 1.3, 9.0, 1.3, [0.85, 0.22, 0.22], archYaw);
        pushBox(propVerts, sp0.x + sp0.nx * pillarOff, sp0.y + 4.4, sp0.z + sp0.nz * pillarOff, 1.3, 9.0, 1.3, [0.85, 0.22, 0.22], archYaw);
        pushBox(propVerts, sp0.x, sp0.y + 8.6, sp0.z, pillarOff * 2 + 1.4, 1.8, 1.2, [0.16, 0.20, 0.28], archYaw);
        // Checkered overhead banner face (front & back)
        const bannerW = pillarOff * 1.9;
        const fL = [sp0.x - sp0.nx * (bannerW * 0.5) + sp0.tx * 0.65, sp0.y + 7.75, sp0.z - sp0.nz * (bannerW * 0.5) + sp0.tz * 0.65];
        const fR = [sp0.x + sp0.nx * (bannerW * 0.5) + sp0.tx * 0.65, sp0.y + 7.75, sp0.z + sp0.nz * (bannerW * 0.5) + sp0.tz * 0.65];
        const fRU = [fR[0], sp0.y + 9.45, fR[2]];
        const fLU = [fL[0], sp0.y + 9.45, fL[2]];
        pushQuad(checkerVerts, fL, fR, fRU, fLU, [sp0.tx, 0, sp0.tz], [0, 1], [5, 1], [5, 0], [0, 0], [1, 1, 1]);
        const bL = [sp0.x - sp0.nx * (bannerW * 0.5) - sp0.tx * 0.65, sp0.y + 7.75, sp0.z - sp0.nz * (bannerW * 0.5) - sp0.tz * 0.65];
        const bR = [sp0.x + sp0.nx * (bannerW * 0.5) - sp0.tx * 0.65, sp0.y + 7.75, sp0.z + sp0.nz * (bannerW * 0.5) - sp0.tz * 0.65];
        const bRU = [bR[0], sp0.y + 9.45, bR[2]];
        const bLU = [bL[0], sp0.y + 9.45, bL[2]];
        pushQuad(checkerVerts, bR, bL, bLU, bRU, [-sp0.tx, 0, -sp0.tz], [0, 1], [5, 1], [5, 0], [0, 0], [1, 1, 1]);
      }

      // Boost pads
      for (const pad of (track.boostPads || [])) {
        const w = 2.6;
        const l = 3.2;
        const y = pad.y + 0.04;
        const pBL = [pad.x - pad.nx * w - pad.tx * l, y, pad.z - pad.nz * w - pad.tz * l];
        const pBR = [pad.x + pad.nx * w - pad.tx * l, y, pad.z + pad.nz * w - pad.tz * l];
        const pFR = [pad.x + pad.nx * w + pad.tx * l, y, pad.z + pad.nz * w + pad.tz * l];
        const pFL = [pad.x - pad.nx * w + pad.tx * l, y, pad.z - pad.nz * w + pad.tz * l];
        pushQuad(boostVerts, pFL, pFR, pBR, pBL, [0, 1, 0], [0, 0], [1, 0], [1, 1], [0, 1], [1, 1, 1]);
      }

      // Scenery props
      for (const pr of (track.scenery || [])) {
        const sc = pr.scale || 1.0;
        const yaw = Math.atan2(pr.tx || 0, pr.tz || 1);
        if (pr.kind === "tree") {
          pushBox(propVerts, pr.x, pr.y + 2.0 * sc, pr.z, 1.1 * sc, 4.0 * sc, 1.1 * sc, [0.46, 0.30, 0.16], yaw);
          pushBox(propVerts, pr.x, pr.y + 5.2 * sc, pr.z, 4.2 * sc, 3.6 * sc, 4.2 * sc, [0.16, 0.62, 0.24], yaw);
          pushBox(propVerts, pr.x, pr.y + 7.3 * sc, pr.z, 2.8 * sc, 2.0 * sc, 2.8 * sc, [0.22, 0.72, 0.30], yaw);
        } else if (pr.kind === "palm") {
          pushBox(propVerts, pr.x, pr.y + 3.0 * sc, pr.z, 0.9 * sc, 6.2 * sc, 0.9 * sc, [0.58, 0.40, 0.20], yaw);
          pushBox(propVerts, pr.x, pr.y + 6.2 * sc, pr.z, 5.2 * sc, 1.1 * sc, 1.8 * sc, [0.18, 0.74, 0.28], yaw);
          pushBox(propVerts, pr.x, pr.y + 6.2 * sc, pr.z, 1.8 * sc, 1.1 * sc, 5.2 * sc, [0.16, 0.68, 0.26], yaw);
        } else if (pr.kind === "pine") {
          pushBox(propVerts, pr.x, pr.y + 1.5 * sc, pr.z, 0.9 * sc, 3.0 * sc, 0.9 * sc, [0.38, 0.25, 0.16], yaw);
          pushBox(propVerts, pr.x, pr.y + 4.0 * sc, pr.z, 4.2 * sc, 2.4 * sc, 4.2 * sc, [0.14, 0.44, 0.34], yaw);
          pushBox(propVerts, pr.x, pr.y + 6.0 * sc, pr.z, 2.8 * sc, 2.2 * sc, 2.8 * sc, [0.85, 0.94, 1.0], yaw);
        } else if (pr.kind === "crystal") {
          pushBox(propVerts, pr.x, pr.y + 3.4 * sc, pr.z, 2.1 * sc, 6.8 * sc, 2.1 * sc, [0.36, 0.80, 0.98], yaw + 0.4);
          pushBox(propVerts, pr.x + 1.4 * sc, pr.y + 2.0 * sc, pr.z, 1.3 * sc, 4.0 * sc, 1.3 * sc, [0.58, 0.90, 1.0], yaw - 0.3);
        } else if (pr.kind === "stand") {
          pushBox(propVerts, pr.x, pr.y + 2.2 * sc, pr.z, 3.8 * sc, 4.2 * sc, 7.2 * sc, [0.34, 0.38, 0.46], yaw);
          pushBox(propVerts, pr.x, pr.y + 4.6 * sc, pr.z, 4.4 * sc, 0.5 * sc, 7.8 * sc, [0.92, 0.30, 0.24], yaw);
        } else if (pr.kind === "star_pillar") {
          const pCol = hslToRgb((Math.abs(pr.x * 3 + pr.z * 5)) % 360, 0.9, 0.65);
          pushBox(propVerts, pr.x, pr.y + 3.5 * sc, pr.z, 1.6 * sc, 7.0 * sc, 1.6 * sc, pCol, yaw + 0.35);
          pushBox(propVerts, pr.x, pr.y + 7.6 * sc, pr.z, 2.4 * sc, 2.4 * sc, 2.4 * sc, [1.0, 0.92, 0.35], yaw + 0.78);
        } else {
          pushBox(propVerts, pr.x, pr.y + 1.5 * sc, pr.z, 3.2 * sc, 3.0 * sc, 2.8 * sc, [0.58, 0.55, 0.50], yaw);
        }
      }

      // Starfield cubes high in sky for Rainbow Road
      if (isRainbow) {
        for (let i = 0; i < 65; i++) {
          const ang = i * 2.39996;
          const dist = 140 + (i % 7) * 28;
          const sx = Math.cos(ang) * dist;
          const sz = Math.sin(ang) * dist;
          const sy = -15 + ((i * 19) % 70);
          const sc = 0.8 + (i % 3) * 0.45;
          pushBox(propVerts, sx, sy, sz, sc, sc, sc, [0.95, 0.95, 1.0], ang);
        }
      }

      this.staticTrackGroups = [
        { tex: this.textures.texGround, mesh: this._uploadMesh(groundVerts), unlit: false },
        { tex: isRainbow ? this.textures.texRainbowRoad : this.textures.texAsphalt, mesh: this._uploadMesh(roadVerts), unlit: isRainbow },
        { tex: this.textures.texWhite, mesh: this._uploadMesh(curbVerts), unlit: isRainbow },
        { tex: this.textures.texChecker, mesh: this._uploadMesh(checkerVerts), unlit: false },
        { tex: this.textures.texBoost, mesh: this._uploadMesh(boostVerts), unlit: true },
        { tex: this.textures.texWhite, mesh: this._uploadMesh(propVerts), unlit: false },
      ];
    }

    _drawMesh(mesh, modelMat, tex, tint = [1, 1, 1], alpha = 1.0, unlit = false) {
      if (!mesh || mesh.count <= 0) return;
      const gl = this.gl;
      const stride = 11 * 4;
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      gl.enableVertexAttribArray(this.loc.aPos);
      gl.vertexAttribPointer(this.loc.aPos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(this.loc.aNorm);
      gl.vertexAttribPointer(this.loc.aNorm, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(this.loc.aUv);
      gl.vertexAttribPointer(this.loc.aUv, 2, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(this.loc.aColor);
      gl.vertexAttribPointer(this.loc.aColor, 3, gl.FLOAT, false, stride, 32);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex || this.textures.texWhite);
      gl.uniform1i(this.loc.uTex, 0);
      gl.uniformMatrix4fv(this.loc.uModel, false, modelMat);
      gl.uniform3fv(this.loc.uTint, tint);
      gl.uniform1f(this.loc.uAlpha, alpha);
      gl.uniform1f(this.loc.uUnlit, unlit ? 1.0 : 0.0);

      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }

    projectToScreen(x, y, z, viewIdx = 0) {
      return this.projectWorldToScreen(x, y, z, viewIdx);
    }

    projectWorldToScreen(x, y, z, viewIdx = 0) {
      const rect = this.viewRects[viewIdx];
      if (!rect || !rect.viewProj) return null;
      const m = rect.viewProj;
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cw <= 0.05) return null;
      const ndcX = cx / cw;
      const ndcY = cy / cw;
      if (ndcX < -1.12 || ndcX > 1.12 || ndcY < -1.08 || ndcY > 1.08) return null;
      return {
        x: rect.cssVx + (ndcX * 0.5 + 0.5) * rect.cssVw,
        y: rect.cssVy + (-ndcY * 0.5 + 0.5) * rect.cssVh,
        dist: cw,
      };
    }

    render(state, viewsOrPlayerId, optsOrPose = {}, maybeOpts = {}) {
      const gl = this.gl;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const clientW = Math.max(2, this.canvas.clientWidth || 2);
      const clientH = Math.max(2, this.canvas.clientHeight || 2);
      const w = Math.max(2, Math.floor(clientW * dpr));
      const h = Math.max(2, Math.floor(clientH * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }

      if (state && state.track && (!this.track || this.track.id !== state.track.id)) {
        this.setTrack(state.track);
      }

      let views;
      let opts;
      if (Array.isArray(viewsOrPlayerId)) {
        views = viewsOrPlayerId;
        opts = optsOrPose || {};
      } else {
        opts = maybeOpts || {};
        views = [{
          playerId: viewsOrPlayerId,
          localPose: optsOrPose || null,
          lookBack: Boolean(opts.lookBack),
        }];
      }

      const now = performance.now() * 0.001;
      const dt = Math.min(0.05, Math.max(0.004, opts.dt || 0.016));
      const racers = (state && state.racers) ? state.racers : [];

      // Pre-compute interpolated / local pose for every racer once per frame
      const poseById = new Map();
      for (const v of views) {
        if (v && v.playerId && v.localPose) {
          poseById.set(v.playerId, {
            rx: v.localPose.x,
            ry: v.localPose.y,
            rz: v.localPose.z,
            ryaw: v.localPose.yaw,
            rSteer: v.localPose.steer || 0,
            isBoosting: Boolean(v.localPose.boostActive),
            speed: Math.abs(v.localPose.speed || 0),
          });
        }
      }
      for (const r of racers) {
        if (poseById.has(r.id)) continue;
        let rx = r.x, ry = r.y, rz = r.z, ryaw = r.yaw;
        let interp = this.remoteInterp.get(r.id);
        if (!interp) {
          interp = { x: rx, y: ry, z: rz, yaw: ryaw };
          this.remoteInterp.set(r.id, interp);
        } else {
          const k = 1 - Math.exp(-15 * dt);
          interp.x += (rx - interp.x) * k;
          interp.y += (ry - interp.y) * k;
          interp.z += (rz - interp.z) * k;
          let dyaw = ryaw - interp.yaw;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          interp.yaw += dyaw * k;
        }
        poseById.set(r.id, {
          rx: interp.x,
          ry: interp.y,
          rz: interp.z,
          ryaw: interp.yaw,
          rSteer: r.steer || 0,
          isBoosting: Boolean(r.boostActive),
          speed: Math.abs(r.speed || 0),
        });
      }

      const viewCount = Math.min(2, Math.max(1, views.length));
      this.viewRects = [];

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.SCISSOR_TEST);
      gl.clearColor(this.skyColor[0], this.skyColor[1], this.skyColor[2], 1.0);
      gl.useProgram(this.program);
      gl.uniform3fv(this.loc.uFogColor, this.fogColor);
      gl.uniform1f(this.loc.uFogNear, 115.0);
      gl.uniform1f(this.loc.uFogFar, 450.0);

      const idMat = matIdentity();

      for (let vi = 0; vi < viewCount; vi++) {
        const view = views[vi] || {};
        const viewPid = view.playerId;

        let vx = 0, vy = 0, vw = w, vh = h;
        let cssVx = 0, cssVy = 0, cssVw = clientW, cssVh = clientH;
        if (viewCount === 2) {
          const halfH = Math.floor(h * 0.5);
          const halfCssH = clientH * 0.5;
          if (vi === 0) {
            // Top viewport in GL (y from bottom) = Player 1
            vy = halfH;
            vh = h - halfH;
            cssVy = 0;
            cssVh = halfCssH;
          } else {
            // Bottom viewport in GL = Player 2
            vy = 0;
            vh = halfH;
            cssVy = halfCssH;
            cssVh = clientH - halfCssH;
          }
        }

        gl.viewport(vx, vy, vw, vh);
        gl.scissor(vx, vy, vw, vh);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        const followPose = view.localPose
          || racers.find((r) => r.id === viewPid)
          || racers[0]
          || { x: 0, y: 1, z: 68, yaw: 1.57, steer: 0, speed: 0 };
        const fpResolved = poseById.get(viewPid);

        const fyaw = followPose.yaw || 0;
        const lookBack = Boolean(view.lookBack);
        const backSign = lookBack ? -1 : 1;
        const fx = Math.sin(fyaw) * backSign;
        const fz = Math.cos(fyaw) * backSign;

        // First-person cockpit eye position (just behind halo/nose) or rear T-cam look-back
        const eye = lookBack
          ? [followPose.x - fx * 0.55, followPose.y + 1.42, followPose.z - fz * 0.55]
          : [followPose.x + fx * 0.06, followPose.y + 1.08, followPose.z + fz * 0.06];
        const target = lookBack
          ? [followPose.x + fx * 24.0, followPose.y + 1.05, followPose.z + fz * 24.0]
          : [followPose.x + fx * 30.0, followPose.y + 0.96, followPose.z + fz * 30.0];

        const vs = this.viewStates[vi] || (this.viewStates[vi] = { camFovDeg: 68, camRoll: 0 });
        const boostFov = Boolean((followPose && followPose.boostActive) || (fpResolved && fpResolved.isBoosting));
        const spdRatio = Math.min(1.0, Math.abs(followPose.speed || 0) / 48.0);
        const baseFov = viewCount === 2 ? 72 : 67;
        const targetFov = boostFov ? (baseFov + 19) : (baseFov + spdRatio * 13);
        vs.camFovDeg += (targetFov - vs.camFovDeg) * (1 - Math.exp(-8 * dt));

        const targetRoll = lookBack ? 0.0 : -(followPose.steer || 0) * 0.036 * Math.min(1, spdRatio * 1.4);
        vs.camRoll += (targetRoll - vs.camRoll) * (1 - Math.exp(-10 * dt));
        const sinR = Math.sin(vs.camRoll);
        const cosR = Math.cos(vs.camRoll);
        const upVec = [-fz * sinR, cosR, fx * sinR];

        const projMat = matPerspective((vs.camFovDeg * Math.PI) / 180, vw / Math.max(1, vh), 0.22, 620.0);
        const viewMat = matLookAt(eye, target, upVec);
        const viewProj = matMul(projMat, viewMat);
        this.viewRects[vi] = { viewProj, cssVx, cssVy, cssVw, cssVh };

        gl.uniformMatrix4fv(this.loc.uProj, false, projMat);
        gl.uniformMatrix4fv(this.loc.uView, false, viewMat);

        // Draw static track geometry
        for (const grp of this.staticTrackGroups) {
          this._drawMesh(grp.mesh, idMat, grp.tex, [1, 1, 1], 1.0, grp.unlit);
        }

        // Draw Racers (F1 external cars for others, F1 cockpit nose + front wheels for active viewer)
        for (const r of racers) {
          const rp = poseById.get(r.id);
          if (!rp) continue;
          const { rx, ry, rz, ryaw, rSteer, isBoosting } = rp;
          const bodyCol = hexToRgb(r.color);
          const cy = Math.cos(ryaw);
          const sy = Math.sin(ryaw);
          const carRoll = -rSteer * 0.045;

          if (r.id === viewPid) {
            if (!lookBack) {
              const mCockpit = matCompose(rx, ry, rz, ryaw, 0, carRoll * 0.3, 1, 1, 1);
              this._drawMesh(this.cockpitMeshes.body, mCockpit, this.textures.texWhite, bodyCol, 1.0, false);
              this._drawMesh(this.cockpitMeshes.trim, mCockpit, this.textures.texWhite, [1, 1, 1], 1.0, false);

              // Steerable F1 front wheels visible beside the nose cone
              for (const side of [-0.90, 0.90]) {
                const lx = side;
                const lz = 1.24;
                const wx = rx + lx * cy + lz * sy;
                const wz = rz - lx * sy + lz * cy;
                const mWheel = matCompose(wx, ry + 0.39, wz, ryaw - rSteer * 0.44, 0, 0, 1, 1, 1);
                this._drawMesh(this.kartMeshes.frontWheel, mWheel, this.textures.texWhite, [1, 1, 1], 1.0, false);
              }
            }
            continue;
          }

          const mCar = matCompose(rx, ry, rz, ryaw, 0, carRoll, 1, 1, 1);
          this._drawMesh(this.kartMeshes.body, mCar, this.textures.texWhite, bodyCol, 1.0, false);
          this._drawMesh(this.kartMeshes.trim, mCar, this.textures.texWhite, [1, 1, 1], 1.0, false);

          for (const side of [-0.90, 0.90]) {
            const lx = side;
            const lz = 1.24;
            const wx = rx + lx * cy + lz * sy;
            const wz = rz - lx * sy + lz * cy;
            const mWheel = matCompose(wx, ry + 0.39, wz, ryaw - rSteer * 0.44, 0, 0, 1, 1, 1);
            this._drawMesh(this.kartMeshes.frontWheel, mWheel, this.textures.texWhite, [1, 1, 1], 1.0, false);
          }

          if (isBoosting) {
            const flen = 0.85 + Math.sin(now * 48) * 0.25;
            const mFlame = matCompose(
              rx - sy * 1.92,
              ry + 0.44,
              rz - cy * 1.92,
              ryaw, 0, 0,
              0.24, 0.24, flen
            );
            this._drawMesh(this.cubeMesh, mFlame, this.textures.texWhite, [0.35, 0.78, 1.0], 0.92, true);
          }
        }
      }

      gl.disable(gl.SCISSOR_TEST);
    }
  }

  window.KartkampRenderer3D = KartkampRenderer3D;
})();

