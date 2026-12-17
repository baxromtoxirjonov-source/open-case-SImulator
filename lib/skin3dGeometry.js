/**
 * Procedural 3D weapon, knife, glove, and capsule-emblem geometry builders
 * for the WebGL2 CS2 skin viewer.
 *
 * Coordinate convention:
 *   +X = muzzle / blade tip direction (right)
 *   +Y = up
 *   +Z = toward viewer (side thickness)
 */

// Material IDs read by the fragment shader
export const MAT_SKIN = 0;
export const MAT_METAL = 1;
export const MAT_ACCENT = 2;
export const MAT_STATTRAK = 3;
export const MAT_GLASS = 4;

function vecSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vecCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vecNorm(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function rotatePoint(p, rx, ry, rz) {
  let [x, y, z] = p;
  if (rx) {
    const c = Math.cos(rx);
    const s = Math.sin(rx);
    [y, z] = [y * c - z * s, y * s + z * c];
  }
  if (ry) {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  if (rz) {
    const c = Math.cos(rz);
    const s = Math.sin(rz);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x, y, z];
}

/**
 * Create a mutable mesh builder that accumulates triangles with positions,
 * normals, and material IDs, then normalizes the final mesh into a unit sphere.
 */
function createMeshBuilder() {
  const positions = [];
  const normals = [];
  const matIds = [];
  const indices = [];

  function pushVertex(pos, norm, matId) {
    const idx = positions.length / 3;
    positions.push(pos[0], pos[1], pos[2]);
    normals.push(norm[0], norm[1], norm[2]);
    matIds.push(matId);
    return idx;
  }

  function addQuad(v0, v1, v2, v3, normal, matId) {
    const n = vecNorm(normal);
    const i0 = pushVertex(v0, n, matId);
    const i1 = pushVertex(v1, n, matId);
    const i2 = pushVertex(v2, n, matId);
    const i3 = pushVertex(v3, n, matId);
    indices.push(i0, i1, i2, i0, i2, i3);
  }

  function addBox(cx, cy, cz, sx, sy, sz, matId = MAT_SKIN, rx = 0, ry = 0, rz = 0) {
    const hx = sx * 0.5;
    const hy = sy * 0.5;
    const hz = sz * 0.5;
    const localCorners = [
      [-hx, -hy, hz],
      [hx, -hy, hz],
      [hx, hy, hz],
      [-hx, hy, hz],
      [-hx, -hy, -hz],
      [hx, -hy, -hz],
      [hx, hy, -hz],
      [-hx, hy, -hz],
    ];
    const pts = localCorners.map((c) => {
      const r = rotatePoint(c, rx, ry, rz);
      return [r[0] + cx, r[1] + cy, r[2] + cz];
    });
    const rotN = (n) => rotatePoint(n, rx, ry, rz);

    addQuad(pts[0], pts[1], pts[2], pts[3], rotN([0, 0, 1]), matId); // +Z
    addQuad(pts[5], pts[4], pts[7], pts[6], rotN([0, 0, -1]), matId); // -Z
    addQuad(pts[3], pts[2], pts[6], pts[7], rotN([0, 1, 0]), matId); // +Y
    addQuad(pts[4], pts[5], pts[1], pts[0], rotN([0, -1, 0]), matId); // -Y
    addQuad(pts[1], pts[5], pts[6], pts[2], rotN([1, 0, 0]), matId); // +X
    addQuad(pts[4], pts[0], pts[3], pts[7], rotN([-1, 0, 0]), matId); // -X
  }

  function addCylinder(
    x1,
    y1,
    z1,
    x2,
    y2,
    z2,
    r1,
    r2 = r1,
    segments = 16,
    matId = MAT_METAL,
    capped = true
  ) {
    const p1 = [x1, y1, z1];
    const p2 = [x2, y2, z2];
    const axis = vecSub(p2, p1);
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < 1e-5) return;

    const dir = [axis[0] / len, axis[1] / len, axis[2] / len];
    const ref = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = vecNorm(vecCross(dir, ref));
    const v = vecNorm(vecCross(dir, u));

    const ring1 = [];
    const ring2 = [];
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const radial = [
        u[0] * cos + v[0] * sin,
        u[1] * cos + v[1] * sin,
        u[2] * cos + v[2] * sin,
      ];
      const q1 = [p1[0] + radial[0] * r1, p1[1] + radial[1] * r1, p1[2] + radial[2] * r1];
      const q2 = [p2[0] + radial[0] * r2, p2[1] + radial[1] * r2, p2[2] + radial[2] * r2];
      ring1.push(pushVertex(q1, radial, matId));
      ring2.push(pushVertex(q2, radial, matId));
    }

    for (let i = 0; i < segments; i++) {
      indices.push(ring1[i], ring1[i + 1], ring2[i + 1], ring1[i], ring2[i + 1], ring2[i]);
    }

    if (capped) {
      const c1 = pushVertex(p1, [-dir[0], -dir[1], -dir[2]], matId);
      const c2 = pushVertex(p2, dir, matId);
      for (let i = 0; i < segments; i++) {
        const theta1 = (i / segments) * Math.PI * 2;
        const theta2 = ((i + 1) / segments) * Math.PI * 2;
        const makePt = (p, r, t) => [
          p[0] + (u[0] * Math.cos(t) + v[0] * Math.sin(t)) * r,
          p[1] + (u[1] * Math.cos(t) + v[1] * Math.sin(t)) * r,
          p[2] + (u[2] * Math.cos(t) + v[2] * Math.sin(t)) * r,
        ];
        const a1 = pushVertex(makePt(p1, r1, theta1), [-dir[0], -dir[1], -dir[2]], matId);
        const b1 = pushVertex(makePt(p1, r1, theta2), [-dir[0], -dir[1], -dir[2]], matId);
        indices.push(c1, b1, a1);

        const a2 = pushVertex(makePt(p2, r2, theta1), dir, matId);
        const b2 = pushVertex(makePt(p2, r2, theta2), dir, matId);
        indices.push(c2, a2, b2);
      }
    }
  }

  function addTorusRing(cx, cy, cz, majorR, minorR, majorSegs = 22, minorSegs = 10, matId = MAT_METAL) {
    const grid = [];
    for (let i = 0; i <= majorSegs; i++) {
      const u = (i / majorSegs) * Math.PI * 2;
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const row = [];
      for (let j = 0; j <= minorSegs; j++) {
        const v = (j / minorSegs) * Math.PI * 2;
        const cv = Math.cos(v);
        const sv = Math.sin(v);
        const r = majorR + minorR * cv;
        const px = cx + r * cu;
        const py = cy + r * su;
        const pz = cz + minorR * sv;
        const n = vecNorm([cu * cv, su * cv, sv]);
        row.push(pushVertex([px, py, pz], n, matId));
      }
      grid.push(row);
    }
    for (let i = 0; i < majorSegs; i++) {
      for (let j = 0; j < minorSegs; j++) {
        const a = grid[i][j];
        const b = grid[i + 1][j];
        const c = grid[i + 1][j + 1];
        const d = grid[i][j + 1];
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  /**
   * Extrude a convex/star-shaped 2D polygon centered around its centroid along Z.
   */
  function addExtrudedPolygon(points2D, depth, matId = MAT_SKIN, zOffset = 0, bevelScale = 0.92) {
    if (!points2D || points2D.length < 3) return;
    let cx = 0;
    let cy = 0;
    for (const [x, y] of points2D) {
      cx += x;
      cy += y;
    }
    cx /= points2D.length;
    cy /= points2D.length;

    // Ensure counter-clockwise winding in XY
    let area = 0;
    for (let i = 0; i < points2D.length; i++) {
      const [x1, y1] = points2D[i];
      const [x2, y2] = points2D[(i + 1) % points2D.length];
      area += x1 * y2 - x2 * y1;
    }
    const pts = area >= 0 ? points2D : [...points2D].reverse();

    const hz = depth * 0.5;
    const zFront = zOffset + hz;
    const zBack = zOffset - hz;

    // Front & back cap centroids
    const cFront = pushVertex([cx, cy, zFront], [0, 0, 1], matId);
    const cBack = pushVertex([cx, cy, zBack], [0, 0, -1], matId);

    const innerPts = pts.map(([x, y]) => [
      cx + (x - cx) * bevelScale,
      cy + (y - cy) * bevelScale,
    ]);

    const frontRing = innerPts.map(([x, y]) => pushVertex([x, y, zFront], [0, 0, 1], matId));
    const backRing = innerPts.map(([x, y]) => pushVertex([x, y, zBack], [0, 0, -1], matId));

    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      indices.push(cFront, frontRing[i], frontRing[next]);
      indices.push(cBack, backRing[next], backRing[i]);

      const pA = pts[i];
      const pB = pts[next];
      const iA = innerPts[i];
      const iB = innerPts[next];
      const edge = [pB[0] - pA[0], pB[1] - pA[1]];
      const outN = vecNorm([edge[1], -edge[0], 0]);

      // Outer bevel + side wall
      const midZ = hz * 0.65;
      addQuad(
        [iA[0], iA[1], zFront],
        [pA[0], pA[1], zOffset + midZ],
        [pB[0], pB[1], zOffset + midZ],
        [iB[0], iB[1], zFront],
        vecNorm([outN[0] * 0.5, outN[1] * 0.5, 0.85]),
        matId
      );
      addQuad(
        [pA[0], pA[1], zOffset + midZ],
        [pA[0], pA[1], zOffset - midZ],
        [pB[0], pB[1], zOffset - midZ],
        [pB[0], pB[1], zOffset + midZ],
        outN,
        matId
      );
      addQuad(
        [pA[0], pA[1], zOffset - midZ],
        [iA[0], iA[1], zBack],
        [iB[0], iB[1], zBack],
        [pB[0], pB[1], zOffset - midZ],
        vecNorm([outN[0] * 0.5, outN[1] * 0.5, -0.85]),
        matId
      );
    }
  }

  /**
   * Normalize mesh so it centers at (0,0,0), fits in radius ~1.05, and compute
   * normalized planar UVs (0..1 across weapon X/Y silhouette).
   */
  function build() {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const maxSpan = Math.max(spanX, spanY, maxZ - minZ) || 1;
    const scale = 2.05 / maxSpan;

    const uvs = new Float32Array((positions.length / 3) * 2);
    for (let i = 0, vIdx = 0; i < positions.length; i += 3, vIdx += 2) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];

      uvs[vIdx] = (x - minX) / spanX;
      uvs[vIdx + 1] = 1 - (y - minY) / spanY;

      positions[i] = (x - cx) * scale;
      positions[i + 1] = (y - cy) * scale;
      positions[i + 2] = (z - cz) * scale;
    }

    return {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      uvs: uvs,
      matIds: new Float32Array(matIds),
      indices: new Uint16Array(indices),
    };
  }

  return {
    addBox,
    addCylinder,
    addTorusRing,
    addExtrudedPolygon,
    build,
  };
}

