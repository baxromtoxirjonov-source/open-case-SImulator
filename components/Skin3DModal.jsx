"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { buildItem3DMesh } from "../lib/skin3dGeometry";

const DEFAULT_IMG_PREFIX = "https://community.fastly.steamstatic.com/economy/image/";

function hexToRgbNorm(hex) {
  const clean = (hex || "#4b69ff").replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.3, 0.45, 1.0];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function resolveFullImageUrl(imgPrefix, imgPath, size = "512fx384f") {
  if (!imgPath) return "";
  if (imgPath.startsWith("http://") || imgPath.startsWith("https://")) {
    return imgPath;
  }
  return `${imgPrefix || DEFAULT_IMG_PREFIX}${imgPath}/${size}`;
}

/**
 * Create a procedural fallback texture canvas in the item's rarity palette
 * so the 3D mesh always renders cleanly while or if the CDN image loads.
 */
function createFallbackTextureCanvas(rarityColor) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, "#1d2536");
  grad.addColorStop(0.5, rarityColor || "#4b69ff");
  grad.addColorStop(1, "#121722");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 2;
  for (let i = -256; i < 512; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 256, 256);
    ctx.stroke();
  }
  return canvas;
}

/**
 * Crop to opaque weapon bounds, auto-align gun orientation so muzzle faces +X,
 * and dilate colors into transparent edges so 3D side faces never show seams.
 */
function processImageToTextureCanvas(img, category) {
  const w = img.naturalWidth || img.width || 256;
  const h = img.naturalHeight || img.height || 256;

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = w;
  srcCanvas.height = h;
  const sCtx = srcCanvas.getContext("2d", { willReadFrequently: true });
  sCtx.drawImage(img, 0, 0, w, h);

  const imgData = sCtx.getImageData(0, 0, w, h);
  const { data } = imgData;

  let minX = w;
  let maxX = -1;
  let minY = h;
  let maxY = -1;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      if (a > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        sumR += data[idx];
        sumG += data[idx + 1];
        sumB += data[idx + 2];
        count += 1;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { canvas: srcCanvas, accentRgb: [0.6, 0.7, 0.9] };
  }

  // Detect left-vs-right weapon orientation: stock/grip side has taller vertical span than muzzle
  let flipX = false;
  if (category !== "Sticker / Patch" && category !== "Gloves") {
    const bw = maxX - minX + 1;
    const band = Math.max(4, Math.floor(bw * 0.24));
    let leftSpanSum = 0;
    let rightSpanSum = 0;

    for (let x = minX; x < minX + band; x++) {
      let colMin = h;
      let colMax = -1;
      for (let y = minY; y <= maxY; y++) {
        if (data[(y * w + x) * 4 + 3] > 24) {
          if (y < colMin) colMin = y;
          if (y > colMax) colMax = y;
        }
      }
      if (colMax >= colMin) leftSpanSum += colMax - colMin + 1;
    }

    for (let x = maxX - band + 1; x <= maxX; x++) {
      let colMin = h;
      let colMax = -1;
      for (let y = minY; y <= maxY; y++) {
        if (data[(y * w + x) * 4 + 3] > 24) {
          if (y < colMin) colMin = y;
          if (y > colMax) colMax = y;
        }
      }
      if (colMax >= colMin) rightSpanSum += colMax - colMin + 1;
    }

    // If right side is taller than left side, the muzzle points left in the source PNG -> flip X
    if (rightSpanSum > leftSpanSum * 1.06) {
      flipX = true;
    }
  }

  const size = 512;
  const outCanvas = document.createElement("canvas");
  outCanvas.width = size;
  outCanvas.height = size;
  const oCtx = outCanvas.getContext("2d", { willReadFrequently: true });

  const pad = category === "Sticker / Patch" ? 18 : 6;
  oCtx.save();
  if (flipX) {
    oCtx.translate(size, 0);
    oCtx.scale(-1, 1);
  }
  oCtx.drawImage(
    srcCanvas,
    minX,
    minY,
    maxX - minX + 1,
    maxY - minY + 1,
    pad,
    pad,
    size - pad * 2,
    size - pad * 2
  );
  oCtx.restore();

  // Dilate opaque edge colors into transparent pixels so 3D extrusion bevels wrap cleanly
  const outImg = oCtx.getImageData(0, 0, size, size);
  const px = outImg.data;
  const totalPx = size * size;
  let alphaFlags = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    alphaFlags[i] = px[i * 4 + 3] > 28 ? 1 : 0;
  }

  for (let pass = 0; pass < 26; pass++) {
    const nextFlags = new Uint8Array(alphaFlags);
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        if (alphaFlags[i]) continue;
        const neighbors = [i - 1, i + 1, i - size, i + size];
        for (const n of neighbors) {
          if (alphaFlags[n]) {
            const p = i * 4;
            const np = n * 4;
            px[p] = px[np];
            px[p + 1] = px[np + 1];
            px[p + 2] = px[np + 2];
            px[p + 3] = 255;
            nextFlags[i] = 1;
            break;
          }
        }
      }
    }
    alphaFlags = nextFlags;
  }

  // Fill any remaining outer corners with the mean skin color
  const meanR = count > 0 ? Math.round(sumR / count) : 45;
  const meanG = count > 0 ? Math.round(sumG / count) : 55;
  const meanB = count > 0 ? Math.round(sumB / count) : 75;
  for (let i = 0; i < totalPx; i++) {
    if (!alphaFlags[i]) {
      const p = i * 4;
      px[p] = meanR;
      px[p + 1] = meanG;
      px[p + 2] = meanB;
      px[p + 3] = 255;
    }
  }
  oCtx.putImageData(outImg, 0, 0);

  return {
    canvas: outCanvas,
    accentRgb: [meanR / 255, meanG / 255, meanB / 255],
  };
}

