/* =============================================================
 *  MyTown · 我的家乡 3D  —  村民（低多边形人物 / 行走 / 对话）
 *  npc.js
 *
 *  人物由 CharacterKit 的放样环 + 顶点色合并网格搭建：
 *  · 每个可动部位（躯干、头、上臂、前臂、大腿、小腿）各一个 mesh；
 *  · 一个村民约 10 个 draw call，材质全场景共享；
 *  · 肩、肘、髋、膝分别转动，走路时鞋底尽量贴地。
 * ============================================================= */
(function () {
  'use strict';
  const MT = window.MT;
  const THREE = window.THREE;
  const { rad, lerp, damp, TAU } = MT.util;
  const K = MT.CharKit;
  const Builder = K.Builder;
  const shade = K.shade;

  const SKIN = [0xdfae7f, 0xd7a172, 0xcf9668, 0xe9bd92, 0xd4a072];
  const SHIRT_OLD = [0x46505c, 0x4c4a45, 0x5a4a3a, 0x3f4f47, 0x66584a];
  const SHIRT_MID = [0x8a4a3a, 0x3d5f86, 0x4c6b4a, 0x92764a, 0x745c78];
  const SHIRT_FEMALE = [0x97534b, 0x526b86, 0x7b6a56, 0x86637c, 0x4d6b62];
  const SHIRT_KID = [0xd84a3a, 0x3a8ad8, 0xe0b040, 0x48b06a];
  const PANTS = [0x2b2b30, 0x3a3a40, 0x4a4438, 0x2b3a48, 0x3e3a32];
  const HEADSCARF = [0x7d90a6, 0x8a7864, 0x74838a, 0x7c8b74, 0x8e7a86];
  const APRON = [0x46525e, 0x5b666b, 0x6b5a50, 0x526158, 0x4f5b70];
  const VENDOR_APRON = [0x9aabb8, 0xc2c8c2, 0xd6cdb8, 0x8ba0a8, 0xaaa89a];

  function pick(rng, arr) { return arr[(rng.next() * arr.length) | 0]; }

  /* ---------------- 手里的物件 ---------------- */
  function buildHoe(u) {
    const B = new Builder();
    const wood = 0x8a6a42, woodD = 0x60482c;
    const metal = 0x6a7076, metalL = 0xaab0b2;
    const handY = 0;
    // 锄头：长柄 + 弯颈 + 宽而扁的锄板（宽大于高，别像铁锹）
    const tool = B
      .cyl(wood, 0.014 * u, 0.018 * u, 0.98 * u, [0, handY - 0.17 * u, 0], null, 7)
      .torus(woodD, 0.018 * u, 0.004 * u, [0, handY + 0.02 * u, 0], [Math.PI / 2, 0, 0], Math.PI * 2, 4, 10)
      .torus(woodD, 0.018 * u, 0.004 * u, [0, handY - 0.05 * u, 0], [Math.PI / 2, 0, 0], Math.PI * 2, 4, 10)
      .cyl(metal, 0.020 * u, 0.024 * u, 0.05 * u, [0, handY - 0.63 * u, 0], null, 8)
      .box(metal, 0.030 * u, 0.10 * u, 0.024 * u, [0, handY - 0.68 * u, 0.020 * u], [rad(-30), 0, 0])
      .box(metal, 0.165 * u, 0.105 * u, 0.013 * u, [0, handY - 0.735 * u, 0.062 * u], [rad(-55), 0, 0])
      .box(metalL, 0.155 * u, 0.012 * u, 0.015 * u, [0, handY - 0.775 * u, 0.098 * u], [rad(-55), 0, 0]);
    return { mesh: tool.build(K.MATERIAL, { name: '锄头' }) };
  }

  function buildCane(u) {
    const B = new Builder();
    const wood = 0x6e5438, woodD = 0x4a3926;
    const handY = 0;
    B.cyl(wood, 0.011 * u, 0.016 * u, 0.72 * u, [0, handY - 0.36 * u, 0], null, 7)
      .torus(woodD, 0.033 * u, 0.009 * u, [0, handY + 0.015 * u, 0], [0, 0, 0], Math.PI, 5, 12)
      .sphere(woodD, 0.012 * u, [0.033 * u, handY + 0.015 * u, 0], null, 8, 6);
    return { mesh: B.build(K.MATERIAL, { name: '拐杖' }), handY };
  }

  function buildCarryBasket(u) {
    const B = new Builder();
    const R = 0.155 * u, H = 0.19 * u;
    const straw = 0xc9ae74, strawD = 0xa2874f, inner = 0x5f4f35;
    B.loft(straw, [
      { y: 0, rx: R * 0.74, rz: R * 0.74 },
      { y: H * 0.18, rx: R * 0.90, rz: R * 0.90 },
      { y: H * 0.68, rx: R, rz: R },
      { y: H, rx: R * 0.94, rz: R * 0.94 },
    ], 14, { capTop: false, capBottom: true });
    B.cyl(inner, R * 0.86, R * 0.86, 0.018, [0, H * 0.72, 0], null, 14);
    B.torus(strawD, R * 0.96, 0.015 * u, [0, H, 0], [Math.PI / 2, 0, 0], Math.PI * 2, 5, 16);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      B.cyl(i % 2 ? strawD : straw, 0.006 * u, 0.006 * u, H * 0.9, [Math.cos(a) * R * 0.98, H * 0.5, Math.sin(a) * R * 0.98], null, 5);
    }
    // 提手：一只横跨筐口的竹拱
    B.torus(strawD, R * 0.74, 0.011 * u, [0, H, 0], [0, 0, 0], Math.PI, 5, 12);
    // 筐里几颗菜 / 西红柿
    const produce = [[-0.055, 0.79, 0.02, 0x789b4a], [0.045, 0.80, -0.03, 0x8aa956], [0.005, 0.81, 0.06, 0xc06a45], [0.075, 0.78, 0.04, 0x6f8f45]];
    for (const p of produce) {
      B.sphere(p[3], 0.043 * u, [p[0] * u, H * p[1], p[2] * u], [1.0, 0.86, 1.0], 8, 6);
    }
    return { mesh: B.build(K.MATERIAL, { name: '提篮' }), drop: H + 0.13 * u };
  }

  /* =========================================================
   *  单个村民
   * ========================================================= */
  class Villager {
    constructor(rng, opts = {}) {
      this.rng = rng;
      this.name = opts.name || '村民';
      this.role = opts.role || 'villager';
      this.linesKey = opts.lines || 'field';
      this.indoor = !!opts.indoor;
      this.female = !!opts.female;
      this.speed = opts.speed || rng.range(0.75, 1.15);
      this.talked = false;
      this.lineIndex = 0;
      this.pauseTimer = rng.range(0, 3);
      this.facing = 0;
      this.targetFacing = 0;
      this.talking = false;
      this.toolArm = -1;
      this.toolType = '';
      this.build();
    }

    build() {
      const r = this.rng;
      const kid = this.role === 'child';
      const old = this.role === 'elder' || this.role === 'vendor';
      const female = this.female && !kid;
      const h = kid ? r.range(1.08, 1.26) : female ? r.range(1.52, 1.68) : r.range(1.58, 1.79);
      const u = h / 1.68;
      this.height = h;
      const g = new THREE.Group();
      this.groupObj = g;
      this.body = new THREE.Group();
      g.add(this.body);
      const legRoot = new THREE.Group();
      g.add(legRoot);

      /* ---------- 比例：由身高推导，脚底严格落在 y=0 ---------- */
      const headH = h * (kid ? 0.190 : 0.148);
      const headR = h * (kid ? 0.080 : 0.069);
      const headCY = h - headH * 0.52;
      const neckBase = h * (kid ? 0.786 : 0.815);
      const shoulderY = h * (kid ? 0.755 : 0.795);
      const shoulderHalf = h * (kid ? 0.103 : female ? 0.105 : 0.115) * r.range(0.94, 1.06);
      const chestY = h * (kid ? 0.660 : 0.690);
      const waistY = h * (kid ? 0.550 : 0.565);
      const hemY = h * (kid ? 0.530 : 0.545);
      const hipY = h * (kid ? 0.488 : 0.505);
      const crotchY = h * (kid ? 0.450 : 0.463);
      const kneeY = h * (kid ? 0.270 : 0.285);
      const ankleY = h * 0.045;
      const elbowY = h * (kid ? 0.600 : 0.635);
      const wristY = h * (kid ? 0.450 : 0.475);
      const upperLen = shoulderY - elbowY;
      const foreLen = elbowY - wristY;
      const thighLen = hipY - kneeY;
      const shinLen = kneeY - ankleY;
      const hipHalf = h * (female ? 0.054 : kid ? 0.048 : 0.053);
      const handLen = h * (kid ? 0.062 : 0.068);
      const handW = h * (kid ? 0.044 : 0.046);
      const handT = h * 0.021;
      const footLen = h * 0.145;

      /* ---------- 配色 ---------- */
      const belly = old ? r.range(1.04, 1.18) : this.role === 'farmer' ? r.range(0.98, 1.10) : r.range(0.94, 1.02);
      const skin = pick(r, SKIN);
      const skinD = shade(skin, 0.80);
      const shirt = kid ? pick(r, SHIRT_KID) : female ? pick(r, SHIRT_FEMALE) : old ? pick(r, SHIRT_OLD) : pick(r, SHIRT_MID);
      const shirtD = shade(shirt, 0.78);
      const shirtL = shade(shirt, 1.10);
      const pants = pick(r, PANTS);
      const pantsD = shade(pants, 0.76);
      const shoe = 0x26241f;
      const sole = 0xc9b995;
      const hair = old ? 0x706a62 : female ? 0x1d1816 : 0x241f1a;
      const lip = old ? 0x95635a : 0xaa6a5c;
      const cream = 0xe6dfcf;
      this.shirtMat = K.MATERIAL;

      /* ---------- 躯干 + 裤腰 + 衣物层次 ---------- */
      const B = new Builder();
      const chestRx = shoulderHalf * (female ? 0.86 : 0.90) * (1 + (belly - 1) * 0.55);
      const chestRz = shoulderHalf * (female ? 0.64 : 0.61) * (1 + (belly - 1) * 0.55);
      const waistRx = shoulderHalf * (female ? 0.76 : 0.74) * (1 + (belly - 1) * 0.45);
      const waistRz = chestRz * 0.85;
      const hemRx = shoulderHalf * (female ? 0.87 : 0.83);
      const hemRz = chestRz * 0.94;

      B.loft(shirt, [
        { y: hemY, rx: hemRx, rz: hemRz },
        { y: waistY, rx: waistRx, rz: waistRz },
        { y: chestY, rx: chestRx, rz: chestRz },
        { y: shoulderY - 0.055, rx: shoulderHalf * 0.97, rz: chestRz * 0.94 },
        { y: shoulderY + 0.005, rx: shoulderHalf * 1.0, rz: chestRz * 0.82 },
        { y: shoulderY + 0.035, rx: shoulderHalf * 0.55, rz: chestRz * 0.55 },
      ], 16);
      // 下摆布边
      B.loft(shirtD, [
        { y: hemY - 0.004, rx: hemRx + 0.004, rz: hemRz + 0.004 },
        { y: hemY + 0.018, rx: hemRx + 0.002, rz: hemRz + 0.002 },
      ], 16, { capTop: false, capBottom: false });
      // 裤腰 / 胯：下口收窄，塞进两条大腿之间，避免“尿布”一样的圆弧
      const thighR = h * (female ? 0.050 : kid ? 0.049 : 0.049);
      B.loft(pants, [
        { y: crotchY + 0.004 * u, rx: hipHalf * 0.50, rz: thighR * 0.70 },
        { y: crotchY + 0.022 * u, rx: hipHalf * 0.88, rz: thighR * 1.02 },
        { y: hipY, rx: hipHalf + thighR * 0.78, rz: thighR * 1.28 },
        { y: waistY + 0.008, rx: shoulderHalf * (female ? 0.70 : 0.68), rz: thighR * 1.20 },
      ], 14);

      // 门襟 + 扣子
      const frontZ = (y) => {
        if (y > chestY) return chestRz * 0.93;
        if (y > waistY) return lerp(waistRz, chestRz, (y - waistY) / Math.max(0.001, chestY - waistY)) * 0.97;
        return lerp(hemRz, waistRz, (y - hemY) / Math.max(0.001, waistY - hemY)) * 0.97;
      };
      const placketSegs = [[hemY + 0.01, waistY], [waistY, chestY], [chestY, shoulderY - 0.03]];
      for (const seg of placketSegs) {
        const mid = (seg[0] + seg[1]) / 2;
        B.box(shirtD, 0.022 * u, seg[1] - seg[0] + 0.008, 0.006, [0, mid, frontZ(mid) + 0.003]);
      }
      for (let i = 0; i < 4; i++) {
        const y = hemY + 0.06 * (i + 1) + (chestY - hemY) * 0.04 * i;
        B.cyl(cream, 0.0055 * u, 0.0055 * u, 0.006, [0, y, frontZ(y) + 0.007], [rad(90), 0, 0], 7);
      }
      // 胸袋（老师 / 村干部 / 医生 / 店主有钢笔）
      if (!female || kid) {
        const px = shoulderHalf * 0.36, py = chestY + 0.035;
        B.box(shirtD, 0.058 * u, 0.07 * u, 0.006, [px, py, frontZ(py) + 0.002]);
        B.box(shirtD, 0.060 * u, 0.014 * u, 0.007, [px, py + 0.03, frontZ(py) + 0.004], [rad(-4), 0, 0]);
        if (['teacher', 'cadre', 'doctor', 'shopkeeper'].indexOf(this.role) >= 0) {
          B.cyl(0x2c3646, 0.0045 * u, 0.0045 * u, 0.055 * u, [px + 0.012 * u, py + 0.055, frontZ(py) + 0.010], [rad(7), 0, 0], 6);
        }
      }
      // 立领：前开口，不再是白色颈托
      const neckR = h * 0.034;
      B.cyl(shirtD, neckR + 0.014, neckR + 0.020, 0.055 * u, [0, shoulderY + 0.058 * u, 0], null, 14, true, 0.34, TAU - 0.68);
      // 领口里的一线浅色衬里
      B.torus(shirtL, neckR + 0.013, 0.0025 * u, [0, shoulderY + 0.083 * u, 0], [Math.PI / 2, 0, 0], TAU - 0.72, 4, 16);

      // 腰带 / 围裙 / 挎包 / 毛巾
      const hasApron = this.role === 'vendor' || (female && !kid && r.chance(0.46));
      if (hasApron) {
        const ac = this.role === 'vendor' ? pick(r, VENDOR_APRON) : pick(r, APRON);
        const apronTop = waistY + 0.015;
        const apronBot = waistY - (this.role === 'vendor' ? 0.38 : 0.25);
        B.cyl(ac, waistRx + 0.012, hemRx + 0.024, apronTop - apronBot, [0, (apronTop + apronBot) / 2, 0.004], null, 16, true, -1.12, 2.24);
        B.cyl(ac, waistRx + 0.016, waistRx + 0.016, 0.034 * u, [0, waistY + 0.012, 0.004], null, 16, true, -1.18, 2.36);
        // 口袋
        const pocketY = waistY - (this.role === 'vendor' ? 0.15 : 0.10);
        B.box(shade(ac, 0.82), 0.105 * u, 0.08 * u, 0.008, [0, pocketY, waistRz + 0.046]);
        if (this.role === 'vendor') {
          // 胸兜 + 颈带
          B.box(ac, 0.16 * u, 0.16 * u, 0.012, [0, chestY + 0.01, chestRz + 0.006], [rad(-10), 0, 0]);
          for (const sx of [-1, 1]) {
            B.box(ac, 0.016 * u, 0.16 * u, 0.010, [sx * 0.05 * u, shoulderY - 0.03, chestRz * 0.80], [rad(-14), 0, sx * rad(4)]);
          }
        } else {
          // 腰侧系带
          for (const sx of [-1, 1]) {
            B.box(ac, 0.026 * u, 0.11 * u, 0.010, [sx * (waistRx - 0.015), waistY - 0.06, waistRz * 0.82], [0, 0, sx * rad(8)]);
          }
        }
      } else if (!female && r.chance(0.30)) {
        const sash = r.chance(0.5) ? 0x3a3630 : 0x5a4636;
        B.cyl(sash, waistRx + 0.010, waistRx + 0.010, 0.045 * u, [0, waistY, 0], null, 16);
        B.sphere(sash, 0.028 * u, [waistRx * 0.82, waistY - 0.01, waistRz * 0.62], [1.1, 0.8, 0.8], 8, 6);
        B.box(sash, 0.022 * u, 0.13 * u, 0.010, [waistRx * 0.74, waistY - 0.09, waistRz * 0.66], [rad(5), 0, rad(-8)]);
      }
      if (!female && !kid && r.chance(0.28)) {
        const towel = r.chance(0.5) ? 0xdad6c9 : 0x9fb2c6;
        const stripe = shade(towel, 0.72);
        const ty = shoulderY - 0.012, tx = 0.09 * u;
        B.add(new THREE.CapsuleGeometry(0.033 * u, 0.20 * u, 4, 8), towel, { pos: [tx, ty, 0.022], rot: [0, 0, Math.PI / 2] });
        for (const off of [-0.07, 0.07]) {
          B.cyl(stripe, 0.036 * u, 0.036 * u, 0.012 * u, [tx + off, ty, 0.022], [0, 0, Math.PI / 2], 8);
        }
      }
      if ((kid || r.chance(0.24)) && !hasApron) {
        const bag = r.pick([0x9a3b32, 0x3a628e, 0xc3a044]);
        const bx = -0.13 * u, by = waistY - 0.10, bz = 0.098;
        const bw = 0.105 * u, bh = 0.12 * u, bd = 0.060 * u;
        B.box(bag, bw, bh, bd, [bx, by, bz], [0, rad(8), 0]);
        B.box(shade(bag, 1.14), bw * 1.05, bh * 0.34, bd * 1.07, [bx, by + bh * 0.34, bz + 0.002], [rad(-5), rad(8), 0]);
        B.box(shade(bag, 0.70), bw * 0.19, bh * 0.18, bd * 1.12, [bx, by + bh * 0.12, bz + 0.002], [0, rad(8), 0]);
        B.box(shade(bag, 0.72), 0.026 * u, 0.31 * u, 0.010 * u, [-0.03 * u, chestY + 0.02, chestRz + 0.006], [rad(-3), 0, rad(-52)]);
        B.box(0xa8aeb4, 0.032 * u, 0.026 * u, 0.014 * u, [-0.095 * u, waistY - 0.052, 0.111], [0, 0, rad(-52)]);
      }

      const torsoMesh = B.build(K.MATERIAL, { name: '躯干' });
      this.body.add(torsoMesh);

      /* ---------- 头（含脖子、五官、头发/帽子，随头转动） ---------- */
      const headGroup = new THREE.Group();
      headGroup.position.y = neckBase;
      this.body.add(headGroup);
      this.head = headGroup;
      const HB = new Builder();
      const hy = headCY - neckBase;

      HB.cyl(skin, neckR * 0.86, neckR * 1.06, 0.11 * u, [0, 0.035 * u, 0], null, 10);
      // 头骨 + 下颌 + 颧骨 + 下巴，侧脸有起伏
      HB.sphere(skin, headR, [0, hy, 0], [0.88, 1.03, 0.94], 18, 14);
      HB.sphere(skin, headR * 0.78, [0, hy - headR * 0.52, headR * 0.18], [0.95, 0.72, 0.98], 14, 10);
      for (const sx of [-1, 1]) {
        HB.sphere(skin, headR * 0.22, [sx * headR * 0.42, hy - headR * 0.16, headR * 0.72], [0.90, 0.66, 0.58], 8, 6);
      }
      HB.sphere(skin, headR * 0.20, [0, hy - headR * 0.66, headR * 0.80], [1.15, 0.80, 0.90], 9, 7);
      // 耳朵
      for (const sx of [-1, 1]) {
        HB.sphere(skin, headR * 0.27, [sx * headR * 0.88, hy - headR * 0.01, -0.004], [0.55, 1.0, 0.78], 9, 7);
        HB.sphere(skinD, headR * 0.12, [sx * headR * 0.94, hy - headR * 0.01, 0.010], [0.52, 0.72, 0.55], 7, 5);
      }
      // 鼻子：鼻梁 + 鼻头 + 鼻翼 + 鼻孔
      const noseS = old ? 1.08 : 1;
      HB.sphere(skin, headR * 0.15 * noseS, [0, hy - headR * 0.09, headR * 0.95], [0.55, 1.14, 0.92], 8, 6);
      HB.sphere(skin, headR * 0.175 * noseS, [0, hy - headR * 0.25, headR * 1.07], [1.0, 0.84, 1.0], 10, 7);
      for (const sx of [-1, 1]) {
        HB.sphere(skin, headR * 0.088 * noseS, [sx * headR * 0.105, hy - headR * 0.235, headR * 1.005], [1.0, 0.78, 0.9], 7, 5);
        HB.sphere(skinD, headR * 0.032, [sx * headR * 0.058, hy - headR * 0.295, headR * 1.10], [1.0, 0.8, 0.7], 6, 5);
      }
      // 眼睛：眼白、虹膜、瞳孔、高光、上眼睑、睫毛线、眉毛
      for (const sx of [-1, 1]) {
        const ex = sx * headR * 0.355;
        const ey = hy + headR * 0.035;
        HB.sphere(0xeee8dc, headR * 0.132, [ex, ey, headR * 0.875], [1.0, 0.82, 0.55], 10, 8);
        HB.sphere(0x5b3d24, headR * 0.072, [ex, ey - headR * 0.002, headR * 0.932], [1.0, 1.0, 0.55], 8, 6);
        HB.sphere(0x17110d, headR * 0.038, [ex, ey - headR * 0.002, headR * 0.966], [1.0, 1.0, 0.55], 7, 5);
        HB.sphere(0xffffff, headR * 0.016, [ex - headR * 0.018, ey + headR * 0.018, headR * 0.978], [1.0, 1.0, 0.5], 6, 4);
        // 上眼睑压住眼白上缘（不要压成一条缝）
        HB.sphere(skin, headR * 0.145, [ex, ey + headR * 0.078, headR * 0.872], [1.04, 0.32, 0.58], 10, 6);
        // 睫毛线
        HB.box(0x3a2a22, 0.028 * u, 0.0032 * u, 0.005 * u, [ex, ey + headR * 0.058, headR * 0.945], [0, 0, sx * rad(3)]);
        // 眉毛
        HB.box(hair, 0.046 * u, 0.008 * u, 0.011 * u, [sx * headR * 0.36, hy + headR * 0.235, headR * 0.874], [rad(-3), 0, -sx * rad(6)]);
      }
      // 嘴：上唇线 + 下唇 + 轻微嘴角
      const my = hy - headR * 0.55;
      HB.box(0x7a4038, 0.028 * u, 0.0040 * u, 0.006 * u, [0, my, headR * 0.958]);
      for (const sx of [-1, 1]) {
        HB.box(0x7a4038, 0.011 * u, 0.0035 * u, 0.005 * u, [sx * 0.014 * u, my + 0.0025 * u, headR * 0.955], [0, 0, -sx * rad(13)]);
      }
      HB.sphere(lip, headR * 0.150, [0, my - headR * 0.075, headR * 0.945], [1.0, 0.38, 0.34], 8, 5);

      // 发型 / 头巾 / 帽子
      const styleRoll = r.next();
      let headwear = 'hair';
      let hairStyle = 'short';
      if (female) {
        if (old) {
          headwear = styleRoll < 0.62 ? 'scarf' : 'bun';
        } else {
          hairStyle = styleRoll < 0.48 ? 'bun' : 'short';
          if (styleRoll > 0.88) headwear = 'scarf';
        }
      } else if (kid) {
        hairStyle = styleRoll < 0.62 ? 'bowl' : 'short';
        if (styleRoll > 0.88) headwear = 'straw';
      } else if (old) {
        if (styleRoll < 0.34) headwear = 'cap';
        else if (styleRoll < 0.62) headwear = 'straw';
        else hairStyle = 'short';
      } else {
        const neat = ['teacher', 'cadre', 'doctor', 'shopkeeper', 'boatman'].indexOf(this.role) >= 0;
        if (this.role === 'farmer' && styleRoll < 0.38) headwear = 'straw';
        else if (this.role === 'miller' && styleRoll > 0.78) headwear = 'cap';
        else hairStyle = (!neat && styleRoll < 0.14) ? 'bowl' : 'short';
      }
      this.hairStyle = headwear === 'hair' ? hairStyle : headwear;

      const hairShell = () => {
        // 后脑和两鬓
        HB.sphere(hair, headR * 1.03, [0, hy + 0.002, -headR * 0.30], [0.98, 1.0, 0.76], 14, 10);
        for (const sx of [-1, 1]) {
          HB.box(hair, headR * 0.16, headR * 0.60, headR * 0.42, [sx * headR * 0.88, hy - headR * 0.14, -headR * 0.06], [0, 0, sx * rad(-4)]);
        }
      };
      const addFringe = (yTop, len, natural) => {
        for (let i = -2; i <= 2; i++) {
          const x = i * headR * 0.15;
          const vary = natural ? (1 + Math.abs(i) * 0.09) : 1;
          const sweep = natural ? i * headR * 0.022 : i * headR * 0.012;
          HB.loft(hair, [
            { y: hy + headR * yTop, rx: headR * 0.055, rz: headR * 0.035, cx: x, cz: headR * 0.80 },
            { y: hy + headR * (yTop - len * vary), rx: headR * 0.031, rz: headR * 0.025, cx: x + sweep, cz: headR * 0.935 },
          ], 6, { capTop: false, capBottom: true });
        }
      };
      if (headwear !== 'scarf') {
        hairShell();
        if (headwear === 'straw' || headwear === 'cap') {
          // 帽子下面仍露一圈鬓角
          for (const sx of [-1, 1]) {
            HB.box(hair, headR * 0.12, headR * 0.30, headR * 0.30, [sx * headR * 0.92, hy - headR * 0.06, -headR * 0.02], [0, 0, sx * rad(-3)]);
          }
        }
      }
      if (headwear === 'hair') {
        HB.halfSphere(hair, headR * 1.045, [0, hy + headR * 0.012, 0], [1.0, 0.96, 1.06], Math.PI * 0.37, 16, 10);
        if (hairStyle === 'bowl') addFringe(0.58, kid ? 0.34 : 0.28, false);
        else if (hairStyle === 'short') addFringe(0.43, 0.17, true);
        if (hairStyle === 'bun') {
          HB.sphere(hair, headR * 0.38, [0, hy - headR * 0.02, -headR * 1.03], [1.0, 0.85, 1.0], 10, 8);
          HB.torus(0x6a3a32, headR * 0.26, headR * 0.035, [0, hy - headR * 0.02, -headR * 0.84], [0, 0, 0], Math.PI * 2, 4, 10);
          // 年轻媳妇的辫子
          if (female && !old && r.chance(0.45)) {
            for (let i = 0; i < 4; i++) {
              HB.sphere(hair, headR * (0.19 - i * 0.018), [0, hy - headR * (0.30 + i * 0.25), -headR * (1.02 + i * 0.05)], [1.0, 1.15, 0.9], 8, 6);
            }
          }
        }
      }
      if (headwear === 'scarf') {
        const sc = pick(r, HEADSCARF);
        const scD = shade(sc, 0.86);
        // 巾沿下露出的灰发，别让头巾像泳帽
        for (let i = -2; i <= 2; i++) {
          const x = i * headR * 0.16;
          HB.loft(hair, [
            { y: hy + headR * 0.43, rx: headR * 0.050, rz: headR * 0.030, cx: x, cz: headR * 0.84 },
            { y: hy + headR * (0.345 - Math.abs(i) * 0.012), rx: headR * 0.030, rz: headR * 0.022, cx: x + i * headR * 0.010, cz: headR * 0.90 },
          ], 6, { capTop: false, capBottom: true });
        }
        for (const sx of [-1, 1]) {
          HB.box(hair, headR * 0.10, headR * 0.30, headR * 0.24, [sx * headR * 0.92, hy - headR * 0.20, -headR * 0.02], [0, 0, sx * rad(-3)]);
        }
        HB.halfSphere(sc, headR * 1.12, [0, hy + headR * 0.015, 0], [1.04, 0.95, 1.07], Math.PI * 0.34, 16, 10);
        HB.sphere(sc, headR * 1.02, [0, hy - headR * 0.06, -headR * 0.36], [0.84, 0.98, 0.62], 12, 9);
        // 前额巾沿的卷边，压住发际线
        HB.torus(scD, headR * 1.01, headR * 0.032, [0, hy + headR * 0.497, 0], [Math.PI / 2, 0, 0], Math.PI * 1.08, 4, 18);
        // 两侧布褶
        for (const sx of [-1, 1]) {
          HB.sphere(scD, headR * 0.26, [sx * headR * 0.86, hy + headR * 0.05, -headR * 0.35], [0.50, 1.0, 0.80], 8, 6);
        }
        // 右前侧系结 + 两片垂布
        const kx = headR * 0.74, ky = hy + headR * 0.34, kz = headR * 0.56;
        HB.sphere(sc, headR * 0.19, [kx, ky, kz], [1.05, 0.90, 0.95], 8, 6);
        HB.sphere(scD, headR * 0.10, [kx + headR * 0.05, ky + headR * 0.02, kz + headR * 0.06], [1.0, 0.80, 0.90], 7, 5);
        HB.box(scD, headR * 0.12, headR * 0.34, headR * 0.05, [kx + headR * 0.10, ky - headR * 0.30, kz - headR * 0.04], [rad(-6), 0, rad(-12)]);
        HB.box(scD, headR * 0.10, headR * 0.26, headR * 0.05, [kx - headR * 0.08, ky - headR * 0.26, kz + headR * 0.08], [rad(-10), 0, rad(10)]);
        // 后侧小布结
        const bx = headR * 0.88, by = hy - headR * 0.14, bz = -headR * 0.58;
        HB.sphere(sc, headR * 0.15, [bx, by, bz], [1.15, 0.90, 0.80], 8, 6);
        HB.box(scD, headR * 0.12, headR * 0.34, headR * 0.06, [bx, by - headR * 0.24, bz - headR * 0.04], [rad(-8), 0, rad(6)]);
      }
      if (headwear === 'straw') {
        const straw = 0xc7a364, strawD = 0xa9874c;
        const brimY = hy + headR * 0.72;
        HB.cyl(straw, headR * 2.15, headR * 2.15, headR * 0.10, [0, brimY, 0], null, 18);
        HB.loft(straw, [
          { y: brimY + headR * 0.02, rx: headR * 0.92, rz: headR * 0.92 },
          { y: brimY + headR * 0.43, rx: headR * 0.66, rz: headR * 0.66 },
          { y: brimY + headR * 0.52, rx: headR * 0.52, rz: headR * 0.52 },
        ], 16);
        HB.torus(strawD, headR * 0.88, headR * 0.035, [0, brimY + headR * 0.05, 0], [Math.PI / 2, 0, 0], Math.PI * 2, 5, 16);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * TAU;
          HB.box(shade(straw, 0.88), headR * 1.55, headR * 0.012, headR * 0.035,
            [Math.cos(a) * headR * 1.45, brimY + headR * 0.055, Math.sin(a) * headR * 1.45], [0, -a, 0]);
        }
      }
      if (headwear === 'cap') {
        const cap = 0x3e4a56, capD = 0x2a333c;
        HB.loft(cap, [
          { y: hy + headR * 0.48, rx: headR * 0.95, rz: headR * 0.95 },
          { y: hy + headR * 0.73, rx: headR * 0.78, rz: headR * 0.80 },
          { y: hy + headR * 0.94, rx: headR * 0.42, rz: headR * 0.44 },
        ], 14);
        HB.box(cap, headR * 1.30, headR * 0.14, headR * 0.66, [0, hy + headR * 0.50, headR * 0.90], [rad(-4), 0, 0]);
        HB.sphere(capD, headR * 0.10, [0, hy + headR * 0.94, 0], [1, 0.5, 1], 8, 5);
      }

      const headMesh = HB.build(K.MATERIAL, { name: '头脸' });
      headGroup.add(headMesh);
      if (old) {
        headGroup.rotation.x = rad(3.5);
        this.headTilt = rad(3.5);
      } else this.headTilt = 0;

      /* ---------- 手臂：肩转 + 肘转，手有掌、指、拇指 ---------- */
      this.arms = [];
      this.elbows = [];
      const shortSleeve = r.chance(0.58);
      for (const sx of [-1, 1]) {
        const arm = new THREE.Group();
        arm.position.set(sx * (shoulderHalf - 0.001), shoulderY - 0.030, 0);
        arm.rotation.z = sx * rad(4.2);
        const AB = new Builder();
        const upperR = h * 0.031;
        const sleeveLen = shortSleeve ? upperLen * r.range(0.44, 0.56) : upperLen;
        // 肩头从躯干里长出来：顶环缩进，不做单独的圆球
        AB.loft(shirt, [
          { y: 0.030 * u, rx: upperR * 0.42, rz: upperR * 0.42, cx: -sx * 0.020 * u },
          { y: 0.012 * u, rx: upperR * 0.84, rz: upperR * 0.80, cx: -sx * 0.006 * u },
          { y: -0.006 * u, rx: upperR * 1.00, rz: upperR * 0.92 },
          { y: -sleeveLen * 0.48, rx: upperR * 0.96, rz: upperR * 0.85 },
          { y: -sleeveLen, rx: upperR * 0.84, rz: upperR * 0.78 },
        ], 11);
        AB.loft(shirtD, [
          { y: -sleeveLen - 0.010 * u, rx: upperR * 0.90, rz: upperR * 0.84 },
          { y: -sleeveLen + 0.012 * u, rx: upperR * 0.88, rz: upperR * 0.82 },
        ], 10, { capTop: false, capBottom: false });
        if (shortSleeve) {
          AB.loft(skin, [
            { y: -sleeveLen + 0.010 * u, rx: upperR * 0.78, rz: upperR * 0.74 },
            { y: -upperLen * 0.72, rx: upperR * 0.71, rz: upperR * 0.68 },
            { y: -upperLen + 0.002, rx: upperR * 0.65, rz: upperR * 0.63 },
          ], 9);
        }
        AB.sphere(shortSleeve ? skin : shirt, upperR * 0.72, [0, -upperLen, 0], [1, 0.72, 0.96], 9, 7);
        arm.add(AB.build(K.MATERIAL, { name: '上臂' }));

        const elbow = new THREE.Group();
        elbow.position.y = -upperLen;
        arm.add(elbow);
        const FB = new Builder();
        const foreR = h * 0.027;
        FB.loft(shortSleeve ? skin : shirt, [
          { y: 0.014 * u, rx: foreR * 0.98, rz: foreR * 0.92 },
          { y: -foreLen * 0.46, rx: foreR * 0.88, rz: foreR * 0.80 },
          { y: -foreLen + 0.012 * u, rx: foreR * 0.72, rz: foreR * 0.67 },
        ], 9);
        if (!shortSleeve) {
          FB.loft(shirtD, [
            { y: -foreLen - 0.006 * u, rx: foreR * 0.78, rz: foreR * 0.72 },
            { y: -foreLen + 0.022 * u, rx: foreR * 0.76, rz: foreR * 0.70 },
          ], 9, { capTop: false, capBottom: false });
        }
        // 手掌：掌心朝身体，手指沿前后方向排开
        const palmY = -foreLen - handLen * 0.30;
        FB.sphere(skin, 1, [0, palmY, 0.002], [handT * 0.58, handLen * 0.38, handW * 0.52], 10, 8);
        // 腕部过渡
        FB.sphere(skin, 1, [0, -foreLen - handLen * 0.03, 0], [foreR * 0.72, handLen * 0.15, foreR * 0.68], 8, 6);
        // 四指
        for (let f = 0; f < 4; f++) {
          const fz = (f - 1.5) * handW * 0.225;
          const fl = handLen * (0.30 - Math.abs(f - 1.35) * 0.016);
          FB.loft(skin, [
            { y: palmY - handLen * 0.24, rx: handT * 0.24, rz: handW * 0.088, cz: fz },
            { y: palmY - handLen * 0.24 - fl * 0.65, rx: handT * 0.22, rz: handW * 0.078, cz: fz + (f - 1.5) * 0.001, cx: -sx * handT * 0.05 },
            { y: palmY - handLen * 0.24 - fl, rx: handT * 0.145, rz: handW * 0.052, cz: fz + (f - 1.5) * 0.002, cx: -sx * handT * 0.15 },
          ], 6);
        }
        // 拇指：在身体一侧，指向前方
        FB.loft(skin, [
          { y: palmY + handLen * 0.10, rx: handT * 0.26, rz: handT * 0.30, cx: -sx * handT * 0.34, cz: handW * 0.38 },
          { y: palmY - handLen * 0.06, rx: handT * 0.22, rz: handT * 0.25, cx: -sx * handT * 0.45, cz: handW * 0.53 },
          { y: palmY - handLen * 0.18, rx: handT * 0.13, rz: handT * 0.17, cx: -sx * handT * 0.50, cz: handW * 0.60 },
        ], 6);
        elbow.add(FB.build(K.MATERIAL, { name: '前臂和手' }));

        this.body.add(arm);
        this.arms.push(arm);
        this.elbows.push(elbow);
      }

      /* ---------- 腿：髋转 + 膝转，鞋底落在 y=0 ---------- */
      this.legs = [];
      this.knees = [];
      for (const sx of [-1, 1]) {
        const leg = new THREE.Group();
        leg.position.set(sx * hipHalf, hipY, 0);
        leg.rotation.z = sx * rad(1.2);
        legRoot.add(leg);
        const TB = new Builder();
        TB.loft(pants, [
          { y: 0.042 * u, rx: thighR * 0.86, rz: thighR * 0.84 },
          { y: -0.020 * u, rx: thighR * 0.98, rz: thighR * 0.94 },
          { y: -thighLen * 0.55, rx: thighR * 0.88, rz: thighR * 0.86 },
          { y: -thighLen + 0.008, rx: thighR * 0.80, rz: thighR * 0.78 },
        ], 10);
        if (r.chance(0.28)) {
          const patch = r.chance(0.5) ? 0x6b6354 : 0x4f5f6b;
          TB.box(patch, 0.055 * u, 0.060 * u, 0.006, [sx * -0.006 * u, -thighLen * 0.60, thighR * 0.90], [0, 0, r.range(-0.15, 0.15)]);
        }
        leg.add(TB.build(K.MATERIAL, { name: '大腿' }));

        const knee = new THREE.Group();
        knee.position.y = -thighLen;
        leg.add(knee);
        const SB = new Builder();
        const shinR = h * (female ? 0.041 : 0.039);
        SB.loft(pants, [
          { y: 0.012 * u, rx: shinR * 1.02, rz: shinR * 0.98 },
          { y: -0.060 * u, rx: shinR * 1.10, rz: shinR * 1.05 },
          { y: -shinLen * 0.55, rx: shinR * 0.90, rz: shinR * 0.87 },
          { y: -shinLen + 0.018 * u, rx: shinR * 0.74, rz: shinR * 0.72 },
        ], 10);
        // 裤脚
        SB.loft(pantsD, [
          { y: -shinLen + 0.004, rx: shinR * 0.84, rz: shinR * 0.82 },
          { y: -shinLen + 0.042 * u, rx: shinR * 0.82, rz: shinR * 0.80 },
        ], 10, { capTop: false, capBottom: false });
        // 鞋：有明确鞋头的圆口布鞋 + 千层底
        const footBottom = -shinLen - ankleY;
        const soleH = ankleY * 0.17;
        SB.loftZ(shoe, [
          { z: -footLen * 0.24, rx: footLen * 0.155, ry: ankleY * 0.24, cy: footBottom + ankleY * 0.28 },
          { z: -footLen * 0.06, rx: footLen * 0.205, ry: ankleY * 0.34, cy: footBottom + ankleY * 0.34 },
          { z: footLen * 0.25, rx: footLen * 0.235, ry: ankleY * 0.38, cy: footBottom + ankleY * 0.36 },
          { z: footLen * 0.52, rx: footLen * 0.205, ry: ankleY * 0.31, cy: footBottom + ankleY * 0.29 },
          { z: footLen * 0.68, rx: footLen * 0.115, ry: ankleY * 0.19, cy: footBottom + ankleY * 0.21 },
        ], 10);
        SB.box(sole, footLen * 0.48, soleH, footLen * 1.03, [0, footBottom + soleH * 0.5, footLen * 0.22]);
        SB.box(shade(sole, 0.74), footLen * 0.50, soleH * 0.28, footLen * 1.05, [0, footBottom + soleH * 0.14, footLen * 0.22]);
        SB.sphere(shade(shoe, 1.16), 1, [0, footBottom + ankleY * 0.26, footLen * 0.56], [footLen * 0.16, ankleY * 0.14, footLen * 0.14], 8, 5);
        SB.cyl(shoe, footLen * 0.15, footLen * 0.17, ankleY * 0.42, [0, footBottom + ankleY * 0.82, 0], null, 9);
        knee.add(SB.build(K.MATERIAL, { name: '小腿和鞋' }));
        this.legs.push(leg);
        this.knees.push(knee);
      }

      /* ---------- 手里的东西 ---------- */
      const handLocalY = -foreLen - handLen * 0.36;
      if (!kid && (this.role === 'farmer' || this.role === 'miller') && r.chance(0.62)) {
        const tool = buildHoe(u);
        tool.mesh.position.set(0, handLocalY, 0.008);
        tool.mesh.rotation.z = sxSign(this.arms[0]) * rad(-3);
        this.elbows[0].add(tool.mesh);
        this.toolArm = 0;
        this.toolType = 'hoe';
      } else if (old && !female && r.chance(0.55)) {
        const cane = buildCane(u);
        cane.mesh.position.set(0, handLocalY, 0.012);
        cane.mesh.rotation.z = rad(-4);
        this.elbows[0].add(cane.mesh);
        this.toolArm = 0;
        this.toolType = 'cane';
      } else if ((this.role === 'vendor' || (female && this.role === 'farmer')) && r.chance(0.72)) {
        const basket = buildCarryBasket(u);
        basket.mesh.position.set(0, handLocalY - basket.drop, 0.010);
        basket.mesh.rotation.x = rad(3);
        this.elbows[1].add(basket.mesh);
        this.toolArm = 1;
        this.toolType = 'basket';
      }
      // 摊主手上没有篮子时，给一个挂在腰边的小竹篮
      if (this.role === 'vendor' && this.toolType === '') {
        const basket = buildCarryBasket(u * 0.82);
        basket.mesh.position.set(-0.19 * u, waistY - 0.34 * u, 0.10 * u);
        this.body.add(basket.mesh);
      }

      // 老人略驼背；小孩头身比更大
      if (old && !female) this.body.rotation.x = rad(2.4);
      else if (old) this.body.rotation.x = rad(1.4);

      // 巡逻路线
      this.waypoints = [];
      this.wpIndex = 0;
      this.patrolPhase = this.rng.next() * TAU;
      this.phase = this.rng.next() * TAU;
      this.bobPhase = this.rng.next() * TAU;
    }

    setWaypoints(list) {
      this.waypoints = list;
      this.wpIndex = 0;
    }

    /** 目标朝向（弧度） */
    faceTowards(x, z) {
      const dx = x - this.groupObj.position.x;
      const dz = z - this.groupObj.position.z;
      if (Math.abs(dx) + Math.abs(dz) < 1e-4) return;
      this.targetFacing = Math.atan2(dx, dz);
    }
    lookAt(pos) { this.faceTowards(pos.x, pos.z); }

    update(dt, terrain, t, player) {
      const g = this.groupObj;
      if (this.talking && player) {
        this.faceTowards(player.position.x, player.position.z);
        this._turnOnly(dt);
        this._idle(t, dt);
        return;
      }
      let moving = false;
      if (this.waypoints.length > 0) {
        if (this.pauseTimer > 0) {
          this.pauseTimer -= dt;
          this._idle(t, dt);
        } else {
          const wp = this.waypoints[this.wpIndex % this.waypoints.length];
          const dx = wp.x - g.position.x, dz = wp.z - g.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.45) {
            this.wpIndex++;
            this.pauseTimer = this.rng.range(1.5, 8);
            if (this.rng.chance(0.35)) this.targetFacing += this.rng.range(-1.6, 1.6);
          } else {
            const sp = this.speed * dt;
            g.position.x += (dx / dist) * sp;
            g.position.z += (dz / dist) * sp;
            this.targetFacing = Math.atan2(dx, dz);
            moving = true;
            this.phase += dt * this.speed * 5.2;
          }
        }
      } else {
        this._idle(t, dt);
      }
      this._turnOnly(dt);
      if (terrain) g.position.y = terrain.heightAt(g.position.x, g.position.z);
      if (moving) this._walk(t);
      else this._idle(t, dt);
    }

    _walk(t) {
      const sw = Math.sin(this.phase);
      const legAmp = this.role === 'child' ? 0.62 : 0.52;
      const armAmp = this.role === 'child' ? 0.50 : 0.40;
      if (this.legs[0]) this.legs[0].rotation.x = sw * legAmp;
      if (this.legs[1]) this.legs[1].rotation.x = -sw * legAmp;
      if (this.knees[0]) this.knees[0].rotation.x = Math.max(0, -sw) * 0.70 + 0.03;
      if (this.knees[1]) this.knees[1].rotation.x = Math.max(0, sw) * 0.70 + 0.03;
      for (let i = 0; i < 2; i++) {
        let a = (i === 0 ? -sw : sw) * armAmp;
        if (this.toolArm === i) a *= this.toolType === 'basket' ? 0.55 : 0.30;
        if (this.arms[i]) this.arms[i].rotation.x = a;
        if (this.elbows[i]) this.elbows[i].rotation.x = -0.12 - Math.max(0, -a) * 0.42;
      }
      this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.022;
      this.body.rotation.z = Math.sin(this.phase) * 0.018;
      if (this.head) this.head.rotation.y = Math.sin(this.phase * 0.5) * 0.10;
      if (this.head) this.head.rotation.x = (this.headTilt || 0) + Math.sin(this.phase) * 0.012;
    }

    _idle(t, dt) {
      const k = 1 - Math.exp(-dt * 6);
      if (this.legs[0]) this.legs[0].rotation.x = lerp(this.legs[0].rotation.x, 0, k);
      if (this.legs[1]) this.legs[1].rotation.x = lerp(this.legs[1].rotation.x, 0, k);
      if (this.knees[0]) this.knees[0].rotation.x = lerp(this.knees[0].rotation.x, 0.02, k);
      if (this.knees[1]) this.knees[1].rotation.x = lerp(this.knees[1].rotation.x, 0.02, k);
      for (let i = 0; i < 2; i++) {
        let target = (i === 0 ? 1 : -1) * Math.sin(t * 0.8 + this.bobPhase * 0.2) * 0.035;
        if (this.toolArm === i) target *= this.toolType === 'basket' ? 0.5 : 0.25;
        if (this.arms[i]) this.arms[i].rotation.x = lerp(this.arms[i].rotation.x, target, k);
        if (this.elbows[i]) this.elbows[i].rotation.x = lerp(this.elbows[i].rotation.x, -0.10 + target * 0.5, k);
      }
      this.body.position.y = Math.sin(t * 1.3 + this.bobPhase) * 0.006;
      this.body.rotation.z = Math.sin(t * 0.7 + this.bobPhase) * 0.006;
      if (this.head) {
        this.head.rotation.y = Math.sin(t * 0.5 + this.bobPhase) * 0.22;
        this.head.rotation.x = (this.headTilt || 0) + Math.sin(t * 0.9 + this.bobPhase) * 0.012;
      }
    }

    _turnOnly(dt) {
      let d = this.targetFacing - this.facing;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      this.facing += d * (1 - Math.exp(-dt * 6));
      this.groupObj.rotation.y = this.facing;
    }
    nextLine() {
      const c = MT.Culture;
      const list = c.dialogues[this.linesKey] || c.dialogues.field;
      const line = list[this.lineIndex % list.length];
      this.lineIndex++;
      this.talked = true;
      return line;
    }
  }

  // 工具朝向的小工具：让锄头/拐杖略向身体外侧
  function sxSign(arm) { return arm.position.x >= 0 ? 1 : -1; }

  /* =========================================================
   *  村民系统
   * ========================================================= */
  class NPCSystem {
    constructor(scene, terrain, village, opts = {}) {
      this.scene = scene;
      this.terrain = terrain;
      this.village = village;
      this.rng = opts.rng || new MT.RNG(4242);
      this.group = new THREE.Group();
      this.group.name = '村民';
      scene.add(this.group);
      this.npcs = [];
      this.spawn();
    }
    spawn() {
      const r = this.rng, T = this.terrain;
      for (const spot of this.village.npcSpots) {
        const npc = new Villager(r, {
          name: spot.name, role: spot.role, lines: spot.lines, indoor: spot.indoor, female: spot.female,
        });
        npc.groupObj.position.set(spot.x, T.heightAt(spot.x, spot.z), spot.z);
        npc.facing = npc.targetFacing = r.next() * TAU;
        npc.groupObj.rotation.y = npc.facing;
        this.group.add(npc.groupObj);
        if (!spot.indoor) {
          const n = 2 + ((r.next() * 3) | 0);
          const wps = [];
          for (let i = 0; i < n; i++) {
            const a = (i / n) * TAU + r.next();
            const d = r.range(2.5, 9);
            const x = spot.x + Math.cos(a) * d;
            const z = spot.z + Math.sin(a) * d;
            if (T.waterDepth(x, z) > 0.2) continue;
            wps.push({ x, z });
          }
          if (wps.length) npc.setWaypoints(wps);
        }
        this.npcs.push(npc);
      }
      // 几名“路人”在村道上散步
      const walkers = [
        { name: '赶路的村民', x: 18, z: 60, role: 'farmer', lines: 'field' },
        { name: '遛弯的老汉', x: 2, z: -30, role: 'elder', lines: 'levee' },
      ];
      for (const w of walkers) {
        const npc = new Villager(r, w);
        npc.groupObj.position.set(w.x, T.heightAt(w.x, w.z), w.z);
        this.group.add(npc.groupObj);
        const wps = [];
        for (let i = 0; i < 3; i++) wps.push({ x: w.x + r.range(-14, 14), z: w.z + r.range(-24, 24) });
        npc.setWaypoints(wps);
        this.npcs.push(npc);
      }
    }
    /** 返回最近的可交谈村民 */
    nearest(pos, maxDist) {
      let best = null, bestD = maxDist;
      for (const n of this.npcs) {
        const d = n.groupObj.position.distanceTo(pos);
        if (d < bestD) { bestD = d; best = n; }
      }
      return best ? { npc: best, dist: bestD } : null;
    }
    update(dt, t, player) {
      for (const n of this.npcs) n.update(dt, this.terrain, t, player);
    }
  }

  MT.Villager = Villager;
  MT.NPCSystem = NPCSystem;
})();