function addStatTrakModule(mb, x, y, z) {
  mb.addBox(x, y, z, 0.14, 0.065, 0.032, MAT_METAL);
  mb.addBox(x, y, z + 0.015, 0.11, 0.04, 0.012, MAT_STATTRAK);
}

// ============================================================================
// CATEGORY GEOMETRY BUILDERS
// ============================================================================
function buildRifleMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const isBullpup = /\b(aug|sg 553|famas)\b/i.test(weaponName);
  const isAk = /\bak-47|galil\b/i.test(weaponName);
  const isSilenced = /\bm4a1-s\b/i.test(weaponName);

  // Main receiver
  mb.addBox(0.0, 0.05, 0, 0.72, 0.16, 0.11, MAT_SKIN);
  // Upper rail / dust cover
  mb.addBox(-0.02, 0.145, 0, 0.62, 0.045, 0.085, isAk ? MAT_SKIN : MAT_METAL);
  // Handguard
  mb.addBox(0.49, 0.05, 0, 0.44, 0.11, 0.095, MAT_SKIN);

  // Barrel & muzzle / suppressor
  if (isSilenced) {
    mb.addCylinder(0.68, 0.055, 0, 1.18, 0.055, 0, 0.042, 0.042, 18, MAT_SKIN);
    mb.addCylinder(1.18, 0.055, 0, 1.21, 0.055, 0, 0.036, 0.032, 16, MAT_METAL);
  } else {
    mb.addCylinder(0.66, 0.055, 0, 1.08, 0.055, 0, 0.022, 0.022, 14, MAT_METAL);
    mb.addCylinder(1.04, 0.055, 0, 1.12, 0.055, 0, 0.028, 0.026, 14, MAT_METAL);
  }
  // Gas block + front sight
  mb.addBox(0.73, 0.12, 0, 0.04, 0.1, 0.035, MAT_METAL);

  // Stock
  if (isBullpup) {
    mb.addExtrudedPolygon(
      [
        [-0.32, 0.12],
        [-0.86, 0.1],
        [-0.9, -0.18],
        [-0.34, -0.05],
      ],
      0.1,
      MAT_SKIN
    );
  } else {
    mb.addExtrudedPolygon(
      [
        [-0.34, 0.11],
        [-0.92, 0.07],
        [-0.95, -0.18],
        [-0.36, -0.01],
      ],
      0.09,
      MAT_SKIN
    );
  }

  // Pistol grip
  mb.addBox(isBullpup ? 0.1 : -0.22, -0.14, 0, 0.09, 0.24, 0.07, MAT_METAL, 0, 0, -0.28);
  // Trigger guard
  mb.addBox(isBullpup ? 0.21 : -0.1, -0.07, 0, 0.14, 0.04, 0.03, MAT_METAL);

  // Magazine
  const magX = isBullpup ? -0.48 : 0.12;
  if (isAk) {
    mb.addBox(magX, -0.13, 0, 0.11, 0.22, 0.068, MAT_METAL, 0, 0, 0.18);
    mb.addBox(magX + 0.055, -0.28, 0, 0.105, 0.18, 0.066, MAT_METAL, 0, 0, 0.44);
  } else {
    mb.addBox(magX, -0.18, 0, 0.1, 0.3, 0.065, MAT_METAL, 0, 0, 0.14);
  }

  // Optic for scoped rifles (AUG / SG 553)
  if (/\b(aug|sg 553)\b/i.test(weaponName)) {
    mb.addCylinder(-0.18, 0.22, 0, 0.14, 0.22, 0, 0.045, 0.048, 16, MAT_METAL);
    mb.addCylinder(0.14, 0.22, 0, 0.15, 0.22, 0, 0.042, 0.042, 16, MAT_GLASS);
  }

  if (isStatTrak) {
    addStatTrakModule(mb, 0.05, 0.06, 0.062);
  }
  return mb.build();
}

function buildSniperMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const isSemi = /\b(scar-20|g3sg1)\b/i.test(weaponName);

  // Chassis / body
  mb.addExtrudedPolygon(
    [
      [-0.88, 0.1],
      [0.44, 0.11],
      [0.46, -0.04],
      [-0.18, -0.08],
      [-0.25, -0.23],
      [-0.39, -0.23],
      [-0.45, -0.08],
      [-0.84, -0.19],
      [-0.92, -0.16],
    ],
    0.105,
    MAT_SKIN
  );

  // Long fluted barrel + muzzle brake
  mb.addCylinder(0.42, 0.065, 0, 1.32, 0.065, 0, 0.025, 0.021, 16, MAT_METAL);
  mb.addBox(1.34, 0.065, 0, 0.11, 0.072, 0.058, MAT_METAL);

  // Scope mounts + sniper scope
  mb.addBox(-0.1, 0.14, 0, 0.05, 0.08, 0.05, MAT_METAL);
  mb.addBox(0.16, 0.14, 0, 0.05, 0.08, 0.05, MAT_METAL);
  mb.addCylinder(-0.24, 0.22, 0, 0.22, 0.22, 0, 0.042, 0.042, 18, MAT_METAL);
  mb.addCylinder(-0.34, 0.22, 0, -0.22, 0.22, 0, 0.055, 0.042, 18, MAT_METAL);
  mb.addCylinder(0.22, 0.22, 0, 0.36, 0.22, 0, 0.042, 0.064, 18, MAT_METAL);
  mb.addCylinder(0.355, 0.22, 0, 0.365, 0.22, 0, 0.058, 0.058, 18, MAT_GLASS);
  mb.addCylinder(-0.345, 0.22, 0, -0.335, 0.22, 0, 0.05, 0.05, 18, MAT_GLASS);

  // Magazine & bolt handle
  mb.addBox(isSemi ? 0.12 : 0.02, -0.14, 0, 0.14, 0.22, 0.07, MAT_METAL, 0, 0, 0.08);
  mb.addCylinder(-0.08, 0.07, 0.05, -0.13, 0.02, 0.13, 0.014, 0.022, 10, MAT_METAL);

  if (isStatTrak) {
    addStatTrakModule(mb, 0.14, 0.04, 0.062);
  }
  return mb.build();
}

function buildPistolMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const isSilenced = /\busp-s\b/i.test(weaponName);
  const isRevolver = /\br8 revolver\b/i.test(weaponName);
  const isDual = /\bdual berettas\b/i.test(weaponName);

  function addSinglePistol(zOff = 0) {
    if (isRevolver) {
      mb.addBox(0.18, 0.14, zOff, 0.56, 0.12, 0.095, MAT_SKIN);
      mb.addCylinder(-0.05, 0.09, zOff, 0.14, 0.09, zOff, 0.085, 0.085, 16, MAT_METAL);
      mb.addExtrudedPolygon(
        [
          [-0.14, 0.08],
          [-0.3, 0.04],
          [-0.42, -0.38],
          [-0.24, -0.4],
          [-0.08, -0.02],
        ],
        0.09,
        MAT_SKIN,
        zOff
      );
    } else {
      // Slide
      mb.addBox(0.06, 0.14, zOff, 0.64, 0.14, 0.105, MAT_SKIN);
      // Lower frame
      mb.addBox(0.04, 0.03, zOff, 0.58, 0.09, 0.095, MAT_METAL);
      // Angled pistol grip
      mb.addExtrudedPolygon(
        [
          [-0.08, 0.04],
          [-0.26, 0.04],
          [-0.36, -0.38],
          [-0.16, -0.4],
        ],
        0.098,
        MAT_SKIN,
        zOff
      );
      // Trigger guard
      mb.addBox(0.02, -0.06, zOff, 0.16, 0.08, 0.032, MAT_METAL);
      // Sights
      mb.addBox(-0.21, 0.225, zOff, 0.04, 0.035, 0.05, MAT_METAL);
      mb.addBox(0.32, 0.225, zOff, 0.03, 0.03, 0.03, MAT_ACCENT);

      if (isSilenced) {
        mb.addCylinder(0.38, 0.13, zOff, 0.84, 0.13, zOff, 0.052, 0.052, 18, MAT_SKIN);
      }
    }
  }

  if (isDual) {
    addSinglePistol(-0.14);
    addSinglePistol(0.14);
  } else {
    addSinglePistol(0);
  }

  if (isStatTrak) {
    addStatTrakModule(mb, 0.05, 0.14, isDual ? 0.205 : 0.062);
  }
  return mb.build();
}

function buildSmgMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const isP90 = /\bp90\b/i.test(weaponName);
  const isSilenced = /\bmp5-sd\b/i.test(weaponName);

  if (isP90) {
    mb.addExtrudedPolygon(
      [
        [-0.64, 0.13],
        [0.44, 0.13],
        [0.52, -0.05],
        [0.24, -0.22],
        [0.1, -0.22],
        [0.05, -0.06],
        [-0.22, -0.22],
        [-0.62, -0.2],
      ],
      0.115,
      MAT_SKIN
    );
    mb.addBox(-0.08, 0.16, 0, 0.62, 0.05, 0.08, MAT_METAL);
    mb.addCylinder(0.46, 0.04, 0, 0.66, 0.04, 0, 0.025, 0.025, 14, MAT_METAL);
  } else {
    mb.addBox(0.0, 0.07, 0, 0.58, 0.16, 0.11, MAT_SKIN);
    mb.addBox(-0.46, 0.08, 0, 0.36, 0.06, 0.065, MAT_METAL);
    mb.addBox(-0.62, 0.02, 0, 0.06, 0.18, 0.075, MAT_METAL);
    mb.addBox(-0.14, -0.13, 0, 0.09, 0.24, 0.07, MAT_METAL, 0, 0, -0.2);
    mb.addBox(0.14, -0.18, 0, 0.075, 0.32, 0.06, MAT_METAL, 0, 0, 0.12);

    if (isSilenced) {
      mb.addCylinder(0.28, 0.07, 0, 0.68, 0.07, 0, 0.046, 0.046, 18, MAT_SKIN);
    } else {
      mb.addCylinder(0.28, 0.07, 0, 0.56, 0.07, 0, 0.024, 0.024, 14, MAT_METAL);
    }
  }

  if (isStatTrak) {
    addStatTrakModule(mb, 0.06, 0.08, 0.066);
  }
  return mb.build();
}

function buildHeavyMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const isLmg = /\b(m249|negev)\b/i.test(weaponName);

  mb.addBox(0.02, 0.06, 0, 0.7, 0.18, 0.12, MAT_SKIN);
  mb.addBox(-0.56, 0.02, 0, 0.48, 0.16, 0.095, MAT_SKIN, 0, 0, 0.06);
  mb.addBox(-0.2, -0.13, 0, 0.1, 0.23, 0.075, MAT_METAL, 0, 0, -0.25);

  if (isLmg) {
    // Box ammo drum & thick shrouded barrel
    mb.addBox(0.14, -0.14, 0.02, 0.24, 0.22, 0.2, MAT_SKIN);
    mb.addBox(0.56, 0.07, 0, 0.44, 0.13, 0.1, MAT_METAL);
    mb.addCylinder(0.75, 0.07, 0, 1.12, 0.07, 0, 0.026, 0.026, 14, MAT_METAL);
  } else {
    // Shotgun tube + barrel
    mb.addCylinder(0.36, 0.09, 0, 1.02, 0.09, 0, 0.028, 0.026, 14, MAT_METAL);
    mb.addCylinder(0.36, 0.025, 0, 0.88, 0.025, 0, 0.026, 0.026, 14, MAT_SKIN);
    mb.addBox(0.56, 0.02, 0, 0.26, 0.08, 0.085, MAT_SKIN);
  }

  if (isStatTrak) {
    addStatTrakModule(mb, 0.06, 0.08, 0.07);
  }
  return mb.build();
}

