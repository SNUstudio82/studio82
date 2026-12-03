// An eight-shaped island for the exhibition ground. The repeating granite
// field and the contour map stay; only this landform replaces the mound.
(function (root) {
  'use strict';

  const EIGHT = {
    id: 'eight-ground',
    x: 26,
    z: -22,
    rotation: 2.09,
    radius: 7.8,
    gap: 7.05,
    slope: 7,
    rise: 2.55
  };
  const SKIRT = 1.15;
  const AREA_SCALE = 1.3;
  const LAND = 0.46 * Math.sqrt(AREA_SCALE);
  const LAKE_DEPTH_SCALE = 1.5;
  // [local x, local z, work number]. The visitor is the 8.
  const SITES = [[0,-124,1],[-58,-96,2],[0,-58,3],[58,-96,4],[-40,-14,5],[40,-14,6],[0,57,7],[66,52,9],[-48,108,10],[48,108,11],[0,132,12]];

  function smooth(e0, e1, x) {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }
  function smoother(t) {
    t = Math.min(1, Math.max(0, t));
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  function createExhibition(T, baseGround, surfaceMat, carveUniforms, granite, loader, asset, renderer) {
    const cos = Math.cos(EIGHT.rotation);
    const sin = Math.sin(EIGHT.rotation);
    const outer = EIGHT.radius + EIGHT.slope;

    function toLocal(x, z) {
      const dx = x - EIGHT.x, dz = z - EIGHT.z;
      return [dx * cos - dz * sin, dx * sin + dz * cos];
    }
    function toWorld(lx, lz) {
      return [EIGHT.x + lx * cos + lz * sin, EIGHT.z - lx * sin + lz * cos];
    }
    function dist8(lx, lz) {
      return Math.min(Math.hypot(lx, lz - EIGHT.gap), Math.hypot(lx, lz + EIGHT.gap));
    }
    function coverage(x, z) {
      const [lx, lz] = toLocal(x, z);
      const d = dist8(lx, lz);
      if (d >= outer) return 0;
      if (d <= EIGHT.radius) return 1;
      return 1 - smoother((d - EIGHT.radius) / EIGHT.slope);
    }

    const zMin = -134, zMax = 141, rows = 320, cols = 164, rowH = (zMax - zMin) / rows;
    const lakes = [{z: -58, r: 35}, {z: 57, r: 41}];
    const waterLevel = -1;
    const mix = T.MathUtils.lerp, clamp = T.MathUtils.clamp;
    function edges(z) {
      const a = Math.sqrt(Math.max(0, 76 * 76 - (z + 58) ** 2));
      const b = Math.sqrt(Math.max(0, 84 * 84 - (z - 57) ** 2));
      const width = Math.max(0.08, Math.max(a, b) + Math.max(10 - Math.abs(a - b), 0) ** 2 / 40);
      const wobble = width / 85;
      return [-width + wobble * (1.3 * Math.sin(z * 0.092) + 0.85 * Math.cos(z * 0.19)), width + wobble * (1.7 * Math.sin(z * 0.085 - 0.8) + 0.55 * Math.sin(z * 0.29))];
    }
    function shoreRadius(lake, angle) { return lake.r * (1 + 0.018 * Math.sin(3 * angle + 0.5) + 0.014 * Math.cos(5 * angle - 0.3)); }
    function shoreHeight(x, z, bounds, north) {
      const lake = north ? lakes[1] : lakes[0], angle = Math.atan2(z - lake.z, x);
      const shore = Math.hypot(x, z - lake.z) - shoreRadius(lake, angle);
      const margin = Math.min(x - bounds[0], bounds[1] - x, z - zMin, zMax - z);
      const folds = Math.sin(x * 0.077 + 1.12 * Math.cos(z * 0.051)) + Math.sin(z * 0.113 + x * 0.046) * 0.65;
      const grains = 0.17 * Math.cos(x * 0.91 + z * 0.44) * Math.sin(z * 0.95) + 0.34 * Math.sin(z * 0.37 + x * 0.28) * Math.cos(x * 0.42);
      const hillside = 3.4 + 2.9 * folds + grains + (5.5 + 2 * Math.sin(z * 0.24)) * Math.exp(-(Math.max(0, margin - 1) ** 2) / 130);
      const t = T.MathUtils.smoothstep(shore, 0, north ? 34 : 22);
      const raw = shore < 0 ? -1 + Math.max(north ? -9.2 : -3.7, shore * (north ? 0.2 : 0.29)) : mix(-1 + shore * (north ? 0.09 : 0.16), hillside, t);
      return -1 + (raw + 1) * 0.58;
    }
    // The two lake profiles used to switch on one row at z = 0, leaving a cliff
    // across the waist. A shallow shelf there keeps the granite on its flat grain.
    const shelfSpan = 14;
    const shelfNorth = edges(shelfSpan), shelfSouth = edges(-shelfSpan);
    function landform(x, z, bounds) {
      const natural = shoreHeight(x, z, bounds, z >= 0);
      const absX = Math.abs(x), absZ = Math.abs(z);
      if (absZ >= shelfSpan || absX >= 48) return natural;
      const yN = shoreHeight(x, shelfSpan, shelfNorth, true);
      const yS = shoreHeight(x, -shelfSpan, shelfSouth, false);
      const u = T.MathUtils.smoothstep(z, -shelfSpan, shelfSpan);
      const shelf = mix(yS, yN, u);
      const reach = 1 - T.MathUtils.smoothstep(absX, 28, 48);
      const mid = 1 - T.MathUtils.smoothstep(absZ, shelfSpan - 6, shelfSpan);
      return mix(natural, shelf, reach * mid);
    }
    const pads = SITES.filter(([, , id]) => id !== 7).map(([sx, sz, id]) => ({
      sx, sz, y: landform(sx, sz, edges(sz)), core: id === 11 ? 42 : 11, reach: id === 11 ? 64 : 24
    }));
    function settle(x, z, y) {
      let best = 0, target = y;
      for (const {sx, sz, core, reach, y: padY} of pads) {
        const dx = x - sx, dz = z - sz;
        if (Math.abs(dx) >= reach || Math.abs(dz) >= reach) continue;
        const d = Math.hypot(dx, dz);
        if (d >= reach) continue;
        const w = d <= core ? 1 : 1 - smooth(core, reach, d);
        if (w > best) { best = w; target = padY; }
      }
      return best ? mix(y, target, best * 0.84) : y;
    }
    const bounds = [], stride = cols + 1, heights = new Float32Array((rows + 1) * stride);
    const verts = [], indices = [], uv = [];
    for (let row = 0; row <= rows; row++) {
      const z = zMin + row * rowH, e = edges(z);
      bounds.push(e);
      for (let col = 0; col <= cols; col++) {
        const x = mix(e[0], e[1], col / cols), i = row * stride + col;
        const settled = settle(x, z, landform(x, z, e));
        // Keep the shoreline and dry ground; deepen the final bed below the surface.
        heights[i] = settled < waterLevel ? waterLevel + (settled - waterLevel) * LAKE_DEPTH_SCALE : settled;
        verts.push(x * LAND, heights[i], z * LAND);
        uv.push(x * 0.2, z * 0.2);
        if (row < rows && col < cols) indices.push(i, i + stride, i + 1, i + stride, i + stride + 1, i + 1);
      }
    }
    function makeGeometry(v, idx, tex, colors) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
      if (tex) g.setAttribute('uv', new T.Float32BufferAttribute(tex, 2));
      if (colors) g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      return g;
    }
    function localOf(x, z) { return [(x - EIGHT.x) / LAND, (z - EIGHT.z) / LAND]; }
    function contains(x, z) {
      const [lx, lz] = localOf(x, z);
      if (lz < zMin || lz > zMax) return false;
      const e = edges(lz);
      return lx >= e[0] && lx <= e[1];
    }
    function surfaceLocal(x, z, normal) {
      if (normal) normal.set(0, 1, 0);
      const row = clamp(Math.floor((z - zMin) / rowH), 0, rows - 1);
      const f = (z - zMin) / rowH - row;
      const e = bounds[row], next = bounds[row + 1];
      const left = mix(e[0], next[0], f), right = mix(e[1], next[1], f);
      const col = clamp(Math.floor((x - left) / (right - left) * cols), 0, cols - 1);
      const w = (e[1] - e[0]) / cols, v = (next[1] - next[0]) / cols;
      const x0 = e[0] + col * w, x1 = next[0] + col * v;
      const a = row * stride + col, b = a + stride, d = a + 1, c = b + 1;
      const diagonal = mix(x0 + w, x1, f);
      let gradX, gradZ, y;
      if (x <= diagonal) {
        gradX = (heights[d] - heights[a]) / w;
        gradZ = (heights[b] - heights[a] - gradX * (x1 - x0)) / rowH;
        y = heights[a] + (x - x0) * gradX + f * rowH * gradZ;
      } else {
        gradX = (heights[c] - heights[b]) / v;
        gradZ = (heights[c] - heights[d] - gradX * (x1 + v - x0 - w)) / rowH;
        y = heights[c] + (x - x1 - v) * gradX + (f - 1) * rowH * gradZ;
      }
      if (normal) normal.set(-gradX / LAND, 1, -gradZ / LAND).normalize();
      return y;
    }
    function sample(x, z, normal) {
      if (!contains(x, z)) {
        if (normal) normal.set(0, 1, 0);
        return -Infinity;
      }
      const [lx, lz] = localOf(x, z);
      return surfaceLocal(lx, lz, normal);
    }

    const landMat = surfaceMat.clone();
    landMat.vertexColors = false;
    const terrain = new T.Mesh(makeGeometry(verts, indices, uv), landMat);
    terrain.name = 'exhibition-ground';
    terrain.receiveShadow = true;
    terrain.renderOrder = 1;

    const rim = [];
    for (let j = 0; j <= rows; j++) rim.push([bounds[j][1], zMin + j * rowH, heights[j * stride + cols]]);
    for (let j = rows; j >= 0; j--) rim.push([bounds[j][0], zMin + j * rowH, heights[j * stride]]);
    const rimArc = new Float32Array(rim.length);
    for (let j = 1; j < rim.length; j++) {
      const a = rim[j - 1], b = rim[j];
      rimArc[j] = rimArc[j - 1] + Math.hypot((b[0] - a[0]) * LAND, (b[1] - a[1]) * LAND);
    }
    const cv = [], ci = [], cc = [], cu = [];
    const tiers = [0, 2.5, 9, 21, 39, 66, 93];
    const shades = ['#9b9a93', '#898d88', '#7d807d', '#68746e', '#66716e', '#83938c', '#9daca7'];
    for (let k = 0; k < tiers.length; k++) {
      for (let j = 0; j < rim.length; j++) {
        const [x, z, y] = rim[j], a = Math.atan2(z / 137, x / 84), depth = tiers[k];
        const flute = Math.sin(a * 43 + 1.8 * Math.sin(a * 17)) + 0.52 * Math.sin(91 * a + 0.8 * k);
        const pinch = k === 0 ? 1 : 1 - 0.0021 * depth + 0.034 * flute * (1 - Math.exp(-k));
        const drop = depth * (1 + 0.085 * Math.sin(a * 19) + 0.045 * flute);
        cv.push(x * pinch * LAND, y - drop, z * pinch * LAND);
        cu.push(rimArc[j] * 1.05, drop * 1.05);
        const color = new T.Color(shades[k]).multiplyScalar(1 + 0.08 * flute);
        cc.push(color.r, color.g, color.b);
        if (k < tiers.length - 1) {
          const i = k * rim.length + j, n = k * rim.length + (j + 1) % rim.length;
          ci.push(i, n, i + rim.length, n, n + rim.length, i + rim.length);
        }
      }
    }
    const baseIndex = cv.length / 3;
    cv.push(0, -102, 0); cu.push(0, 0); cc.push(0.25, 0.30, 0.28);
    for (let j = 0; j < rim.length; j++) ci.push(baseIndex, (tiers.length - 1) * rim.length + j, (tiers.length - 1) * rim.length + (j + 1) % rim.length);
    const cliffMat = new T.MeshStandardMaterial({vertexColors: true, map: granite, roughness: 0.97, side: T.DoubleSide});
    const cliffs = new T.Mesh(makeGeometry(cv, ci, cu, cc), cliffMat);
    cliffs.name = 'island-cliffs';
    cliffs.receiveShadow = true;

    const waterClock = {value: 0};
    const waterUnder = {value: 0};
    const waterMood = {
      color: {value: new T.Color(0x7eb8c6)},
      colorB: {value: new T.Color(0x9ec9cf)},
      colorC: {value: new T.Color(0xb7d4ea)},
      amount: {value: 0},
      centre: {value: new T.Vector2()},
      reach: {value: 0}
    };
    const northCentre = new T.Vector2(EIGHT.x, EIGHT.z + lakes[1].z * LAND);
    const northRadius = {value: lakes[1].r * LAND};
    const waterMat = new T.MeshStandardMaterial({
      color: 0xd7e6ec, roughness: 0.08, metalness: 0.02, envMapIntensity: 0.85,
      transparent: true, opacity: 0.34, depthWrite: false, side: T.DoubleSide,
      forceSinglePass: true
    });
    waterMat.onBeforeCompile = shader => {
      shader.uniforms.tLake = waterClock;
      shader.uniforms.uUnder = waterUnder;
      shader.uniforms.uPigment = waterMood.color;
      shader.uniforms.uPigmentB = waterMood.colorB;
      shader.uniforms.uPigmentC = waterMood.colorC;
      shader.uniforms.uMood = waterMood.amount;
      shader.uniforms.uDyeAt = waterMood.centre;
      shader.uniforms.uDyeReach = waterMood.reach;
      shader.uniforms.uLake = {value: northCentre};
      shader.uniforms.uLakeR = northRadius;
      shader.vertexShader = 'varying vec2 waterXZ;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nwaterXZ=(modelMatrix*vec4(position,1.)).xz;');
      shader.fragmentShader = 'uniform float tLake; uniform float uUnder; uniform vec3 uPigment; uniform vec3 uPigmentB; uniform vec3 uPigmentC; uniform float uMood; uniform vec2 uDyeAt; uniform float uDyeReach; uniform vec2 uLake; uniform float uLakeR; varying vec2 waterXZ;\n' + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 p=waterXZ;
        float ripple=sin(p.y*4.5+.8*sin(p.x*.7+tLake*.35)+tLake*1.2);
        float swell=sin(p.y*1.65+p.x*.68-.6*tLake+.28*sin(p.x*1.5));
        float light=smoothstep(.68,.99,ripple*.65+swell*.35)*(1.-smoothstep(.2,1.7,fwidth(p.y)*4.5));
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.93,.97,.99), light*.7);
        diffuseColor.a=0.22+light*.2;
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.72,.88,.95), uUnder*.55);
        diffuseColor.a=mix(diffuseColor.a, .48, uUnder*.7);
        float lakeMask=1.-smoothstep(uLakeR*.94, uLakeR*1.06, length(waterXZ-uLake));
        // Only the lake that holds colour pays for the ink; clear water skips it entirely.
        if(uMood*lakeMask>0.001){
        float tide=0.5+0.5*sin(p.x*0.16+p.y*0.09-tLake*0.18);
        float tide2=0.5+0.5*sin(p.y*0.055-p.x*0.04+tLake*0.11);
        vec3 wash=mix(uPigment, uPigmentB, tide);
        wash=mix(wash, uPigmentC, tide2*0.65);
        // Ink spreading from the meeting: a wavering front, denser near where it was dropped.
        vec2 fromDrop=waterXZ-uDyeAt;
        float dropDist=length(fromDrop);
        float wobble=sin(fromDrop.x*.55+fromDrop.y*.38+tLake*.23)*.5+sin(fromDrop.y*.61-fromDrop.x*.29-tLake*.31)*.5;
        float reach=max(uDyeReach,.001)*(1.+.12*wobble);
        float spread=1.-smoothstep(reach*.55,reach,dropDist);
        float core=1.-smoothstep(0.,reach*.6,dropDist);
        wash=mix(wash, uPigment, core*.35);
        // Looking straight down the water stays clear; at grazing angles the colour gathers.
        vec3 waterUp=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz);
        float graze=pow(1.-abs(dot(normalize(vViewPosition),waterUp)),1.6);
        float dyeAmount=uMood*lakeMask*spread;
        diffuseColor.rgb=mix(diffuseColor.rgb, wash, dyeAmount*mix(.62,.95,graze));
        diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.95,.98,1.), light*dyeAmount*.35);
        float aboveSkin=dyeAmount*clamp(1.-uUnder,0.,1.);
        diffuseColor.a=mix(diffuseColor.a, mix(.5,.8,graze), aboveSkin*.88);
        }`);
    };
    const waters = lakes.map(lake => {
      const v = [0, waterLevel, lake.z * LAND], idx = [];
      let reach = 0;
      for (let i = 0; i < 180; i++) {
        const a = i * Math.PI / 90, r = (shoreRadius(lake, a) + 0.8) * LAND;
        if (r > reach) reach = r;
        v.push(Math.cos(a) * r, waterLevel, lake.z * LAND + Math.sin(a) * r);
        idx.push(0, (i + 1) % 180 + 1, i + 1);
      }
      const water = new T.Mesh(makeGeometry(v, idx), waterMat);
      water.name = 'clear-lake';
      water.renderOrder = 2;
      water.userData.cx = 0;
      water.userData.cz = lake.z * LAND;
      water.userData.cr = reach;
      return water;
    });

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let row = 0; row <= rows; row += 4) {
      const z = zMin + row * rowH, e = bounds[row];
      for (const x of e) {
        const wx = x * LAND + EIGHT.x, wz = z * LAND + EIGHT.z;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }
    const texW = 384, texH = 512, pad = 3;
    minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
    const sizeX = Math.max(1, maxX - minX), sizeZ = Math.max(1, maxZ - minZ);
    const mask = new Uint8Array(texW * texH * 4);
    for (let j = 0; j < texH; j++) {
      const z = minZ + (j + 0.5) / texH * sizeZ;
      for (let i = 0; i < texW; i++) {
        const x = minX + (i + 0.5) / texW * sizeX;
        const byte = contains(x, z) ? 255 : 0;
        const p = (j * texW + i) * 4;
        mask[p] = mask[p + 1] = mask[p + 2] = byte;
        mask[p + 3] = 255;
      }
    }
    const maskTex = new T.DataTexture(mask, texW, texH, T.RGBAFormat);
    maskTex.colorSpace = T.NoColorSpace;
    maskTex.magFilter = T.LinearFilter;
    maskTex.minFilter = T.LinearFilter;
    maskTex.wrapS = maskTex.wrapT = T.ClampToEdgeWrapping;
    maskTex.generateMipmaps = false;
    maskTex.needsUpdate = true;
    carveUniforms.carveMask.value = maskTex;
    carveUniforms.carveMin.value.set(minX, minZ);
    carveUniforms.carveSize.value.set(sizeX, sizeZ);

    function stood(lx, lz) {
      const y = surfaceLocal(lx, lz);
      const lake = lz < 0 ? lakes[0] : lakes[1];
      if (Math.hypot(lx, lz - lake.z) < 4) return Math.max(y, waterLevel);
      return y;
    }
    const mounts = SITES.map(([lx, lz, id]) => {
      const x = EIGHT.x + lx * LAND, z = EIGHT.z + lz * LAND;
      return {id, x, z, y: stood(lx, lz), yaw: 0};
    });
    EIGHT.mounts = mounts;
    const southLake = mounts.find(mount => mount.id === 3), northLake = mounts.find(mount => mount.id === 7);
    const spawn = {x: (southLake.x + northLake.x) / 2, z: (southLake.z + northLake.z) / 2};

    const group = new T.Group();
    group.name = 'exhibition';
    group.position.set(EIGHT.x, 0, EIGHT.z);
    group.add(terrain, cliffs, ...waters);
    // 김은진: stepping into the south lake sets her pencil droplets floating round you.
    const southZ = lakes[0].z * LAND, southR = lakes[0].r * LAND;
    const dropletLake = root.createDropletLake(T, {
      group, anchorX: EIGHT.x, anchorZ: EIGHT.z,
      lakeZ: southZ, lakeR: southR, waterLevel, depthScale: LAKE_DEPTH_SCALE,
      src: asset ? asset('work-03-droplet-3d.mp4') : './assets/work-03-droplet-3d.mp4',
      bed: (x, z) => surfaceLocal(x / LAND, z / LAND)
    });
    // The ending lake drives the underwater look; this lends it the south lake as well.
    function southUnder(camera) {
      const camDist = Math.hypot(camera.position.x - EIGHT.x, camera.position.z - EIGHT.z - southZ);
      const camInside = 1 - T.MathUtils.smoothstep(camDist, southR * 0.72, southR + 3);
      const camDepth = 1 - T.MathUtils.smoothstep(camera.position.y, waterLevel - 0.85, waterLevel + 0.05);
      return camInside * camDepth * 0.82;
    }
    const endingLake = root.createEndingLake(T, {
      group, asset, waterUnder, waterMood, extraGrade: southUnder,
      anchorX: EIGHT.x, anchorZ: EIGHT.z,
      lakeZ: lakes[1].z * LAND, lakeR: lakes[1].r * LAND, waterLevel, renderer, depthScale: LAKE_DEPTH_SCALE,
      bed: (x, z) => surfaceLocal(x / LAND, z / LAND)
    });
    // Fixed, two-sided text planes, like the floating passage in the reference.
    // Glyphs write depth; transparent pixels do not cover nearer artwork.
    const labels = [];
    // Layout samples. Replace individual entries in workCopy when artist texts arrive.
    const sampleCopy = {
      bio: '일상의 사물과 풍경에 남은 작은 흔적을 관찰합니다. 이미지와 움직임, 소리를 엮어 익숙한 감각을 낯설게 바라보는 작업을 합니다.',
      description: '〈잔물결의 기록〉은 지나간 시간이 사물의 표면에 어떻게 남아 있는지 살펴보는 작업이다. 물 위에 떠 있는 이미지들은 작가가 매일 같은 길을 걸으며 수집한 장면에서 출발한다. 비에 젖은 보도블록, 창문에 겹쳐진 나뭇가지, 누군가 놓고 간 컵처럼 쉽게 지나칠 수 있는 풍경을 천천히 바라보고, 그 안의 선과 색을 분리해 새로운 움직임으로 연결했다. 관람자가 가까이 다가가면 멈춰 있던 장면에 작은 변화가 생긴다. 이미지는 흐려지거나 서로 포개지고, 짧은 소리는 물결처럼 번졌다가 사라진다. 같은 위치로 돌아와도 이전과 똑같은 장면을 만날 수는 없다. 이 작업에서 물은 이미지를 담는 배경이자 기억이 변하는 속도를 보여주는 표면이다. 관람자는 정해진 순서 없이 공간을 걸으며 자신이 머문 시간만큼 서로 다른 풍경을 만나게 된다. 잠시 멈춰 서거나 방향을 바꾸는 사소한 선택도 작품의 일부가 된다. 그렇게 모인 움직임은 기록으로 고정되지 않은 채, 다음 관람자가 들어올 때까지 조용히 이어진다.'
    };
    // Example: 4: {bio: '작가 소개', description: '작품 설명'} (80 / 500 characters including spaces).
    const workCopy = {
      // 박주찬 〈풀어 읽기 Unravel〉 — assets/박주찬/작품정보.txt
      4: {
        bio: '한글의 짜임을 규칙과 코드로 다시 짜며, 글자가 읽히는 조건을 실험하는 디자이너입니다.',
        description: '「풀어 읽기 Unravel」은 한글 낱말을 3×3 큐브의 여섯 면에 새긴 뒤, 큐브를 돌려 암호화하고 다시 읽어 내는 해독 놀이입니다. 관람자가 글자 수를 골라 낱말을 뽑으면 글자는 가려지고, 숨겨진 열쇠만큼 줄이 돌아가 암호문이 됩니다. 암호화가 시작되면 큐브는 상하좌우로 끊임없이 구르며 섞이지만, 조각은 하나도 사라지지 않고 자리와 방향만 바뀝니다. 관람자는 흩어진 획을 보고 원래 글자를 짐작해 적고, 틀리면 자리마다 초성 · 중성 · 종성 중 무엇이 맞았는지 알려 줍니다. 맞히면 열쇠를 거꾸로 돌려 평문이 돌아옵니다. 네모 틀은 그대로 두고 틀 안의 질서만 다시 짜는 회전은 읽기를 지우지 않고 잠시 접어 둡니다. 글자가 어디까지 흐트러져도 읽히는지, 우리는 무엇을 보고 글자를 알아보는지를 묻는 작업입니다.'
      },
      5: {
        bio: '일상에 작은 즐거움을 주는 커피의 다양한 맛과 경험을 작품으로 표현하고, 그 매력을 더 많은 사람들과 함께 나누고자 한다.',
        description: '〈커피의 흔적〉은 무심코 지나치기 쉬운 한 잔의 경험을 시각적 흔적으로 남기는 작품이다. 커피는 겉으로 비슷한 갈색을 띠지만, 한 잔마다 서로 다른 맛과 경험을 담고 있다. 커피를 둘러싼 공간, 맛, 온도, 바디감 등의 경험은 색과 번짐, 크기가 각기 다른 커피링으로 표현된다. 이 작품을 통해 참여자들이 주변의 분위기와 커피의 다채로운 맛에 집중하고, 한 잔을 바라보는 시각과 경험이 더욱 풍부해지기를 바란다.'
      },
      // 이시은 〈Paint by Numbers〉 — assets/이시은/이시은_작업관련 내용.docx
      6: {
        bio: '이시은은 충분히 발달한 기술이 마법처럼 보이는 순간, 그 이면에서 흐려지는 인간의 위치에 주목한다.',
        description: '〈Paint by Numbers〉는 길찾기 앱의 경로 안내 데이터를 네모로직 형식으로 시각화한 작업이다. 목적지는 사용자가 입력하지만 경로는 시스템이 계산하고, 사람은 그 안내에 따라 움직인다. 작업은 이 관계를 숫자가 그림을 결정하는 네모로직의 구조로 옮긴다. 안내 문장은 거리에 따라 칸으로 변환되며, 각 칸의 모양은 마지막 명령 이후 경과한 시간으로 정해진다. 칸은 순서대로 놓이는데, 명령 직후의 칸은 바로 옆에, 경과 시간이 긴 칸은 더 멀리 놓인다. 그 결과 안내가 잦은 구간은 밀집되고, 안내가 없는 구간은 흩어진다. 배치는 경로 데이터에 의해 결정되므로, 같은 경로는 항상 같은 이미지를 만든다.'
      },
      // 박동원 〈소리 매듭〉 — assets/박동원/작품정보.txt
      10: {
        bio: '이것저것 찔러보는 것을 좋아하는 미디어작가. 음악 교육은 받아본 적 없지만 특이한 음을 만드는 데 관심을 갖고 있다.',
        description: '신디사이저는 사용자가 원하는 소리를 만드는 전자 음악도구이다. 조작은 대부분 화면이나 기계 위의 숫자와 눈금을 조절하는 방식으로 이루어지는데, 이러한 구조는 전문가에게는 정밀한 통제 수단이 되지만, 비전문가에게는 사운드 제작의 장벽으로 작용한다. 비전문가는 ‘따뜻한 소리’, ‘거친 소리’처럼 사운드를 감각의 말로 떠올리지만, 숫자와 눈금 중심의 인터페이스는 그 감각을 표현하기 위해 어느 파라미터를 움직여야 하는지 직관적으로 보여주지 않는다. 따라서, 누구나가 직관적으로 소리를 이해하고 조작할 수 있도록 재생되는 소리의 성질과 재질과 굵기, 투명도를 지닌 비주얼라이저를 제안하고자 한다.'
      }
    };
    // 작가 이름과 작품명: 라벨 가운데 열(작가 소개) 맨 위에 굵게 표시합니다.
    // 정보를 받지 못한 번호는 비워 두면 이름 없이 소개만 나옵니다.
    const workCredit = {
      2: {artist: '권지영', title: '그날의 일몰'},
      3: {artist: '김은진', title: '물방울: The Captured Moment'},
      4: {artist: '박주찬', title: '풀어 읽기 (Unravel)'},
      5: {artist: '손예서', title: '커피의 흔적'},
      6: {artist: '이시은', title: 'Paint by Numbers'},
      10: {artist: '박동원', title: '소리 매듭'},
      12: {artist: '조한진', title: 'RhythmicVisual v12-lite'}
    };
    // Mirrors js/previews/stage.js: where each work's plate (and anything beside it) ends on the right,
    // relative to its site, in world units.
    const LABEL_GAP = 0.6;
    function artworkRight(id, afloat) {
      const entry = root.StudioPreview?.MEDIA?.[id];
      const media = !!(entry && (entry.poster || entry.video));
      const centre = afloat ? 0 : -1.55;
      const piece = entry?.piece;
      const pieceRight = piece ? centre + (piece.at?.[0] ?? 3) + (piece.size || 1.5) / 2 : -Infinity;
      // Allow room for the corners of a freestanding cube as it turns.
      if (piece && !media) return centre + (piece.at?.[0] ?? 3) + (piece.size || 1.5) * Math.sqrt(3) / 2;
      if (!media && (id - 1) % 3 === 2) return centre + 0.31;
      const width = entry?.width || 5.68;
      const height = width / (entry?.aspect || 1.42 / 1.02);
      let right = centre + width / 2;
      if (entry?.overlay) {
        const base = entry.overlay.square === false ? width : Math.min(width, height);
        right = Math.max(right, centre + base * (entry.overlay.scale ?? 1) / 2);
      }
      return Math.max(right, pieceRight);
    }
    const labelReady = Promise.all([
      document.fonts.load('500 28px Pretendard'),
      document.fonts.load('700 34px Pretendard'),
      document.fonts.load('700 72px Pretendard')
    ]);
    loader.manager.itemStart('studio-label-font');
    labelReady.catch(() => {}).then(() => {
      // Reuse identical copy textures across labels; the sample text is drawn only once.
      const textTextures = new Map();
      const pad = 8, bodySize = 28, lineHeight = 48;
      function textBlock(text, width, size = bodySize, weight = 500) {
        const key = JSON.stringify([text, width, size, weight]);
        if (textTextures.has(key)) return textTextures.get(key);
        const sheet = document.createElement('canvas');
        const ink = sheet.getContext('2d');
        const font = weight + ' ' + size + 'px Pretendard';
        ink.font = font;
        const lines = [];
        for (const paragraph of text.split('\n')) {
          let line = '';
          for (const word of paragraph.trim().split(/\s+/)) {
            const candidate = line ? line + ' ' + word : word;
            if (ink.measureText(candidate).width <= width) { line = candidate; continue; }
            if (line) { lines.push(line); line = ''; }
            // Keep ordinary words together; only split a word longer than its column.
            for (const letter of word) {
              if (line && ink.measureText(line + letter).width > width) { lines.push(line); line = ''; }
              line += letter;
            }
          }
          lines.push(line);
        }
        const metrics = ink.measureText(/^\d+$/.test(text) ? text : '가나다');
        const ascent = Math.ceil(metrics.actualBoundingBoxAscent || size * .8);
        const descent = Math.ceil(metrics.actualBoundingBoxDescent || size * .15);
        const contentHeight = ascent + descent + (lines.length - 1) * lineHeight;
        sheet.width = width + pad * 2;
        sheet.height = contentHeight + pad * 2;
        ink.font = font; ink.fillStyle = '#000'; ink.textAlign = 'left'; ink.textBaseline = 'alphabetic';
        lines.forEach((line, row) => ink.fillText(line, pad, pad + ascent + row * lineHeight));
        const texture = new T.CanvasTexture(sheet);
        texture.colorSpace = T.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        const block = {texture, width: sheet.width, height: sheet.height, contentHeight};
        textTextures.set(key, block);
        return block;
      }
      SITES.forEach(([lx, lz, id]) => {
        const copy = workCopy[id] || sampleCopy;
        const credit = workCredit[id];
        const columns = [
          {x: 0, y: 0, block: textBlock(String(id), 104, 72, 700)},
          {x: 530, y: 0, block: textBlock(copy.description, 600)}
        ];
        // Artist name, then the title in 〈〉, above the bio in the middle column.
        let bioTop = 0;
        if (credit) {
          const heading = textBlock(credit.artist + '\n〈' + credit.title + '〉', 316, 34, 700);
          columns.push({x: 132, y: 0, block: heading});
          bioTop = heading.contentHeight + 30;
        }
        columns.push({x: 132, y: bioTop, block: textBlock(copy.bio, 316)});
        // Keep the original Korean glyph size in world units, including work 1's scale.
        const pixelsPerUnit = id === 1 ? 325 : 240;
        const label = new T.Group();
        label.name = 'work-label-' + id;
        label.rotation.y = 0.20;
        const front = new T.Group(), back = new T.Group();
        back.rotation.y = Math.PI;
        // Mirror the complete layout on the back so number → bio → description still reads left to right.
        const layoutWidth = 1130 / pixelsPerUnit;
        back.position.x = layoutWidth;
        for (const {x, y, block} of columns) {
          const material = new T.MeshBasicMaterial({map: block.texture, transparent: true, alphaTest: .08,
            depthTest: true, depthWrite: true, fog: false, toneMapped: false, side: T.FrontSide});
          const shape = new T.PlaneGeometry(block.width / pixelsPerUnit, block.height / pixelsPerUnit);
          for (const side of [front, back]) {
            const plane = new T.Mesh(shape, material);
            plane.position.set((x + block.width / 2 - pad) / pixelsPerUnit, (pad - y - block.height / 2) / pixelsPerUnit, 0);
            plane.userData.preview = id;
            side.add(plane);
          }
        }
        label.add(front, back);
        const lake = lz < 0 ? lakes[0] : lakes[1];
        const afloat = Math.hypot(lx, lz - lake.z) < 4;
        const entry = root.StudioPreview?.MEDIA?.[id];
        const standalone = entry?.piece && !entry.poster && !entry.video ? entry.piece : null;
        // Start the text past the artwork's right edge so the plate,
        // overlay and side piece never overlap the label.
        const clear = artworkRight(id, afloat) + LABEL_GAP;
        const labelX = standalone ? clear : Math.max(afloat ? 0 : 2.4, clear);
        const labelZ = standalone ? (standalone.at?.[2] ?? 0.4) + (afloat ? 0 : 0.15) : afloat ? 0 : 0.1;
        const x = lx * LAND + (id === 11 ? 8.4 : labelX);
        const z = lz * LAND + (id === 11 ? -0.4 : labelZ);
        const lift = entry?.labelLift;
        const textHeight = Math.max(...columns.map(column => column.y + column.block.contentHeight)) / pixelsPerUnit;
        let floor = stood(lx, lz);
        for (let i = 0; i <= 8; i++) {
          const span = layoutWidth * i / 8;
          const y = surfaceLocal((x + span * Math.cos(.20)) / LAND, (z - span * Math.sin(.20)) / LAND);
          if (Number.isFinite(y)) floor = Math.max(floor, y);
        }
        const top = Math.max(stood(lx, lz) + (lift ?? (id === 11 ? 1.9 : afloat ? 2.15 : 2.45)), floor + textHeight + .55);
        label.position.set(x, top, z);
        labels.push(label); group.add(label);
      });
    }).finally(() => loader.manager.itemEnd('studio-label-font'));

    function waterAt(x, z, bodyY) {
      if (bodyY > waterLevel + 0.35) return null;
      const [lx, lz] = localOf(x, z);
      return lakes.find(lake => Math.hypot(lx, lz - lake.z) < shoreRadius(lake, Math.atan2(lz - lake.z, lx))) || null;
    }
    function waterExitPoint(x, z, bodyY) {
      const lake = waterAt(x, z, bodyY);
      if (!lake) return null;
      const [lx, lz] = localOf(x, z);
      const startAngle = Math.atan2(lz - lake.z, lx);
      let best = null, bestDistance = Infinity;
      for (let i = 0; i < 32; i++) {
        const angle = startAngle + i * Math.PI / 16;
        for (const margin of [6, 10, 16]) {
          const radius = shoreRadius(lake, angle) + margin;
          const wx = EIGHT.x + Math.cos(angle) * radius * LAND;
          const wz = EIGHT.z + (lake.z + Math.sin(angle) * radius) * LAND;
          const y = sample(wx, wz);
          const distance = Math.hypot(wx - x, wz - z);
          if (Number.isFinite(y) && y > waterLevel + 0.25 && distance < bestDistance) {
            best = {x:wx, y, z:wz, waterLevel}; bestDistance = distance;
          }
        }
      }
      return best;
    }

    const mapSites = SITES.map(([lx, lz, id]) => ({id, x: lx, z: lz}));
    const map = buildMap({
      localOf,
      worldOf: (lx, lz) => [EIGHT.x + lx * LAND, EIGHT.z + lz * LAND],
      zMin,
      zMax,
      edges,
      lakes,
      shoreRadius,
      sites: mapSites
    });
    map.panel.inert = true;
    map.panel.setAttribute('aria-hidden', 'true');
    let pinned = false, pointerInside = false, pointerDown = false, focused = false;
    let introUntil = 0, idleUntil = 0, open = false, lastDraw = -Infinity, skipPaint = true;
    let wasEngaged = false, moving = false, onLand = false;
    const holdMs = 5000;
    const latest = {x: 0, z: 0, dirX: 0, dirZ: -1};
    const heading = new T.Vector3();

    function stayOpen(now) {
      return pinned || pointerInside || pointerDown || focused || moving || now < introUntil || now < idleUntil;
    }
    function setOpen(next, now) {
      if (open === next) {
        if (next) map.paint(latest, onLand, true);
        return;
      }
      open = next;
      map.panel.classList.toggle('is-open', open);
      map.panel.inert = !open;
      map.panel.setAttribute('aria-hidden', open ? 'false' : 'true');
      map.root.classList.toggle('is-open', open);
      map.openBtn.inert = open;
      map.openBtn.tabIndex = open ? -1 : 0;
      map.openBtn.setAttribute('aria-hidden', open ? 'true' : 'false');
      map.openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        skipPaint = false;
        map.paint(latest, onLand, true);
        lastDraw = now;
      }
    }
    function paintIfDue(now, force) {
      if (!open) return;
      if (skipPaint && !force) return;
      if (!force && now - lastDraw < 80) return;
      lastDraw = now;
      skipPaint = false;
      const t = coverage(latest.x, latest.z);
      if (onLand) { if (t < 0.2) onLand = false; }
      else if (t > 0.62) onLand = true;
      map.paint(latest, onLand, false);
    }

    map.panel.addEventListener('pointerenter', () => { pointerInside = true; });
    map.panel.addEventListener('pointerleave', () => {
      pointerInside = false;
      idleUntil = performance.now() + 3000;
    });
    map.panel.addEventListener('pointerdown', () => { pointerDown = true; });
    map.panel.addEventListener('pointerup', () => {
      pointerDown = false;
      if (!pointerInside) idleUntil = performance.now() + 3000;
    });
    map.panel.addEventListener('pointercancel', () => { pointerDown = false; });
    map.panel.addEventListener('focusin', () => { focused = true; });
    map.panel.addEventListener('focusout', event => {
      if (map.panel.contains(event.relatedTarget)) return;
      focused = false;
      idleUntil = performance.now() + 3000;
    });
    map.pin.addEventListener('click', () => togglePin());
    map.openBtn.addEventListener('click', () => {
      const now = performance.now();
      idleUntil = now + 3000;
      setOpen(true, now);
      requestAnimationFrame(() => { if (open) map.pin.focus(); });
    });

    function togglePin() {
      pinned = !pinned;
      map.pin.setAttribute('aria-pressed', String(pinned));
      const now = performance.now();
      if (pinned) setOpen(true, now);
      else idleUntil = now + 3000;
    }

    root.STUDIO_EXHIBITION = {eight: EIGHT, mounts};

    return {
      group,
      labels,
      waterAt,
      waterExitPoint,
      pause() { endingLake.pause?.(); dropletLake.pause?.(); },
      eight: EIGHT,
      mounts,
      spawn,
      sample,
      contains,
      interior() { return 0; },
      constrain() {},
      armIntro(now) {
        introUntil = now + 6000;
        setOpen(true, now);
      },
      togglePin,
      sync(now, x, z, bodyY, camera, engaged, hidden) {
        waterClock.value = now * 0.001;
        const eye = Math.abs(camera.position.y - waterLevel);
        for (const water of waters) {
          const band = water.userData.grazing ? 0.22 : 0.12;
          const dx = camera.position.x - group.position.x - water.userData.cx;
          const dz = camera.position.z - group.position.z - water.userData.cz;
          const over = dx * dx + dz * dz < (water.userData.cr + 0.8) * (water.userData.cr + 0.8);
          water.userData.grazing = eye < band && over;
          water.visible = !water.userData.grazing;
        }
        if (hidden) { endingLake.pause?.(); dropletLake.pause?.(); return; }
        endingLake.update(now * 0.001, x, z, bodyY, camera);
        dropletLake.update(now * 0.001, x, z, bodyY, camera);
        latest.x = x;
        latest.z = z;
        camera.getWorldDirection(heading);
        latest.dirX = heading.x;
        latest.dirZ = heading.z;
        if (engaged && !wasEngaged) idleUntil = 0;
        if (!engaged && wasEngaged) idleUntil = now + holdMs;
        moving = engaged;
        wasEngaged = engaged;
        if (moving) setOpen(true, now);
        else if (open && !stayOpen(now)) setOpen(false, now);
        if (hidden) { skipPaint = true; return; }
        paintIfDue(now, false);
      }
    };
  }

  function traceContours(sample, anchorX, anchorZ, half, step, interval) {
    const n = Math.round(half * 2 / step);
    const hs = new Float32Array((n + 1) * (n + 1));
    let lo = Infinity, hi = -Infinity;
    const at = (i, j) => hs[j * (n + 1) + i];
    for (let j = 0; j <= n; j++) {
      const z = anchorZ - half + j * step;
      for (let i = 0; i <= n; i++) {
        const h = sample(anchorX - half + i * step, z);
        hs[j * (n + 1) + i] = h;
        if (!Number.isFinite(h)) continue;
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    }
    if (!(hi > lo)) return [];
    const levels = [];
    for (let level = Math.ceil(lo / interval) * interval; level < hi; level += interval) levels.push(+level.toFixed(4));
    const edgePoint = (x0, z0, edge, t) => {
      if (edge === 0) return [x0 + t * step, z0];
      if (edge === 1) return [x0 + step, z0 + t * step];
      if (edge === 2) return [x0 + t * step, z0 + step];
      return [x0, z0 + t * step];
    };
    const cross = (h0, h1, level) => {
      const d = h1 - h0;
      return Math.abs(d) < 1e-6 ? 0.5 : (level - h0) / d;
    };
    const lines = [];
    for (const level of levels) {
      const segs = [];
      for (let j = 0; j < n; j++) {
        const z0 = -half + j * step;
        for (let i = 0; i < n; i++) {
          const x0 = -half + i * step;
          const hbl = at(i, j), hbr = at(i + 1, j), htr = at(i + 1, j + 1), htl = at(i, j + 1);
          if (!Number.isFinite(hbl + hbr + htr + htl)) continue;
          let code = 0;
          if (hbl >= level) code |= 1;
          if (hbr >= level) code |= 2;
          if (htr >= level) code |= 4;
          if (htl >= level) code |= 8;
          if (code === 0 || code === 15) continue;
          const pt = (edge, t) => edgePoint(x0, z0, edge, t);
          const bottom = pt(0, cross(hbl, hbr, level));
          const right = pt(1, cross(hbr, htr, level));
          const top = pt(2, cross(htl, htr, level));
          const left = pt(3, cross(hbl, htl, level));
          const link = (a, b) => segs.push([a, b]);
          if (code === 1) link(left, bottom);
          else if (code === 2) link(bottom, right);
          else if (code === 3) link(left, right);
          else if (code === 4) link(right, top);
          else if (code === 5) {
            const mid = (hbl + hbr + htr + htl) / 4;
            if (mid >= level) { link(left, bottom); link(right, top); }
            else { link(left, top); link(bottom, right); }
          } else if (code === 6) link(bottom, top);
          else if (code === 7) link(left, top);
          else if (code === 8) link(top, left);
          else if (code === 9) link(bottom, top);
          else if (code === 10) {
            const mid = (hbl + hbr + htr + htl) / 4;
            if (mid >= level) { link(bottom, right); link(top, left); }
            else { link(bottom, left); link(right, top); }
          } else if (code === 11) link(top, right);
          else if (code === 12) link(right, left);
          else if (code === 13) link(right, bottom);
          else if (code === 14) link(bottom, left);
        }
      }
      const key = p => p[0].toFixed(3) + ',' + p[1].toFixed(3);
      const adj = new Map();
      const ek = (a, b) => {
        const ka = key(a), kb = key(b);
        return ka < kb ? ka + '|' + kb : kb + '|' + ka;
      };
      for (const [a, b] of segs) {
        for (const [p, q] of [[a, b], [b, a]]) {
          const k = key(p);
          if (!adj.has(k)) adj.set(k, []);
          adj.get(k).push(q);
        }
      }
      const used = new Set();
      const walk = (from, to) => {
        const pts = [from, to];
        used.add(ek(from, to));
        let cur = to;
        for (let guard = 0; guard < segs.length + 2; guard++) {
          const nbrs = adj.get(key(cur)) || [];
          let nxt = null;
          for (const n of nbrs) if (!used.has(ek(cur, n))) { nxt = n; break; }
          if (!nxt) break;
          used.add(ek(cur, nxt));
          pts.push(nxt);
          cur = nxt;
          if (key(cur) === key(from)) break;
        }
        return pts;
      };
      for (const [a, b] of segs) {
        if (used.has(ek(a, b))) continue;
        let pts = walk(a, b);
        const nbrs = adj.get(key(a)) || [];
        let back = null;
        for (const n of nbrs) if (!used.has(ek(a, n))) { back = n; break; }
        if (back) {
          const tail = walk(a, back).slice(1);
          pts = tail.reverse().concat(pts);
        }
        if (pts.length < 4) continue;
        const closed = key(pts[0]) === key(pts[pts.length - 1]);
        if (closed) pts = pts.slice(0, -1);
        const smooth = [];
        const count = pts.length;
        const limit = closed ? count : count - 1;
        if (!closed) smooth.push(pts[0]);
        for (let i = 0; i < limit; i++) {
          const p = pts[i], q = pts[(i + 1) % count];
          smooth.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25]);
          smooth.push([p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]);
        }
        if (!closed) smooth.push(pts[count - 1]);
        let d = '';
        for (let i = 0; i < smooth.length; i++) {
          d += (i ? 'L' : 'M') + smooth[i][0].toFixed(2) + ' ' + smooth[i][1].toFixed(2);
        }
        if (closed) d += 'Z';
        lines.push({d, index: Math.round(level / interval) % 4 === 0});
      }
    }
    return lines;
  }

  function buildMap(opts) {
    const panel = document.querySelector('#atlas-panel');
    const svg = document.querySelector('#atlas-svg');
    const rootEl = document.querySelector('#atlas');
    const pin = document.querySelector('#atlas-pin');
    const openBtn = document.querySelector('#atlas-open');
    const NS = 'http://www.w3.org/2000/svg';
    const view = 180;
    const baseExtent = 151;
    const el = (name, attrs, parent) => {
      const node = document.createElementNS(NS, name);
      for (const key of Object.keys(attrs)) node.setAttribute(key, attrs[key]);
      if (parent) parent.appendChild(node);
      return node;
    };
    const pathOf = arr => 'M' + arr.map(pt => pt.map(n => n.toFixed(2)).join(',')).join('L') + 'Z';

    // The island is printed as one ink stamp; the lakes and the numbers are knocked out of it.
    // FIT is how much of the 180-unit frame the island may take, leaving a margin all round.
    const FIT = 148;
    svg.replaceChildren();
    const defs = el('defs', {}, svg);
    const lift = el('filter', {id: 'atlas-lift', x: '-10%', y: '-10%', width: '120%', height: '120%'}, defs);
    el('feDropShadow', {dx: '0', dy: '3', stdDeviation: '4', 'flood-color': '#1b262a', 'flood-opacity': '.25'}, lift);
    const layer = el('g', {class: 'map-layer'}, svg);
    const group = el('g', {}, layer);
    const base = el('g', {filter: 'url(#atlas-lift)'}, group);
    const contour = [];
    for (let z = opts.zMin; z <= opts.zMax; z += 1) {
      const e = opts.edges(z);
      contour.push([e[1], z]);
    }
    for (let z = opts.zMax; z >= opts.zMin; z -= 1) {
      const e = opts.edges(z);
      contour.push([e[0], z]);
    }
    el('path', {class: 'island', d: pathOf(contour)}, base);
    for (const lake of opts.lakes) {
      const ring = [];
      for (let i = 0; i < 96; i++) {
        const a = i * Math.PI / 48, r = opts.shoreRadius(lake, a);
        ring.push([r * Math.cos(a), lake.z + r * Math.sin(a)]);
      }
      el('path', {class: 'lake', d: pathOf(ring)}, base);
      el('path', {class: 'lake-edge', d: pathOf(ring)}, group);
    }

    // Numbers sit in the ink, so a number close to the shore or a lake is nudged inward
    // until its whole box (plus a little air) lies on land. Numbers in a lake stay put.
    const inLake = (x, z, pad) => opts.lakes.some(lake =>
      Math.hypot(x, z - lake.z) < opts.shoreRadius(lake, Math.atan2(z - lake.z, x)) + pad);
    const onLand = (x, z) => {
      if (z <= opts.zMin || z >= opts.zMax) return false;
      const e = opts.edges(z);
      return x > e[0] && x < e[1];
    };
    function labelSpot(site) {
      if (inLake(site.x, site.z, 0)) return {x: site.x, z: site.z, lake: true};
      // Half the number's box in island units, with generous air so it never hugs the shore.
      const halfW = site.id >= 10 ? 16 : 12, halfH = 13;
      const probes = [[-halfW, -halfH], [halfW, -halfH], [-halfW, halfH], [halfW, halfH], [0, -halfH], [0, halfH], [-halfW, 0], [halfW, 0]];
      const toward = {x: 0, z: Math.max(-108, Math.min(112, site.z))};
      let x = site.x, z = site.z;
      for (let step = 0; step < 60; step++) {
        if (probes.every(([dx, dz]) => onLand(x + dx, z + dz) && !inLake(x + dx, z + dz, 2))) break;
        const dx = toward.x - x, dz = toward.z - z, len = Math.hypot(dx, dz);
        if (len < 1.5) break;
        x += dx / len * 1.5;
        z += dz / len * 1.5;
      }
      return {x, z, lake: false};
    }
    const marks = opts.sites.map(site => {
      const spot = labelSpot(site);
      const g = el('g', {class: spot.lake ? 'stop on-lake' : 'stop', role:'button', tabindex:'0', 'aria-label':site.id + '번 작품으로 날아가기'}, layer);
      const travel = () => { const [x,z] = opts.worldOf(site.x,site.z); root.STUDIO_TRAVEL?.(x,z,site.id); };
      g.addEventListener('click', event => { event.stopPropagation(); travel(); });
      g.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); travel(); } });
      el('circle', {r:'9', fill:'transparent'}, g);
      el('circle', {class: 'near-ring', r: '7'}, g);
      const label = el('text', {class: 'stop-number', y: '2.7'}, g);
      label.textContent = String(site.id);
      return {g, site, spot};
    });
    const player = el('g', {class: 'player'}, layer);
    const cone = el('path', {class: 'player-cone', d: 'M0,0L23.5,-10.6A26,26 0 0 1 23.5,10.6Z'}, player);
    el('circle', {class: 'player-dot', r: '4.6'}, player);
    const eightMark = el('text', {class: 'player-eight', y: '2.2'}, player);
    eightMark.textContent = '8';
    const north = el('g', {class: 'north', transform: 'translate(15 17)'}, svg);
    el('path', {d: 'M0,-7L3,0L0,-2L-3,0Z'}, north);
    el('text', {y: '9'}, north).textContent = 'N';

    let lastScale, lastX, lastY, nearId = 0;
    svg.addEventListener('click', event => {
      const rect = svg.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const scale = lastScale || FIT / (baseExtent * 2);
      const tx = lastX != null ? lastX : 90;
      const ty = lastY != null ? lastY : 90;
      const px = (event.clientX - rect.left) / rect.width * view;
      const py = (event.clientY - rect.top) / rect.height * view;
      const lx = (px - tx) / scale;
      const lz = (py - ty) / scale;
      const [x, z] = opts.worldOf(lx, lz);
      if (typeof root.STUDIO_TRAVEL === 'function') root.STUDIO_TRAVEL(x, z);
    });

    function paint(latest) {
      const [lx, lz] = opts.localOf(latest.x, latest.z);
      const left = Math.min(-baseExtent, lx - baseExtent * .075);
      const right = Math.max(baseExtent, lx + baseExtent * .075);
      const top = Math.min(-baseExtent, lz - baseExtent * .075);
      const bottom = Math.max(baseExtent, lz + baseExtent * .075);
      const scale = FIT / Math.max(right - left, bottom - top);
      const tx = 90 - (left + right) * .5 * scale;
      const ty = 90 - (top + bottom) * .5 * scale;
      if (scale !== lastScale || tx !== lastX || ty !== lastY) {
        group.setAttribute('transform', `translate(${tx} ${ty}) scale(${scale})`);
        for (const mark of marks) {
          mark.g.setAttribute('transform', `translate(${(tx + mark.spot.x * scale).toFixed(2)} ${(ty + mark.spot.z * scale).toFixed(2)})`);
        }
        lastScale = scale; lastX = tx; lastY = ty;
      }
      // The nearest work (when you are close to it) gets a ring and a slightly larger number.
      let near = null, nearDist = 36;
      for (const mark of marks) {
        const d = Math.hypot(mark.site.x - lx, mark.site.z - lz);
        if (d < nearDist) { nearDist = d; near = mark; }
      }
      const id = near ? near.site.id : 0;
      if (id !== nearId) {
        for (const mark of marks) mark.g.classList.toggle('is-near', mark === near);
        nearId = id;
      }
      // Map x is local x and map y is local z, so the walking direction carries straight over.
      const facing = latest.dirX || latest.dirZ ? Math.atan2(latest.dirZ, latest.dirX) * 180 / Math.PI : -90;
      player.setAttribute('transform', `translate(${(tx + lx * scale).toFixed(2)} ${(ty + lz * scale).toFixed(2)})`);
      cone.setAttribute('transform', `rotate(${facing.toFixed(1)})`);
    }
    paint({x: EIGHT.x, z: EIGHT.z});
    return {panel, svg, root: rootEl, pin, openBtn, paint};
  }

  root.createExhibition = createExhibition;
})(window);