// ============================================================================
// MINIMAL MATRIX MATH (COLUMN-MAJOR FOR WEBGL)
// ============================================================================
function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4ModelTransform(rotX, rotY, translateZ, floatBobY) {
  const cx = Math.cos(rotX);
  const sx = Math.sin(rotX);
  const cy = Math.cos(rotY);
  const sy = Math.sin(rotY);

  // T(0, bob, translateZ) * Rx(rotX) * Ry(rotY)
  return new Float32Array([
    cy, sx * sy, -cx * sy, 0,
    0, cx, sx, 0,
    sy, -sx * cy, cx * cy, 0,
    0, floatBobY, translateZ, 1,
  ]);
}

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aMatId;

uniform mat4 uModelMat;
uniform mat4 uProjMat;

out vec2 vUv;
out vec3 vNormal;
out vec3 vViewPos;
out vec3 vLocalPos;
out float vMatId;

void main() {
  vec4 viewPos = uModelMat * vec4(aPosition, 1.0);
  vViewPos = viewPos.xyz;
  vNormal = normalize(mat3(uModelMat) * aNormal);
  vUv = aUv;
  vLocalPos = aPosition;
  vMatId = aMatId;
  gl_Position = uProjMat * viewPos;
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vNormal;
in vec3 vViewPos;
in vec3 vLocalPos;
in float vMatId;

uniform sampler2D uSkinTex;
uniform vec3 uRarityColor;
uniform vec3 uAccentColor;
uniform float uWear;
uniform float uTime;

out vec4 fragColor;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(-vViewPos);
  int matId = int(vMatId + 0.5);

  vec4 texSample = texture(uSkinTex, clamp(vUv, 0.01, 0.99));
  vec3 baseColor = texSample.rgb;
  float shininess = mix(72.0, 14.0, clamp(uWear, 0.0, 1.0));
  float specStrength = mix(0.85, 0.22, clamp(uWear, 0.0, 1.0));

  // Procedural Battle-Scarred micro-wear
  float scratchNoise = hash3(floor(vLocalPos * 28.0));
  float wearMask = smoothstep(0.55 - uWear * 0.45, 0.95, scratchNoise) * uWear;

  if (matId == 0) {
    // Painted weapon skin surface
    vec3 wornSteel = vec3(0.16, 0.19, 0.24);
    baseColor = mix(baseColor, wornSteel, wearMask * 0.55);
  } else if (matId == 1) {
    // Dark brushed gunmetal steel
    baseColor = mix(vec3(0.11, 0.13, 0.17), uAccentColor, 0.12);
    shininess = 64.0;
    specStrength = 0.72;
  } else if (matId == 2) {
    // Rarity / anodized accent trim
    baseColor = mix(uRarityColor, uAccentColor, 0.35);
    shininess = 96.0;
    specStrength = 0.95;
  } else if (matId == 3) {
    // StatTrak orange digital counter
    float pulse = 0.85 + 0.15 * sin(uTime * 4.5);
    fragColor = vec4(vec3(1.0, 0.42, 0.04) * pulse, 1.0);
    return;
  } else {
    // Scope glass / holo reflection
    float fresnelGlass = pow(1.0 - max(dot(N, V), 0.0), 2.2);
    vec3 glass = mix(vec3(0.05, 0.12, 0.22), uRarityColor * 0.9, fresnelGlass);
    fragColor = vec4(glass + vec3(0.25) * fresnelGlass, 1.0);
    return;
  }

  // Studio 3-point lighting + rarity rim light
  vec3 L1 = normalize(vec3(0.65, 0.82, 0.75));
  vec3 L2 = normalize(vec3(-0.8, 0.2, 0.5));
  vec3 L3 = normalize(vec3(0.0, -0.6, -0.85));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0) * 0.45;
  float diff3 = max(dot(N, L3), 0.0) * 0.35;

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = pow(max(dot(N, H1), 0.0), shininess) * specStrength;
  float spec2 = pow(max(dot(N, H2), 0.0), shininess * 0.7) * (specStrength * 0.45);

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

  vec3 ambient = baseColor * 0.34;
  vec3 diffuse = baseColor * (diff1 * 0.95 + diff2 + diff3);
  vec3 specular = vec3(1.0, 0.98, 0.95) * spec1 + mix(vec3(0.75, 0.85, 1.0), uRarityColor, 0.4) * spec2;
  vec3 rim = uRarityColor * fresnel * 0.62;

  vec3 color = ambient + diffuse + specular + rim;
  // Subtle ACES-like tone curve
  color = color / (color + vec3(0.72));
  color = pow(color, vec3(0.92));

  fragColor = vec4(color, 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader error: ${info}`);
  }
  return shader;
}

export default function Skin3DModal({ item, imgPrefix, rarityColor = "#ffd700", onClose }) {
  const canvasRef = useRef(null);
  const [autoSpin, setAutoSpin] = useState(true);
  const [webglError, setWebglError] = useState(false);
  const [textureStatus, setTextureStatus] = useState("loading");

  const autoSpinRef = useRef(true);
  const stateRef = useRef({
    rotX: 0.22,
    rotY: -0.58,
    velX: 0,
    velY: 0,
    zoom: 3.15,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    autoSpinRef.current = autoSpin;
  }, [autoSpin]);

  // Attach non-passive wheel listener so zooming does not scroll the page or log warnings
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!item || !canvas) return undefined;
    function onWheel(e) {
      e.preventDefault();
      const st = stateRef.current;
      st.zoom = Math.max(1.75, Math.min(5.0, st.zoom + e.deltaY * 0.002));
    }
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [item]);

  // Close on Escape key
  useEffect(() => {
    if (!item) return undefined;
    function onKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, onClose]);

  const modelData = useMemo(() => (item ? buildItem3DMesh(item) : null), [item]);
  const fullImgUrl = useMemo(
    () => (item ? resolveFullImageUrl(imgPrefix, item.img, "512fx384f") : ""),
    [item, imgPrefix]
  );

  // Reset camera pose whenever a new dropped item opens
  useEffect(() => {
    if (!item) return;
    stateRef.current.rotX = 0.2;
    stateRef.current.rotY = -0.55;
    stateRef.current.velX = 0;
    stateRef.current.velY = 0;
    stateRef.current.zoom = 3.15;
  }, [item]);

  useEffect(() => {
    if (!item || !modelData || !canvasRef.current) return undefined;
    const canvas = canvasRef.current;
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });

    if (!gl) {
      setWebglError(true);
      return undefined;
    }
    setWebglError(false);

    let program;
    try {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program));
      }
    } catch {
      setWebglError(true);
      return undefined;
    }

    const { mesh, category } = modelData;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const makeBuffer = (target, data, loc, size) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(target, buf);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      if (loc !== null) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      }
      return buf;
    };

    const posBuf = makeBuffer(gl.ARRAY_BUFFER, mesh.positions, 0, 3);
    const normBuf = makeBuffer(gl.ARRAY_BUFFER, mesh.normals, 1, 3);
    const uvBuf = makeBuffer(gl.ARRAY_BUFFER, mesh.uvs, 2, 2);
    const matBuf = makeBuffer(gl.ARRAY_BUFFER, mesh.matIds, 3, 1);
    const idxBuf = makeBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, null, 0);

    // Upload initial procedural fallback texture immediately
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const fallbackCanvas = createFallbackTextureCanvas(rarityColor);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fallbackCanvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    const rarityRgb = hexToRgbNorm(rarityColor);
    let accentRgb = [...rarityRgb];
    let cancelled = false;

    if (fullImgUrl) {
      setTextureStatus("loading");
      const proxySrc = `/api/skin-image?url=${encodeURIComponent(fullImgUrl)}`;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (cancelled) return;
        try {
          const processed = processImageToTextureCanvas(img, category);
          accentRgb = processed.accentRgb;
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, processed.canvas);
          gl.generateMipmap(gl.TEXTURE_2D);
          setTextureStatus("ready");
        } catch {
          setTextureStatus("fallback");
        }
      };
      img.onerror = () => {
        if (!cancelled) setTextureStatus("fallback");
      };
      img.src = proxySrc;
    } else {
      setTextureStatus("fallback");
    }

    const uModelMat = gl.getUniformLocation(program, "uModelMat");
    const uProjMat = gl.getUniformLocation(program, "uProjMat");
    const uSkinTex = gl.getUniformLocation(program, "uSkinTex");
    const uRarityColor = gl.getUniformLocation(program, "uRarityColor");
    const uAccentColor = gl.getUniformLocation(program, "uAccentColor");
    const uWear = gl.getUniformLocation(program, "uWear");
    const uTime = gl.getUniformLocation(program, "uTime");

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);

    const wearVal = typeof item.floatValue === "number" ? item.floatValue : 0.08;
    let rafId = 0;
    const startTime = performance.now();

    function render(now) {
      if (cancelled) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const displayW = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const displayH = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== displayW || canvas.height !== displayH) {
        canvas.width = displayW;
        canvas.height = displayH;
      }

      const st = stateRef.current;
      if (!st.dragging) {
        if (autoSpinRef.current) {
          st.rotY += 0.0085;
        }
        st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + st.velX));
        st.rotY += st.velY;
        st.velX *= 0.92;
        st.velY *= 0.92;
      }

      const elapsed = (now - startTime) * 0.001;
      const bobY = Math.sin(elapsed * 2.1) * 0.04;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(program);
      gl.bindVertexArray(vao);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uSkinTex, 0);

      const proj = mat4Perspective(0.66, canvas.width / canvas.height, 0.1, 30);
      const model = mat4ModelTransform(st.rotX, st.rotY, -st.zoom, bobY);

      gl.uniformMatrix4fv(uProjMat, false, proj);
      gl.uniformMatrix4fv(uModelMat, false, model);
      gl.uniform3fv(uRarityColor, rarityRgb);
      gl.uniform3fv(uAccentColor, accentRgb);
      gl.uniform1f(uWear, wearVal);
      gl.uniform1f(uTime, elapsed);

      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
      rafId = requestAnimationFrame(render);
    }

    rafId = requestAnimationFrame(render);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      gl.deleteTexture(texture);
      gl.deleteBuffer(posBuf);
      gl.deleteBuffer(normBuf);
      gl.deleteBuffer(uvBuf);
      gl.deleteBuffer(matBuf);
      gl.deleteBuffer(idxBuf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  }, [item, modelData, fullImgUrl, rarityColor]);

  if (!item) return null;

  function handlePointerDown(e) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    stateRef.current.dragging = true;
    stateRef.current.lastX = e.clientX;
    stateRef.current.lastY = e.clientY;
    stateRef.current.velX = 0;
    stateRef.current.velY = 0;
  }

  function handlePointerMove(e) {
    const st = stateRef.current;
    if (!st.dragging) return;
    const dx = e.clientX - st.lastX;
    const dy = e.clientY - st.lastY;
    st.lastX = e.clientX;
    st.lastY = e.clientY;

    const dRotY = dx * 0.011;
    const dRotX = dy * 0.011;
    st.rotY += dRotY;
    st.rotX = Math.max(-1.25, Math.min(1.25, st.rotX + dRotX));
    st.velY = dRotY * 0.45;
    st.velX = dRotX * 0.45;
  }

  function handlePointerUp() {
    stateRef.current.dragging = false;
  }

  function adjustZoom(delta) {
    const st = stateRef.current;
    st.zoom = Math.max(1.75, Math.min(5.0, st.zoom + delta));
  }

  function resetCamera() {
    const st = stateRef.current;
    st.rotX = 0.2;
    st.rotY = -0.55;
    st.velX = 0;
    st.velY = 0;
    st.zoom = 3.15;
  }

  const wearPct =
    typeof item.floatValue === "number"
      ? Math.max(0, Math.min(100, item.floatValue * 100))
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`3D Inspect: ${item.name}`}
      style={modalStyles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        style={{
          ...modalStyles.dialog,
          borderColor: rarityColor,
          boxShadow: `0 0 65px ${rarityColor}40, 0 24px 60px rgba(0,0,0,0.8)`,
        }}
      >
        {/* Top Header */}
        <div style={modalStyles.header}>
          <div style={modalStyles.badgeRow}>
            <span
              style={{
                ...modalStyles.rarityPill,
                color: rarityColor,
                borderColor: `${rarityColor}66`,
                backgroundColor: `${rarityColor}1e`,
              }}
            >
              {item.rarity}
            </span>
            <span style={modalStyles.categoryPill}>3D · {modelData?.category || "Item"}</span>
            {item.isStatTrak && <span style={modalStyles.statTrakPill}>StatTrak™</span>}
          </div>

          <button
            type="button"
            onClick={onClose}
            style={modalStyles.closeBtn}
            aria-label="Close 3D viewer"
          >
            ✕
          </button>
        </div>

        {/* 3D Viewport Stage */}
        <div
          style={{
            ...modalStyles.stage,
            background: `radial-gradient(circle at 50% 48%, ${rarityColor}2b 0%, #101624 52%, #070a10 100%)`,
          }}
        >
          {webglError ? (
            <div style={modalStyles.fallbackBox}>
              <img
                src={fullImgUrl}
                alt={item.name}
                style={modalStyles.fallbackImg}
              />
              <p style={modalStyles.hintText}>WebGL2 unavailable in this browser; showing 2D view.</p>
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={modalStyles.canvas}
            />
          )}

          {/* Bottom-left reference thumbnail & drag hint */}
          <div style={modalStyles.stageOverlayBottom}>
            <div style={modalStyles.thumbBadge}>
              {fullImgUrl && (
                <img src={fullImgUrl} alt="" style={modalStyles.thumbImg} />
              )}
              <span style={modalStyles.hintText}>
                {textureStatus === "loading"
                  ? "Loading skin texture..."
                  : "Drag to rotate 360° · Scroll to zoom"}
              </span>
            </div>

            <div style={modalStyles.controlsRow}>
              <button
                type="button"
                onClick={() => adjustZoom(-0.35)}
                style={modalStyles.ctrlBtn}
                title="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(0.35)}
                style={modalStyles.ctrlBtn}
                title="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setAutoSpin((s) => !s)}
                style={{
                  ...modalStyles.ctrlBtn,
                  ...(autoSpin ? modalStyles.ctrlBtnActive : {}),
                }}
              >
                {autoSpin ? "Auto-Spin: On" : "Auto-Spin: Off"}
              </button>
              <button type="button" onClick={resetCamera} style={modalStyles.ctrlBtn}>
                Reset
              </button>
            </div>
          </div>
        </div>

        {/* Item Info Footer */}
        <div style={modalStyles.footer}>
          <div>
            <h2 style={modalStyles.itemTitle}>
              {item.isStatTrak && <span style={{ color: "#cf6a32" }}>StatTrak™ </span>}
              {item.name}
            </h2>
            <div style={modalStyles.metaLine}>
              {item.wear ? (
                <span>
                  {item.wear.name} · Float {item.floatValue.toFixed(8)}
                </span>
              ) : item.containerType === "capsule" ? (
                <span>Sticker / Patch Capsule Item</span>
              ) : (
                <span>Vanilla (No Float)</span>
              )}
              {item.containerName && <span> · {item.containerName}</span>}
            </div>

            {wearPct !== null && (
              <div style={modalStyles.floatBarWrap} title={`Float: ${item.floatValue.toFixed(8)}`}>
                <div style={modalStyles.floatBarTrack}>
                  <div
                    style={{
                      ...modalStyles.floatMarker,
                      left: `${wearPct}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <button type="button" onClick={onClose} style={modalStyles.collectBtn}>
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

const modalStyles = {
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 999,
    background: "rgba(4, 7, 12, 0.84)",
    backdropFilter: "blur(8px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  dialog: {
    width: "min(860px, 100%)",
    background: "#0c111b",
    borderWidth: 1,
    borderStyle: "solid",
    borderRadius: 18,
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "14px 18px",
    borderBottom: "1px solid #1e273a",
    background: "#101624",
  },
  badgeRow: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  rarityPill: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    padding: "4px 10px",
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: "solid",
  },
  categoryPill: {
    fontSize: 11,
    fontWeight: 700,
    color: "#cbd5e1",
    background: "#182133",
    border: "1px solid #2b3854",
    padding: "4px 10px",
    borderRadius: 999,
  },
  statTrakPill: {
    fontSize: 11,
    fontWeight: 800,
    color: "#ff9b4a",
    background: "rgba(207, 106, 50, 0.18)",
    border: "1px solid rgba(207, 106, 50, 0.55)",
    padding: "4px 10px",
    borderRadius: 999,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    border: "1px solid #2a364e",
    background: "#151d2e",
    color: "#cbd5e1",
    fontSize: 15,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  stage: {
    position: "relative",
    width: "100%",
    height: "clamp(320px, 52vh, 460px)",
    userSelect: "none",
    touchAction: "none",
  },
  canvas: {
    width: "100%",
    height: "100%",
    display: "block",
    cursor: "grab",
  },
  fallbackBox: {
    width: "100%",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  fallbackImg: {
    maxWidth: "65%",
    maxHeight: "65%",
    objectFit: "contain",
  },
  stageOverlayBottom: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 12,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    pointerEvents: "none",
  },
  thumbBadge: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "5px 10px",
    borderRadius: 10,
    background: "rgba(12, 17, 27, 0.78)",
    border: "1px solid #243047",
    pointerEvents: "auto",
  },
  thumbImg: {
    width: 42,
    height: 30,
    objectFit: "contain",
  },
  hintText: {
    fontSize: 12,
    color: "#9aa8bf",
  },
  controlsRow: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    pointerEvents: "auto",
  },
  ctrlBtn: {
    background: "rgba(16, 22, 36, 0.88)",
    color: "#dbe4f2",
    border: "1px solid #2c3954",
    borderRadius: 8,
    padding: "6px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
  },
  ctrlBtnActive: {
    borderColor: "#e6b84c",
    color: "#ffd977",
  },
  footer: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 14,
    padding: "16px 18px",
    borderTop: "1px solid #1e273a",
    background: "#0f1522",
  },
  itemTitle: {
    margin: 0,
    fontSize: "clamp(1.05rem, 2.4vw, 1.4rem)",
    fontWeight: 800,
    color: "#f8fafc",
  },
  metaLine: {
    marginTop: 4,
    fontSize: 13,
    color: "#9aa8bf",
  },
  floatBarWrap: {
    marginTop: 8,
    width: "min(280px, 72vw)",
  },
  floatBarTrack: {
    position: "relative",
    height: 6,
    borderRadius: 999,
    background:
      "linear-gradient(90deg, #3b82f6 0%, #22c55e 15%, #eab308 38%, #f97316 45%, #ef4444 100%)",
  },
  floatMarker: {
    position: "absolute",
    top: -3,
    width: 3,
    height: 12,
    borderRadius: 2,
    background: "#ffffff",
    boxShadow: "0 0 6px #ffffff",
    transform: "translateX(-50%)",
  },
  collectBtn: {
    background: "linear-gradient(135deg, #f0c453 0%, #c89122 100%)",
    color: "#111318",
    border: "none",
    borderRadius: 10,
    padding: "11px 24px",
    fontSize: 14,
    fontWeight: 800,
    cursor: "pointer",
    boxShadow: "0 6px 20px rgba(230,184,76,0.3)",
  },
};