function buildKnifeMesh(weaponName, isStatTrak) {
  const mb = createMeshBuilder();
  const name = weaponName.toLowerCase();

  if (name.includes("karambit") || name.includes("talon")) {
    // Curved claw blade + ergonomic handle + signature finger ring
    mb.addTorusRing(-0.74, -0.02, 0, 0.14, 0.036, 22, 10, MAT_METAL);
    mb.addExtrudedPolygon(
      [
        [-0.62, 0.05],
        [-0.36, 0.1],
        [-0.12, 0.09],
        [-0.08, -0.05],
        [-0.36, -0.06],
        [-0.6, -0.07],
      ],
      0.085,
      MAT_METAL
    );
    // Guard
    mb.addBox(-0.08, -0.02, 0, 0.06, 0.17, 0.095, MAT_METAL);
    // Curved talon blade
    mb.addExtrudedPolygon(
      [
        [-0.05, 0.08],
        [0.24, 0.14],
        [0.54, 0.07],
        [0.78, -0.14],
        [0.88, -0.31],
        [0.64, -0.16],
        [0.36, -0.04],
        [-0.04, -0.05],
      ],
      0.034,
      MAT_SKIN,
      0,
      0.86
    );
  } else if (name.includes("butterfly")) {
    // Split balisong handles + spear-point blade
    mb.addBox(-0.5, 0.095, 0, 0.72, 0.075, 0.085, MAT_METAL, 0, 0, 0.05);
    mb.addBox(-0.5, -0.095, 0, 0.72, 0.075, 0.085, MAT_METAL, 0, 0, -0.05);
    mb.addCylinder(-0.15, 0.08, 0, -0.15, -0.08, 0, 0.03, 0.03, 12, MAT_ACCENT);
    mb.addExtrudedPolygon(
      [
        [-0.12, 0.08],
        [0.56, 0.09],
        [0.86, 0.0],
        [0.58, -0.08],
        [-0.12, -0.07],
      ],
      0.03,
      MAT_SKIN,
      0,
      0.84
    );
  } else if (name.includes("shadow daggers")) {
    // Twin push daggers side by side
    for (const zOff of [-0.17, 0.17]) {
      mb.addBox(-0.46, 0.0, zOff, 0.16, 0.24, 0.075, MAT_METAL);
      mb.addBox(-0.26, 0.0, zOff, 0.24, 0.07, 0.06, MAT_METAL);
      mb.addExtrudedPolygon(
        [
          [-0.14, 0.11],
          [0.32, 0.1],
          [0.64, 0.0],
          [0.32, -0.1],
          [-0.14, -0.11],
        ],
        0.032,
        MAT_SKIN,
        zOff,
        0.84
      );
    }
  } else if (name.includes("kukri")) {
    // Forward-angled kukri blade
    mb.addBox(-0.52, -0.04, 0, 0.56, 0.11, 0.09, MAT_METAL, 0, 0, -0.08);
    mb.addBox(-0.22, -0.02, 0, 0.05, 0.17, 0.1, MAT_METAL);
    mb.addExtrudedPolygon(
      [
        [-0.19, 0.08],
        [0.24, 0.16],
        [0.68, 0.12],
        [0.88, -0.1],
        [0.44, -0.13],
        [0.08, -0.06],
        [-0.19, -0.06],
      ],
      0.032,
      MAT_SKIN,
      0,
      0.85
    );
  } else {
    // Bayonet / M9 / Huntsman / Bowie / Classic / Stiletto / Flip / Ursus / etc.
    mb.addBox(-0.54, 0.0, 0, 0.56, 0.115, 0.09, MAT_METAL);
    mb.addBox(-0.23, 0.01, 0, 0.055, 0.22, 0.11, MAT_METAL);
    mb.addExtrudedPolygon(
      [
        [-0.2, 0.095],
        [0.52, 0.1],
        [0.88, 0.01],
        [0.58, -0.09],
        [-0.2, -0.085],
      ],
      0.034,
      MAT_SKIN,
      0,
      0.84
    );
  }

  if (isStatTrak) {
    addStatTrakModule(mb, 0.05, 0.02, 0.035);
  }
  return mb.build();
}

