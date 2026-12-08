/* =============================================================
 *  MyTown · 我的家乡 3D  —  CharacterKit
 *  数据驱动的低模人物构件：环形放样、锥形四肢、合并顶点色网格。
 *
 *  思路参考（MIT）：
 *  · watsonbkeel/forbidden-city-3d 的 CharacterKit：每个姿态/部位
 *    合成一个不透明顶点色网格，衣摆/袖子用 loft 环生成，控制 draw call。
 *  · SpaceChakra/humanoid-rig：用锥形圆柱做四肢，由腿长反推胯高，
 *    保证鞋底接地。
 *
 *  这里没有直接拷贝外部代码，只借鉴结构和做法，按本项目的低模乡村
 *  风格重写。所有部件按“可动部位”合批，一个村民大约 10 个 draw call。
 * ============================================================= */
(function () {
  'use strict';
  const MT = window.MT;
  const THREE = window.THREE;

  /** 提亮/压暗一个 sRGB 颜色，返回十六进制 */
  function shade(hex, f) {
    const c = new THREE.Color(hex);
    if (f >= 1) c.lerp(new THREE.Color(0xffffff), Math.min(0.88, f - 1));
    else c.lerp(new THREE.Color(0x000000), Math.min(0.88, 1 - f));
    return c.getHex();
  }

  /**
   * 沿 Y 轴放样。rings 从下到上，元素：
   * { y, rx, rz?, cx?, cz? }
   */
  function loft(rings, segments, opts) {
    opts = opts || {};
    const seg = Math.max(6, segments | 0);
    const n = rings.length;
    const pos = [];
    const idx = [];
    for (let i = 0; i < n; i++) {
      const R = rings[i];
      const rx = R.rx, rz = R.rz === undefined ? rx : R.rz;
      const cx = R.cx || 0, cz = R.cz || 0;
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        pos.push(cx + Math.cos(a) * rx, R.y, cz + Math.sin(a) * rz);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a0 = i * seg, b0 = (i + 1) * seg;
      for (let j = 0; j < seg; j++) {
        const j2 = (j + 1) % seg;
        const a = a0 + j, b = a0 + j2, c = b0 + j2, d = b0 + j;
        // 外法线：A(下)-C(上)-B(下) / A-D-C
        idx.push(a, c, b, a, d, c);
      }
    }
    if (opts.capTop !== false) {
      const R = rings[n - 1];
      const c = pos.length / 3;
      pos.push(R.cx || 0, R.y, R.cz || 0);
      const base = (n - 1) * seg;
      for (let j = 0; j < seg; j++) {
        idx.push(c, base + (j + 1) % seg, base + j);
      }
    }
    if (opts.capBottom !== false) {
      const R = rings[0];
      const c = pos.length / 3;
      pos.push(R.cx || 0, R.y, R.cz || 0);
      for (let j = 0; j < seg; j++) {
        idx.push(c, j, (j + 1) % seg);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /**
   * 沿 Z 轴放样（鞋、脚掌、横向木构件）。rings 从小到大 z：
   * { z, rx, ry?, cx?, cy? }
   */
  function loftZ(rings, segments, opts) {
    opts = opts || {};
    const seg = Math.max(6, segments | 0);
    const n = rings.length;
    const pos = [];
    const idx = [];
    for (let i = 0; i < n; i++) {
      const R = rings[i];
      const rx = R.rx, ry = R.ry === undefined ? rx : R.ry;
      const cx = R.cx || 0, cy = R.cy || 0;
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        pos.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry, R.z);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      const a0 = i * seg, b0 = (i + 1) * seg;
      for (let j = 0; j < seg; j++) {
        const j2 = (j + 1) % seg;
        const a = a0 + j, b = a0 + j2, c = b0 + j2, d = b0 + j;
        idx.push(a, b, c, a, c, d);
      }
    }
    if (opts.capTop !== false) {
      const R = rings[n - 1];
      const c = pos.length / 3;
      pos.push(R.cx || 0, R.cy || 0, R.z);
      const base = (n - 1) * seg;
      for (let j = 0; j < seg; j++) {
        idx.push(c, base + j, base + (j + 1) % seg);
      }
    }
    if (opts.capBottom !== false) {
      const R = rings[0];
      const c = pos.length / 3;
      pos.push(R.cx || 0, R.cy || 0, R.z);
      for (let j = 0; j < seg; j++) {
        idx.push(c, (j + 1) % seg, j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  const _v = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();

  class Builder {
    constructor() { this.parts = []; }

    add(geo, color, opts) {
      opts = opts || {};
      const p = opts.pos || [0, 0, 0];
      const r = opts.rot || [0, 0, 0];
      const s = opts.scale || [1, 1, 1];
      _e.set(r[0], r[1], r[2], 'XYZ');
      _q.setFromEuler(_e);
      const m = new THREE.Matrix4();
      m.compose(_v.set(p[0], p[1], p[2]), _q, new THREE.Vector3(s[0], s[1], s[2]));
      this.parts.push({ geo, color, matrix: m });
      return this;
    }

    sphere(color, radius, pos, scale, seg, rings) {
      return this.add(
        new THREE.SphereGeometry(radius, seg || 12, rings || 9),
        color, { pos, scale }
      );
    }

    halfSphere(color, radius, pos, scale, phiLength, seg, rings) {
      return this.add(
        new THREE.SphereGeometry(radius, seg || 16, rings || 10, 0, Math.PI * 2, 0, phiLength === undefined ? Math.PI * 0.42 : phiLength),
        color, { pos, scale }
      );
    }

    box(color, w, h, d, pos, rot, scale) {
      return this.add(new THREE.BoxGeometry(w, h, d), color, { pos, rot, scale });
    }

    cyl(color, rTop, rBot, height, pos, rot, seg, open, thetaStart, thetaLength) {
      const g = new THREE.CylinderGeometry(
        rTop, rBot, height, seg || 10, 1, !!open,
        thetaStart === undefined ? 0 : thetaStart,
        thetaLength === undefined ? Math.PI * 2 : thetaLength
      );
      return this.add(g, color, { pos, rot });
    }

    torus(color, radius, tube, pos, rot, arc, radial, tubular) {
      return this.add(new THREE.TorusGeometry(radius, tube, radial || 5, tubular || 14, arc === undefined ? Math.PI * 2 : arc), color, { pos, rot });
    }

    loft(color, rings, segments, opts) {
      return this.add(loft(rings, segments, opts), color);
    }

    loftZ(color, rings, segments, opts) {
      return this.add(loftZ(rings, segments, opts), color);
    }

    build(material, opts) {
      opts = opts || {};
      let total = 0;
      const prepared = [];
      for (let i = 0; i < this.parts.length; i++) {
        const p = this.parts[i];
        let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
        g.applyMatrix4(p.matrix);
        if (!g.attributes.normal) g.computeVertexNormals();
        const count = g.attributes.position.count;
        prepared.push({ g, color: p.color, count });
        total += count;
      }
      const P = new Float32Array(total * 3);
      const N = new Float32Array(total * 3);
      const C = new Float32Array(total * 3);
      const col = new THREE.Color();
      let o = 0;
      for (let k = 0; k < prepared.length; k++) {
        const it = prepared[k];
        const pa = it.g.attributes.position.array;
        const na = it.g.attributes.normal.array;
        P.set(pa, o * 3);
        N.set(na, o * 3);
        col.set(it.color);
        for (let i = 0; i < it.count; i++) {
          const q = (o + i) * 3;
          C[q] = col.r; C[q + 1] = col.g; C[q + 2] = col.b;
        }
        o += it.count;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material || MATERIAL);
      mesh.castShadow = opts.castShadow !== false;
      mesh.receiveShadow = opts.receiveShadow !== false;
      mesh.name = opts.name || 'char-part';
      mesh.userData.noBatch = true;
      mesh.userData.npc = true;
      return mesh;
    }
  }

  const MATERIAL = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.0,
  });

  MT.CharKit = {
    Builder,
    MATERIAL,
    shade,
    loft,
    loftZ,
  };
})();
