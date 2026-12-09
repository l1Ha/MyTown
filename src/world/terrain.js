/* =============================================================
 *  MyTown · 我的家乡 3D  —  地形 / 淮河 / 大堤 / 道路 / 水塘
 *  terrain.js
 *  世界坐标：+X 东，-Z 北，+Z 南，Y 向上，单位米
 * ============================================================= */
(function () {
  'use strict';
  const MT = window.MT;
  const THREE = window.THREE;
  const { clamp, lerp, smoothstep, TAU } = MT.util;

  const WORLD = 1000;                // 世界边长（外围留出朦胧的远景，避免看到"世界的边"）
  const HALF = WORLD / 2;
  const SEG = 256;                   // 网格分段
  const CELL = WORLD / SEG;

  // 关键地貌参数
  const RIVER_Z = -252;              // 淮河中心线
  const RIVER_HALF = 64;             // 淮河半宽
  const RIVER_BED = -6.2;            // 河底
  const WATER_Y = 0.0;               // 淮河水面
  const LEVEE_Z = -186;              // 淮河大堤中心线
  const LEVEE_H = 12.6;              // 大堤相对高度
  const VILLAGE = { x: 18, z: 4, h: 5.9 };
  const WA_CLUSTER = { x: -120, z: 46, h: 4.6 };   // 任洼队
  const PONDS = [
    { x: WA_CLUSTER.x, z: WA_CLUSTER.z, r: 24, y: 2.75, name: '任洼水塘' },
    { x: 104, z: 64, r: 17, y: 3.85, name: '藕塘' },
    { x: -186, z: -96, r: 14, y: 3.2, name: '苇塘' },
    { x: 48, z: -86, r: 11, y: 3.1, name: '北塘' },
    // 任洼庄台西北的方塘（鱼塘）：卫星图上是一口长方形塘，四周有塘埂
    { x: -162, z: 4, r: 26, hw: 26, hd: 15, y: 3.0, name: '鱼塘', shape: 'rect' },
  ];

  // 用材林 / 苗圃：卫星图上有几块四四方方的深绿林子（树按行距栽，俯瞰能看到垄）
  const PLANTATIONS = [
    { x: 108, z: 196, w: 108, d: 72 },   // 村东南的杨树丰产林（整块深绿林子，参考图上最显眼的特征之一）
    { x: -240, z: 118, w: 64, d: 42 },
    { x: 258, z: -78, w: 58, d: 40 },
    // 卫星图西侧大田里的三条窄林带：两行树成一条，俯瞰是清晰的深绿线
    { x: -168, z: 102, w: 66, d: 11, spacing: 3.2, tint: 0.58 },
    { x: -168, z: 86, w: 66, d: 11, spacing: 3.2, tint: 0.58 },
    { x: -168, z: 70, w: 66, d: 11, spacing: 3.2, tint: 0.58 },
    // 村南运河南侧的密林，接上东南丰产林
    { x: 70, z: 166, w: 58, d: 40 },
  ];

  /** 到水面的"形状距离"：圆形塘=圆心距；方塘=到矩形的距离（内部为 0） */
  function pondDist(x, z, p) {
    if (p.shape === 'rect') {
      const dx = Math.abs(x - p.x) - p.hw, dz = Math.abs(z - p.z) - p.hd;
      if (dx <= 0 && dz <= 0) return 0;
      return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
    }
    return Math.hypot(x - p.x, z - p.z);
  }
  /** 形状的等效半径（用于距离分带） */
  function pondR(p) { return p.shape === 'rect' ? Math.max(p.hw, p.hd) : p.r; }

  /** 圆塘的不规则岸线：低幅多频扰动，卫星图上才不是三个完美圆圈 */
  function pondEdge(p, a) {
    if (p.shape === 'rect') return p.r;
    const ph = p.x * 0.013 + p.z * 0.017;
    return p.r * (1
      + 0.065 * Math.sin(a * 3 + ph)
      + 0.032 * Math.sin(a * 7 - ph * 1.7)
      + 0.018 * Math.sin(a * 11 + 1.9));
  }

  let baseNoise = null, detailNoise = null, hillNoise = null;

  /* =========================================================
   *  地形高度（基础，不含道路）
   * ========================================================= */
  function heightBase(x, z) {
    let h = VILLAGE.h;

    // 大尺度缓坡：向南略高，向西抬升
    h += -z * 0.004;
    h += -x * 0.0026;

    // 缓丘起伏
    h += baseNoise.fbm(x * 0.0035, z * 0.0035, 4) * 3.4;
    h += detailNoise.fbm(x * 0.019, z * 0.019, 3) * 0.72;

    // 西部丘陵（低山岗地）
    const hillMask = smoothstep(-175, -330, x) * (1 - smoothstep(-120, 70, -Math.abs(z) + 300) * 0.0);
    if (hillMask > 0.001) {
      const r = hillNoise.ridged(x * 0.0032 + 11, z * 0.0032 - 7, 5);
      const r2 = hillNoise.fbm(x * 0.008, z * 0.008, 3);
      h += hillMask * (10 + r * 34 + r2 * 9);
    }
    // 西南方向小土岗
    const g2 = Math.exp(-(((x + 250) / 110) ** 2 + ((z - 200) / 90) ** 2));
    h += g2 * 16;

    // 村庄整平
    const dv = Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
    h = lerp(h, VILLAGE.h + detailNoise.fbm(x * 0.03, z * 0.03, 2) * 0.25, 1 - smoothstep(52, 132, dv));

    // 任洼队整平
    const dw = Math.hypot(x - WA_CLUSTER.x, z - WA_CLUSTER.z);
    h = lerp(h, WA_CLUSTER.h + detailNoise.fbm(x * 0.035, z * 0.035, 2) * 0.3, 1 - smoothstep(38, 96, dw));

    // 水塘洼地
    for (const p of PONDS) {
      const d = pondDist(x, z, p);
      if (p.shape === 'rect') {
        // 方塘是人工挖的鱼塘：塘底平、边坡陡（3 米内从塘底升到水面以上），
        // 塘形才干脆；照圆塘那套缓坡会挖出一个"千岛湖"式的浅盘
        if (d < 6) {
          const prof = 1 - smoothstep(0, 3.2, d);
          h = lerp(h, p.y - 2.2, prof * 0.98);
        }
      } else {
        const a = Math.atan2(z - p.z, x - p.x);
        const R = pondEdge(p, a);
        if (d < R * 1.9) {
          const t = clamp(d / (R * 1.65), 0, 1);
          const prof = 1 - smoothstep(0.25, 1, t);
          const bed = p.y - 2.6;
          h = lerp(h, bed, prof * 0.96);
        }
      }
    }

    // 淮河河谷：由大堤外侧向下切入河床
    const dz = Math.abs(z - RIVER_Z);
    const bank = 1 - smoothstep(RIVER_HALF * 0.72, RIVER_HALF * 1.12, dz);
    if (bank > 0.001) {
      const bed = RIVER_BED - detailNoise.fbm(x * 0.02, z * 0.02, 3) * 0.9;
      h = lerp(h, bed, Math.pow(bank, 0.75));
    }
    // 南岸滩涂略低
    if (z > RIVER_Z && z < RIVER_Z + RIVER_HALF * 2.2) {
      h -= 0.6 * (1 - smoothstep(RIVER_HALF * 0.8, RIVER_HALF * 2.2, z - RIVER_Z));
    }

    // 淮河大堤（含南北两条）
    h += leveeProfile(x, z, LEVEE_Z, LEVEE_H, 30);
    h += leveeProfile(x, z, -334, LEVEE_H * 0.8, 26);   // 对岸远堤

    return h;
  }

  function leveeProfile(x, z, cz, height, halfWidth) {
    const d = Math.abs(z - cz);
    const t = clamp(d / halfWidth, 0, 1);
    // 平顶 + 缓坡
    const prof = t < 0.3 ? 1 : 1 - smoothstep(0.3, 1, t);
    // 沿堤顶略有起伏
    const wob = 1 + baseNoise.noise2(x * 0.006, cz * 0.01) * 0.06;
    return prof * height * wob;
  }

  /* =========================================================
   *  道路网络
   * ========================================================= */
  const ROAD_DEFS = [
    {
      name: '乡道', type: 'cement', w: 6.2, shoulder: 2.6,
      pts: [[-480, -40], [-380, -36], [-250, -35], [-140, -33], [-40, -30], [40, -27], [150, -22], [250, -16], [380, -10], [480, -6]],
    },
    {
      // 村道：巷子只有三四米宽，路肩再一宽就成了"机场跑道"（俯瞰最像别墅区的地方）
      name: '村道', type: 'dirt', w: 3.0, shoulder: 1.3,
      pts: [[14, -170], [15, -120], [16, -74], [17, -46], [18, -30], [19, -8], [20, 14], [18, 44], [16, 84], [12, 140], [8, 210], [6, 320], [4, 420]],
    },
    // 田间路网：卫星图上田被浅色土路切成大方格，路边再镶树行子
    {
      name: '田间路', type: 'dirt', w: 2.2, shoulder: 1.3,
      pts: [[-470, 60], [-220, 58], [40, 56], [280, 54], [470, 52]],
    },
    {
      name: '田间路', type: 'dirt', w: 2.4, shoulder: 1.4,
      pts: [[-470, 244], [-220, 242], [40, 240], [280, 238], [470, 236]],
    },
    {
      name: '田间路', type: 'dirt', w: 2.2, shoulder: 1.3,
      pts: [[-160, -170], [-158, -40], [-156, 80], [-154, 220], [-152, 340]],
    },
    {
      name: '田间路', type: 'dirt', w: 2.4, shoulder: 1.4,
      pts: [[150, -170], [150, -20], [148, 130], [146, 280], [144, 400]],
    },
    // 房排之间的巷子：土路，不是草坪（卫星图上村子内部不该是一片绿）
    {
      name: '巷', type: 'dirt', w: 2.0, shoulder: 0.8,
      pts: [[-42.5, 0], [-42.5, 132]],
    },
    {
      name: '巷', type: 'dirt', w: 1.5, shoulder: 0.7,
      pts: [[-18.9, 0], [-18.9, 132]],
    },
    {
      name: '巷', type: 'dirt', w: 1.5, shoulder: 0.7,
      pts: [[-3.4, -36], [-3.4, 132]],
    },
    {
      name: '巷', type: 'dirt', w: 2.0, shoulder: 0.8,
      pts: [[78, -36], [78, 132]],
    },
    {
      name: '淮河大堤路', type: 'cement', w: 5.6, shoulder: 6,
      pts: [[-490, -186], [-380, -186], [-200, -185], [0, -186], [200, -186], [380, -186], [490, -186]],
    },
    {
      name: '渡口路', type: 'dirt', w: 3.6, shoulder: 2.2,
      pts: [[92, -28], [93, -70], [95, -130], [96, -170], [97, -185], [99, -205], [101, -226]],
    },
    {
      name: '任洼路', type: 'dirt', w: 3.2, shoulder: 2.2,
      pts: [[-40, -31], [-70, -16], [-95, 10], [-104, 24], [-92, 40], [-96, 64], [-120, 80], [-172, 92]],
    },
    {
      name: '南田路', type: 'dirt', w: 3.0, shoulder: 2.4,
      pts: [[-470, 172], [-330, 168], [-160, 164], [0, 160], [160, 158], [330, 156], [470, 152]],
    },
    {
      name: '西田路', type: 'dirt', w: 2.8, shoulder: 2.2,
      pts: [[-132, 56], [-132, 110], [-134, 170], [-136, 240], [-136, 300], [-138, 400]],
    },
    {
      name: '小学路', type: 'dirt', w: 2.4, shoulder: 1.6,
      pts: [[38, -28], [60, -22], [80, -16]],
    },
  ];

  class RoadNetwork {
    constructor(defs) {
      this.defs = defs;
      this.samples = [];        // {x,z,h,type,w,shoulder,nx,nz}
      this.grid = new Map();
      this.cellSize = 12;
      this._build();
      this._fixHeights();
    }
    _key(cx, cz) { return cx * 100000 + cz; }
    _build() {
      const step = 1.2;
      for (const def of this.defs) {
        const pts = def.pts;
        for (let i = 0; i < pts.length - 1; i++) {
          const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
          const len = Math.hypot(x1 - x0, z1 - z0);
          const n = Math.max(1, Math.round(len / step));
          for (let k = 0; k <= n; k++) {
            const t = k / n;
            this.samples.push({
              x: lerp(x0, x1, t), z: lerp(z0, z1, t), h: 0,
              type: def.type, w: def.w, shoulder: def.shoulder, name: def.name,
              ix: i, t,
            });
          }
        }
      }
      // 空间网格
      for (let i = 0; i < this.samples.length; i++) {
        const s = this.samples[i];
        const cx = Math.floor(s.x / this.cellSize), cz = Math.floor(s.z / this.cellSize);
        const r = Math.ceil((s.shoulder + 6) / this.cellSize);
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
          const key = this._key(cx + a, cz + b);
          let arr = this.grid.get(key);
          if (!arr) this.grid.set(key, (arr = []));
          arr.push(i);
        }
      }
    }
    _fixHeights() {
      // 道路中心线高度 = 基础地形高度，并做纵向平滑，避免颠簸
      const byRoad = new Map();
      for (const s of this.samples) {
        const k = s.name + '#' + s.ix;
        let arr = byRoad.get(k); if (!arr) byRoad.set(k, (arr = []));
        arr.push(s);
        s.hBase = heightBase(s.x, s.z);
      }
      for (const arr of byRoad.values()) {
        // 三次平滑
        let vals = arr.map((s) => s.hBase);
        for (let pass = 0; pass < 4; pass++) {
          const nv = vals.slice();
          for (let i = 1; i < vals.length - 1; i++) nv[i] = (vals[i - 1] + vals[i] * 2 + vals[i + 1]) * 0.25;
          vals = nv;
        }
        for (let i = 0; i < arr.length; i++) arr[i].h = vals[i];
      }
    }
    /** 查询最近道路：返回 {dist, h, type, w} 或 null */
    query(x, z) {
      const cx = Math.floor(x / this.cellSize), cz = Math.floor(z / this.cellSize);
      let best = null, bestD = Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        const arr = this.grid.get(this._key(cx + a, cz + b));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = this.samples[arr[i]];
          const d = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
          if (d < bestD) { bestD = d; best = s; }
        }
      }
      if (!best) return null;
      const dist = Math.sqrt(bestD);
      const maxR = best.w * 0.5 + best.shoulder;
      if (dist > maxR) return null;
      return { dist, h: best.h, type: best.type, w: best.w, shoulder: best.shoulder, name: best.name };
    }
  }

  /* =========================================================
   *  地形（网格 + 采样）
   * ========================================================= */
  class Terrain {
    constructor(opts = {}) {
      this.world = WORLD; this.half = HALF; this.seg = SEG; this.cell = CELL;
      this.rng = opts.rng || new MT.RNG(20240715);
      baseNoise = new MT.Noise(1013);
      detailNoise = new MT.Noise(7717);
      hillNoise = new MT.Noise(4242);

      this.roads = new RoadNetwork(ROAD_DEFS);
      this.group = new THREE.Group();
      this.group.name = '地形';

      this._buildHeightGrid();
      this.mesh = this._buildMesh(opts.quality);
      this.group.add(this.mesh);
      this.water = this._buildWater();
      this.water.forEach((w) => this.group.add(w.mesh));
      this.roadMeshes = this._buildRoads(opts.quality);
      this.roadMeshes.forEach((m) => this.group.add(m));

      this._waterMats = [];
      this.water.forEach((w) => this._waterMats.push(w.mat));
    }

    /* ---------- 高度：网格 + 双线性采样 ---------- */
    _buildHeightGrid() {
      const N = SEG + 1;
      this.hgrid = new Float32Array(N * N);
      for (let j = 0; j < N; j++) {
        const z = -HALF + j * CELL;
        for (let i = 0; i < N; i++) {
          const x = -HALF + i * CELL;
          this.hgrid[j * N + i] = this.heightRaw(x, z);
        }
      }
    }
    /** 原始高度（含道路整平），用于生成网格 */
    heightRaw(x, z) {
      let h = heightBase(x, z);
      const r = this.roads.query(x, z);
      if (r) {
        const t = 1 - smoothstep(r.w * 0.5, r.w * 0.5 + r.shoulder, r.dist);
        h = lerp(h, r.h, t * 0.94);
      }
      return h;
    }
    /** 双线性采样（与网格一致），玩家行走用 */
    heightAt(x, z) {
      const fx = clamp((x + HALF) / CELL, 0, SEG - 1e-4);
      const fz = clamp((z + HALF) / CELL, 0, SEG - 1e-4);
      const i = fx | 0, j = fz | 0;
      const tx = fx - i, tz = fz - j;
      const N = SEG + 1, g = this.hgrid;
      const h00 = g[j * N + i], h10 = g[j * N + i + 1];
      const h01 = g[(j + 1) * N + i], h11 = g[(j + 1) * N + i + 1];
      return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
    }
    normalAt(x, z, out) {
      const e = 1.2;
      const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
      const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
      out = out || new THREE.Vector3();
      out.set(hl - hr, 2 * e, hd - hu).normalize();
      return out;
    }
    slopeAt(x, z) {
      const n = this.normalAt(x, z, this._tmpN || (this._tmpN = new THREE.Vector3()));
      return Math.acos(clamp(n.y, 0, 1));
    }

    /* ---------- 地表类型（脚步音/作物） ---------- */
    surfaceAt(x, z) {
      const r = this.roads.query(x, z);
      if (r && r.dist < r.w * 0.55) return r.type === 'cement' ? 'cement' : 'mud';
      if (this.waterDepth(x, z) > 0.05) return 'water';
      const h = this.heightAt(x, z);
      if (z < RIVER_Z + RIVER_HALF * 2.4 && z > RIVER_Z - RIVER_HALF * 2.4 && h < 3.2) return 'sand';
      if (Math.abs(z - LEVEE_Z) < 34) return 'grass';
      return 'grass';
    }

    /* ---------- 水面判定 ---------- */
    waterAt(x, z) {
      // 淮河
      if (Math.abs(z - RIVER_Z) < RIVER_HALF * 2.4) {
        return { y: WATER_Y, kind: 'river' };
      }
      for (const p of PONDS) {
        const a = Math.atan2(z - p.z, x - p.x);
        const inside = p.shape === 'rect'
          ? (Math.abs(x - p.x) < p.hw * 1.06 && Math.abs(z - p.z) < p.hd * 1.06)
          : Math.hypot(x - p.x, z - p.z) < pondEdge(p, a) * 1.04;
        if (inside) return { y: p.y, kind: 'pond', ref: p };
      }
      return null;
    }
    waterDepth(x, z) {
      const w = this.waterAt(x, z);
      if (!w) return 0;
      return Math.max(0, w.y - this.heightAt(x, z));
    }
    /** 是否在水里（脚部） */
    isWet(x, z, y) {
      const w = this.waterAt(x, z);
      return !!w && y < w.y - 0.15;
    }

    /* ---------- 顶点色（作为贴图混合遮罩） ---------- */
    _vertexColors(x, z, h, slope) {
      // r = 泥土/田, g = 道路, b = 沙/滩涂
      let mSoil = 0, mRoad = 0, mSand = 0;

      // 农田区：土色只作为田垄间的底子，别整片泛黄
      if (z > 34) {
        const patch = smoothstep(0.0, 0.55, baseNoise.fbm(x * 0.012 + 40, z * 0.012 - 20, 3) * 0.5 + 0.5);
        mSoil = 0.10 + 0.30 * patch;
      }
      // 庄台内部：矩形范围 + 噪声打碎。以前按 110m 半径糊一圈 0.9 的土，
      // 卫星图上是村子坐在一块大秃斑上——真实的村子是树、屋顶、院墙把地面盖住的。
      const vEdge = Math.max(Math.abs(x - VILLAGE.x) / 80, Math.abs(z - 46) / 88);
      const vMask = 1 - smoothstep(0.70, 1.02, vEdge);
      if (vMask > 0) {
        // 庄台里面基本是压实的土：院墙、晒场、土巷，绿色只剩边角
        const patch = 0.5 + 0.5 * baseNoise.fbm(x * 0.09 + 3, z * 0.09 - 5, 2);
        mSoil = Math.max(mSoil, vMask * (0.68 + 0.30 * patch));
      }
      // 任洼队：小一圈的土色，同样打碎
      const wEdge = Math.max(Math.abs(x - WA_CLUSTER.x) / 38, Math.abs(z - WA_CLUSTER.z) / 34);
      const wMask = 1 - smoothstep(0.65, 1.0, wEdge);
      if (wMask > 0) {
        const patch = 0.5 + 0.5 * baseNoise.fbm(x * 0.11 + 7, z * 0.11 - 3, 2);
        mSoil = Math.max(mSoil, wMask * (0.48 + 0.36 * patch));
      }

      // 河滩 / 河底（只在靠近水边的滩涂上）
      const riverBand = 1 - smoothstep(RIVER_HALF * 1.02, RIVER_HALF * 1.55, Math.abs(z - RIVER_Z));
      mSand = Math.max(mSand, riverBand);
      if (h < WATER_Y + 1.2) mSand = Math.max(mSand, smoothstep(WATER_Y + 1.2, WATER_Y - 3, h));
      // 水塘岸边
      for (const p of PONDS) {
        const R = pondR(p);
        const d = pondDist(x, z, p);
        if (d < R * 2.4) mSand = Math.max(mSand, 0.8 * (1 - smoothstep(R, R * 1.9, d)));
      }
      // 陡坡露土
      mSoil = Math.max(mSoil, smoothstep(0.32, 0.75, slope) * 0.75);

      // 路（把地面染成路色，隐藏接缝）
      const r = this.roads.query(x, z);
      if (r) mRoad = (1 - smoothstep(r.w * 0.5 + 1.5, r.w * 0.5 + r.shoulder, r.dist)) * 0.9;

      return [clamp(mSoil, 0, 1), clamp(mRoad, 0, 1), clamp(mSand, 0, 1)];
    }

    /* ---------- 地形网格 ---------- */
    _buildMesh(quality) {
      const N = SEG + 1;
      const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const idx = j * N + i;
          const x = -HALF + i * CELL, z = -HALF + j * CELL;
          const h = this.hgrid[idx];
          pos.setY(idx, h);
          // 坡度近似（用邻格）
          const g = this.hgrid;
          const hl = g[j * N + Math.max(0, i - 1)], hr = g[j * N + Math.min(N - 1, i + 1)];
          const hd = g[Math.max(0, j - 1) * N + i], hu = g[Math.min(N - 1, j + 1) * N + i];
          const slope = Math.atan(Math.hypot((hr - hl) / (2 * CELL), (hu - hd) / (2 * CELL)));
          const c = this._vertexColors(x, z, h, slope);
          colors[idx * 3] = c[0]; colors[idx * 3 + 1] = c[1]; colors[idx * 3 + 2] = c[2];
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      const grassT = MT.texture.cloneTex('grass', 120, 120);
      const soilT = MT.texture.cloneTex('soil', 85, 85);
      // 路肩用土色：水泥路面两边在村里也是土路肩，用水泥贴图会变成一条白边
      const roadT = MT.texture.cloneTex('dirtRoad', 55, 55);
      const sandT = MT.texture.cloneTex('dirtRoad', 70, 70);
      const mat = new THREE.MeshStandardMaterial({
        map: grassT, vertexColors: true, roughness: 1.0, metalness: 0.0,
        color: 0xb9c8a4,
      });
      mat.userData.splat = { soilT, roadT, sandT };
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSoilT = { value: soilT };
        shader.uniforms.uRoadT = { value: roadT };
        shader.uniforms.uSandT = { value: sandT };
        shader.uniforms.uScale = { value: 1.0 };
        // 枯草程度：0=春/夏，秋冬把草皮往灰黄方向拉（只作用于草皮权重）
        shader.uniforms.uDry = { value: mat.userData.dryValue || 0 };
        mat.userData.uDry = shader.uniforms.uDry;
        shader.vertexShader = 'varying vec3 vSplat;\nvarying vec3 vWPos;\n' + shader.vertexShader
          .replace('#include <color_vertex>', '#include <color_vertex>\n  vSplat = vColor;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader =
          'varying vec3 vSplat;\nvarying vec3 vWPos;\nuniform sampler2D uSoilT;\nuniform sampler2D uRoadT;\nuniform sampler2D uSandT;\nuniform float uScale;\nuniform float uDry;\n' +
          'float _h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453123); }\n' +
          'float _vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);\n' +
          '  float a=_h21(i), b=_h21(i+vec2(1.0,0.0)), c=_h21(i+vec2(0.0,1.0)), d=_h21(i+vec2(1.0,1.0));\n' +
          '  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }\n' +
          shader.fragmentShader
            .replace('#include <color_fragment>', '// splat masks (see map_fragment)')
            .replace('#include <map_fragment>', `
              #ifdef USE_MAP
                vec4 gT = texture2D( map, vMapUv );
                vec4 sT = texture2D( uSoilT, vMapUv );
                sT.rgb *= vec3(1.14, 1.02, 0.82);   // 土色偏暖：村庄的土路是压实的黄土，不是灰泥
                vec4 rT = texture2D( uRoadT, vMapUv );
                vec4 dT = texture2D( uSandT, vMapUv );
                float mSoil = vSplat.r, mRoad = vSplat.g, mSand = vSplat.b;
                float mGrass = clamp(1.0 - mSoil - mRoad - mSand, 0.0, 1.0);
                vec4 texelColor = gT * mGrass + sT * mSoil + rT * mRoad + dT * mSand;
                // 权重会重叠（村里的土路 + 路肩 + 土场），不归一化会叠加成一片死白
                float wsum = mGrass + mSoil + mRoad + mSand;
                texelColor /= max(wsum, 0.001);
                // 大尺度地表变化（按世界坐标），打散贴图的重复感
                float mac = _vn(vWPos.xz * 0.02) * 0.6 + _vn(vWPos.xz * 0.09) * 0.4;
                vec3 macTint = mix(vec3(0.92, 1.03, 0.86), vec3(1.07, 1.0, 0.93), mac);
                texelColor.rgb *= mix(0.86, 1.16, mac) * macTint;
                // 田块拼布：卫星图上最显眼的是"一格一色"的田地（麦茬偏黄、水稻偏青、翻耕地偏褐），
                // 用两块不同尺度的方块噪声做出大田的色块，只在草皮权重上叠加
                float blkA = _vn(floor(vWPos.xz / 64.0) * 0.731 + 3.7);
                float blkB = _vn(floor(vWPos.xz / 150.0) * 0.413 + 19.1);
                vec3 fieldA = vec3(0.72, 0.90, 0.62);   // 麦茬 / 玉米地：偏黄绿
                vec3 fieldB = vec3(0.58, 0.82, 0.58);   // 水稻田：深绿
                vec3 fieldC = vec3(0.85, 0.76, 0.55);   // 翻耕地 / 油菜茬：偏褐
                vec3 fieldTint = mix(fieldA, fieldB, blkA);
                fieldTint = mix(fieldTint, fieldC, smoothstep(0.55, 0.92, blkB) * 0.7);
                texelColor.rgb *= mix(vec3(1.0), fieldTint, mGrass * 0.82);
                // 入冬草皮枯黄：按草皮权重去饱和 + 偏暖灰，土路/田地颜色不动
                float _lum = dot(texelColor.rgb, vec3(0.299, 0.587, 0.114));
                texelColor.rgb = mix(texelColor.rgb, vec3(_lum) * vec3(1.10, 1.02, 0.84), uDry * mGrass);
                diffuseColor *= texelColor;
              #endif
            `);
      };
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.name = '地面';
      mesh.userData.terrain = true;
      return mesh;
    }

    /* ---------- 水面 ---------- */
    _buildWater() {
      const out = [];
      // 淮河
      const riverGeo = new THREE.PlaneGeometry(WORLD + 400, RIVER_HALF * 4.4, 1, 1);
      riverGeo.rotateX(-Math.PI / 2);
      const riverMat = MT.mat.water(0x2f6068, 0.86);
      const river = new THREE.Mesh(riverGeo, riverMat);
      river.position.set(0, WATER_Y, RIVER_Z);
      river.name = '淮河';
      river.receiveShadow = false;
      out.push({ mesh: river, mat: riverMat, kind: 'river', y: WATER_Y });

      // 水塘（圆形 / 方形）
      for (const p of PONDS) {
        // 卫星图上塘水几乎是墨绿：方形鱼塘也压掉天光反射，不能留亮青色
        let wcol = p.shape === 'rect' ? 0x1c3832 : 0x1f3e36;
        if (p.name === '藕塘') wcol = 0x2b4a26;   // 绿萍塘比别塘稍绿一点
        const m = MT.mat.water(wcol, 0.94);
        m.color.setHex(wcol);
        m.envMapIntensity = p.name === '藕塘' ? 0.28 : 0.16;
        m.roughness = 0.85;
        m.opacity = 0.96;
        if (m.normalScale) m.normalScale.set(0.10, 0.10);
        m.emissive.copy(m.color).multiplyScalar(0.03);
        if (p.shape === 'rect') {
          // 方塘：矩形水面（比塘底大一点，盖住边坡）+ 四周一圈塘埂
          const g = new THREE.PlaneGeometry(p.hw * 2 + 4.4, p.hd * 2 + 4.4, 10, 8);
          g.rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(g, m);
          mesh.position.set(p.x, p.y, p.z);
          mesh.name = p.name;
          out.push({ mesh, mat: m, kind: 'pond', y: p.y, ref: p });
          // 塘埂：四条土埂压在岸边（比水面高，埂上长草）
          const bundMat = MT.mat.dirt(3, 1);
          const bundH = 0.5, bundW = 1.7;
          const off = 3.4;                       // 埂中心离塘底边界的距离
          const mkBund = (cx, cz, w, d) => {
            const b = new THREE.Mesh(new THREE.BoxGeometry(w, bundH, d), bundMat);
            b.position.set(cx, p.y + 0.1, cz);
            b.receiveShadow = true; b.castShadow = false;
            out.push({ mesh: b, mat: bundMat, kind: 'bund', y: p.y + 0.1 });
          };
          mkBund(p.x, p.z + p.hd + off, p.hw * 2 + (off + bundW / 2) * 2, bundW);
          mkBund(p.x, p.z - p.hd - off, p.hw * 2 + (off + bundW / 2) * 2, bundW);
          mkBund(p.x + p.hw + off, p.z, bundW, p.hd * 2 + off * 2 + bundW);
          mkBund(p.x - p.hw - off, p.z, bundW, p.hd * 2 + off * 2 + bundW);
        } else {
          // 不规则岸线：用 Shape 按角度生成一圈顶点，水面才不是一个完美的圆
          const seg = 64;
          const shape = new THREE.Shape();
          for (let i = 0; i <= seg; i++) {
            const a = (i / seg) * Math.PI * 2;
            const rr = pondEdge(p, a) * 1.06;
            const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
            if (i === 0) shape.moveTo(px, py); else shape.lineTo(px, py);
          }
          const g = new THREE.ShapeGeometry(shape);
          g.rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(g, m);
          mesh.position.set(p.x, p.y, p.z);
          mesh.name = p.name;
          out.push({ mesh, mat: m, kind: 'pond', y: p.y, ref: p });
        }
      }
      return out;
    }

    /* ---------- 道路网格 ---------- */
    _buildRoads(quality) {
      const meshes = [];
      const groupsByType = {};
      const defs = this.roads.defs;
      for (const def of defs) (groupsByType[def.type] = groupsByType[def.type] || []).push(def);
      for (const type in groupsByType) {
        const positions = [], uvs = [], normals = [], indices = [];
        let vBase = 0;
        for (const def of groupsByType[type]) {
          const pts = def.pts;
          const half = def.w * 0.5;
          // 重采样
          const samp = [];
          for (let i = 0; i < pts.length - 1; i++) {
            const [x0, z0] = pts[i], [x1, z1] = pts[i + 1];
            const len = Math.hypot(x1 - x0, z1 - z0);
            const n = Math.max(2, Math.round(len / 2.0));
            for (let k = (i === 0 ? 0 : 1); k <= n; k++) {
              const t = k / n;
              samp.push({ x: lerp(x0, x1, t), z: lerp(z0, z1, t) });
            }
          }
          let dist = 0;
          for (let i = 0; i < samp.length; i++) {
            const p = samp[i];
            const pa = samp[Math.max(0, i - 1)], pb = samp[Math.min(samp.length - 1, i + 1)];
            let dx = pb.x - pa.x, dz = pb.z - pa.z;
            const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
            const nx = -dz, nz = dx;
            if (i > 0) dist += Math.hypot(p.x - samp[i - 1].x, p.z - samp[i - 1].z);
            const yL = this.heightAt(p.x + nx * half, p.z + nz * half) + 0.06;
            const yR = this.heightAt(p.x - nx * half, p.z - nz * half) + 0.06;
            const yC = this.heightAt(p.x, p.z) + 0.075;
            positions.push(p.x + nx * half, yL, p.z + nz * half);
            positions.push(p.x - nx * half, yR, p.z - nz * half);
            normals.push(0, 1, 0, 0, 1, 0);
            uvs.push(0, dist / 4, 1, dist / 4);
            if (i > 0) {
              const a = vBase + (i - 1) * 2, b = a + 1, c = a + 2, d = a + 3;
              indices.push(a, c, b, b, c, d);
            }
            void yC;
          }
          vBase += samp.length * 2;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        const base = type === 'cement' ? MT.mat.cement(1, 1) : MT.mat.dirt(1, 1);
        const mat = base.clone();
        mat.color = new THREE.Color(type === 'cement' ? 0xb6b0a4 : 0xbfa582);   // 土路是土黄色；水泥路也旧一点，别像新机场跑道
        if (mat.map) { mat.map.repeat.set(1, 1); }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        mesh.name = '道路_' + type;
        mesh.userData.noCollide = true;
        meshes.push(mesh);
      }
      return meshes;
    }

    /** 季节地表色：冬季草皮发灰、秋季偏暖；只调材质整体色，不动贴图与顶点色 */
    setSeason(season) {
      const tint = {
        spring: 0xb9c8a4,
        summer: 0xb9c8a4,
        autumn: 0xc4bc94,
        winter: 0xbcb28e,
      }[season] || 0xb9c8a4;
      const dry = { spring: 0, summer: 0, autumn: 0.16, winter: 0.5 }[season] || 0;
      if (this.mesh && this.mesh.material) {
        const mat = this.mesh.material;
        mat.color.setHex(tint);
        mat.userData.dryValue = dry;
        if (mat.userData.uDry) mat.userData.uDry.value = dry;
      }
    }

    /* ---------- 每帧更新（水波） ---------- */
    update(dt, camera) {
      for (const w of this._waterMats) {
        const n = w.userData.normalMapRef;
        if (n) {
          n.offset.x += dt * 0.03;
          n.offset.y += dt * 0.021;
          // 轻微起伏的波光（缓慢改法线强度）
          const s = 0.8 + 0.15 * Math.sin(n.offset.x * 1.3);
          if (w.normalScale) w.normalScale.set(s, s);
        }
      }
    }

    /** 导出用于小地图的地貌栅格（低成本） */
    minimapData(size) {
      const out = new Uint8Array(size * size);
      for (let j = 0; j < size; j++) {
        for (let i = 0; i < size; i++) {
          const x = -HALF + (i + 0.5) / size * WORLD;
          const z = -HALF + (j + 0.5) / size * WORLD;
          const h = this.heightAt(x, z);
          let v = 1; // 草地
          const w = this.waterAt(x, z);
          if (w && h < w.y) v = 2;                        // 水
          else if (z < RIVER_Z + RIVER_HALF * 2.2 && h < 3.4) v = 3; // 滩涂
          else if (h > 30) v = 4;                         // 山岗
          const r = this.roads.query(x, z);
          if (r && r.dist < r.w * 0.7) v = 5;             // 路
          out[j * size + i] = v;
        }
      }
      return out;
    }
  }

  MT.Terrain = Terrain;
  MT.TerrainConst = {
    WORLD, HALF, SEG, CELL, RIVER_Z, RIVER_HALF, WATER_Y, LEVEE_Z, LEVEE_H, VILLAGE, WA_CLUSTER, PONDS, PLANTATIONS, ROAD_DEFS,
  };
})();