function buildGlovesMesh() {
  const mb = createMeshBuilder();

  function addSingleGlove(zOffset, mirrorX = 1) {
    // Wrist cuff
    mb.addBox(-0.34 * mirrorX, -0.24, zOffset, 0.36, 0.28, 0.18, MAT_METAL, 0, 0, 0.12 * mirrorX);
    // Main palm / back of hand
    mb.addExtrudedPolygon(
      [
        [-0.24 * mirrorX, -0.12],
        [0.24 * mirrorX, -0.1],
        [0.34 * mirrorX, 0.24],
        [-0.18 * mirrorX, 0.24],
      ],
      0.16,
      MAT_SKIN,
      zOffset
    );
    // Knuckle armor pad
    mb.addBox(0.08 * mirrorX, 0.18, zOffset + 0.075, 0.42, 0.09, 0.04, MAT_ACCENT);
    // 4 fingers
    const fingerXs = [-0.14, -0.01, 0.12, 0.25];
    const fingerLens = [0.28, 0.34, 0.32, 0.25];
    fingerXs.forEach((fx, idx) => {
      mb.addCylinder(
        fx * mirrorX,
        0.22,
        zOffset,
        fx * mirrorX,
        0.22 + fingerLens[idx],
        zOffset + 0.03,
        0.048,
        0.038,
        10,
        MAT_SKIN
      );
    });
    // Thumb
    mb.addCylinder(
      0.24 * mirrorX,
      -0.02,
      zOffset + 0.02,
      0.44 * mirrorX,
      0.15,
      zOffset + 0.05,
      0.055,
      0.042,
      10,
      MAT_SKIN
    );
  }

  addSingleGlove(-0.22, 1);
  addSingleGlove(0.22, 1);
  return mb.build();
}

function buildCapsuleItemMesh() {
  const mb = createMeshBuilder();

  // Outer beveled metallic rim
  const rimPts = [];
  const sides = 24;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    rimPts.push([Math.cos(a) * 0.86, Math.sin(a) * 0.86]);
  }
  mb.addExtrudedPolygon(rimPts, 0.12, MAT_METAL, 0, 0.94);

  // Inner raised emblem face carrying the sticker/patch artwork
  const facePts = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    facePts.push([Math.cos(a) * 0.76, Math.sin(a) * 0.76]);
  }
  mb.addExtrudedPolygon(facePts, 0.15, MAT_SKIN, 0, 0.95);

  return mb.build();
}

/**
 * Determine the weapon/item 3D category from an item object and build its mesh.
 */
export function buildItem3DMesh(item) {
  const name = item?.name || "";
  const weaponPrefix = name.split("|")[0].replace(/^★\s*/, "").trim();
  const isCapsule = item?.containerType === "capsule" || /\b(sticker|patch|pin)\b/i.test(name);
  const isStatTrak = Boolean(item?.isStatTrak);

  if (isCapsule) {
    return {
      category: "Sticker / Patch",
      mesh: buildCapsuleItemMesh(),
    };
  }

  if (/\b(gloves|wraps)\b/i.test(weaponPrefix)) {
    return {
      category: "Gloves",
      mesh: buildGlovesMesh(),
    };
  }

  if (
    item?.rarity === "Rare Special" ||
    /\b(knife|karambit|bayonet|daggers|stiletto|talon|ursus|navaja|nomad|paracord|kukri)\b/i.test(
      weaponPrefix
    )
  ) {
    return {
      category: "Knife",
      mesh: buildKnifeMesh(weaponPrefix, isStatTrak),
    };
  }

  if (/\b(awp|ssg 08|scar-20|g3sg1)\b/i.test(weaponPrefix)) {
    return {
      category: "Sniper Rifle",
      mesh: buildSniperMesh(weaponPrefix, isStatTrak),
    };
  }

  if (
    /\b(ak-47|m4a4|m4a1-s|famas|galil ar|aug|sg 553)\b/i.test(weaponPrefix)
  ) {
    return {
      category: "Rifle",
      mesh: buildRifleMesh(weaponPrefix, isStatTrak),
    };
  }

  if (/\b(mp9|mac-10|ump-45|p90|mp7|mp5-sd|pp-bizon)\b/i.test(weaponPrefix)) {
    return {
      category: "SMG",
      mesh: buildSmgMesh(weaponPrefix, isStatTrak),
    };
  }

  if (/\b(nova|xm1014|mag-7|sawed-off|m249|negev)\b/i.test(weaponPrefix)) {
    return {
      category: "Heavy / Shotgun",
      mesh: buildHeavyMesh(weaponPrefix, isStatTrak),
    };
  }

  return {
    category: "Pistol",
    mesh: buildPistolMesh(weaponPrefix, isStatTrak),
  };
}
