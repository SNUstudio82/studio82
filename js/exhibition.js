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
  // Eleven works, numbered 1–12 with 8 reserved for the visitor.
  const SITES = [[0,-124],[-58,-96],[0,-58],[58,-96],[-40,-14],[40,-14],[0,57],[-66,52],[66,52],[-65,81],[61,91],[-8,128]];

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
      return [-width + wobble * (2.8 * Math.sin(z * 0.065) + 1.1 * Math.cos(z * 0.16)), width + wobble * (3.2 * Math.sin(z * 0.062 - 0.8) + 1.0 * Math.sin(z * 0.18))];
    }
    function shoreRadius(lake, angle) { return lake.r * (1 + 0.018 * Math.sin(3 * angle + 0.5) + 0.014 * Math.cos(5 * angle - 0.3)); }
    function shoreHeight(x, z, bounds, north) {
      const lake = north ? lakes[1] : lakes[0], angle = Math.atan2(z - lake.z, x);
      const shore = Math.hypot(x, z - lake.z) - shoreRadius(lake, angle);
      const margin = Math.min(x - bounds[0], bounds[1] - x, z - zMin, zMax - z);
      const folds = Math.sin(x * 0.077 + 1.12 * Math.cos(z * 0.051)) + Math.sin(z * 0.113 + x * 0.046) * 0.65;
      const grains = 0.17 * Math.cos(x * 0.91 + z * 0.44) * Math.sin(z * 0.95) + 0.34 * Math.sin(z * 0.37 + x * 0.28) * Math.cos(x * 0.42);
      const hillside = 3.4 + 2.9 * folds + grains + (2.4 + 1.1 * Math.sin(z * 0.09)) * Math.exp(-((margin - 15) ** 2) / 280);
      const t = T.MathUtils.smoothstep(shore, 0, north ? 34 : 22);
      const raw = shore < 0 ? -1 + Math.max(north ? -9.2 : -3.7, shore * (north ? 0.2 : 0.29)) : mix(-1 + shore * (north ? 0.09 : 0.16), hillside, t);
      return -1 + (raw + 1) * 0.58;
    }
    // The two lake profiles used to switch on one row at z = 0, leaving a cliff
    // across the waist. A shallow shelf there keeps the granite on its flat grain.
    function landform(x, z, bounds) {
      const natural = shoreHeight(x, z, bounds, z >= 0);
      const span = 14;
      const yN = shoreHeight(x, span, edges(span), true);
      const yS = shoreHeight(x, -span, edges(-span), false);
      const u = T.MathUtils.smoothstep(z, -span, span);
      const shelf = mix(yS, yN, u);
      const reach = 1 - T.MathUtils.smoothstep(Math.abs(x), 28, 48);
      const mid = 1 - T.MathUtils.smoothstep(Math.abs(z), span - 6, span);
      return mix(natural, shelf, reach * mid);
    }
    const pads = SITES.map(([sx, sz]) => ({sx, sz, y: landform(sx, sz, edges(sz))}));
    const padCore = 11, padReach = 24;
    function settle(x, z, y) {
      let best = 0, target = y;
      for (let i = 0; i < pads.length; i++) {
        const core = i === 10 ? 42 : padCore;
        const reach = i === 10 ? 64 : padReach;
        if (i === 6) continue;
        const d = Math.hypot(x - pads[i].sx, z - pads[i].sz);
        if (d >= reach) continue;
        const w = d <= core ? 1 : 1 - smooth(core, reach, d);
        if (w > best) { best = w; target = pads[i].y; }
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
        const margin=Math.min(x-e[0],e[1]-x,z-zMin,zMax-z);
        const coastWidth=19+5*Math.sin(z*.057+x*.023);
        const shoulder=Math.max(0,1-margin/coastWidth);
        // Broad, uneven shoulders descend before the edge; no uniform raised wall.
        const settled = settle(x, z, landform(x, z, e))-(3.6+1.1*Math.sin(z*.073-x*.041))*shoulder*shoulder;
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
    const tiers = [0, 1.2, 3.4, 7.5, 15, 28, 48, 70, 93];
    const shades = ['#a5a59f','#a0a29c','#979c97','#898f89','#7d8781','#6f7d76','#72817b','#889a92','#9daca7'];
    for (let k = 0; k < tiers.length; k++) {
      for (let j = 0; j < rim.length; j++) {
        const [x, z, y] = rim[j], a = Math.atan2(z / 137, x / 84), depth = tiers[k];
        const flute = Math.sin(a * 43 + 1.8 * Math.sin(a * 17)) + 0.52 * Math.sin(91 * a + 0.8 * k);
        const shoulder = .024*Math.sin(Math.min(1,depth/13)*Math.PI);
        const pinch = k === 0 ? 1 : 1 + shoulder - 0.0021 * depth + 0.018 * flute * (1 - Math.exp(-depth/12));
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
      color: 0xa8cde5, roughness: 0.08, metalness: 0.02, envMapIntensity: 0.85,
      transparent: true, opacity: 0.38, depthWrite: false, side: T.DoubleSide,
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
        diffuseColor.a=0.29+light*.18;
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
    const mounts = SITES.map(([lx, lz], index) => {
      const x = EIGHT.x + lx * LAND, z = EIGHT.z + lz * LAND;
      return {id: index + 1, x, z, y: stood(lx, lz), yaw: 0};
    }).filter(mount => mount.id !== 8);
    EIGHT.mounts = mounts;
    const southLake = mounts[2], northLake = mounts[6];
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
    const labels = [], artistMarks=[];
    const readingEye = new T.Vector3();
    const bodySize=28, pixelsPerUnit=240, linkSize=bodySize/pixelsPerUnit;
    const labelReader=root.StudioLabelReader(T,renderer.domElement,pixelsPerUnit);
    // Two solid capsule-shaped links, interlocked in different planes.
    const capsule=new T.Path();capsule.moveTo(.18,-.19);capsule.lineTo(.18,.19);
    capsule.absarc(0,.19,.18,0,Math.PI,false);capsule.lineTo(-.18,-.19);
    capsule.absarc(0,-.19,.18,Math.PI,Math.PI*2,false);
    const ringCurve=new T.CatmullRomCurve3(capsule.getSpacedPoints(64).slice(0,-1).map(p=>new T.Vector3(p.x,p.y,0)),true);
    const linkShape=new T.TubeGeometry(ringCurve,64,.066,10,true);
    const linkMaterial=new T.MeshStandardMaterial({color:0x181818,roughness:.32,metalness:.35,fog:false});
    const chain=new T.Group();
    for(const sign of [-1,1]){
      const ring=new T.Mesh(linkShape,linkMaterial);ring.position.y=sign*.24;ring.rotation.y=sign*Math.PI/3;chain.add(ring);
    }
    chain.rotation.z=-Math.PI/4;chain.updateMatrixWorld(true);
    const chainExtent=new T.Box3().setFromObject(chain).getSize(new T.Vector3());
    chain.scale.setScalar(linkSize/Math.max(chainExtent.x,chainExtent.y));

    // Independent reading positions: upright panels on the inner paths, not at the artwork's outer edge.
    const readingSites={
      1:[-26,-109,.35],2:[-48,-85,1.05],3:[19,-97,2.85],4:[47,-83,-1.1],
      5:[-30,-10,1.55],6:[30,-7,-1.55],7:[3,8,Math.PI],9:[60,37,-1.3],
      10:[-55,80,1.8],11:[24,121,Math.PI/2],12:[-21,117,-.25]
    };
    function readingPlacement(id,width,height){
      const [sx,sz,angle]=readingSites[id];
      const original={x:sx*LAND,z:sz*LAND};
      const distance=Math.max(3,width/(2*Math.tan(Math.PI/8)*1.5),height/(2*Math.tan(Math.PI/8)))*1.28;
      const tower={x:SITES[10][0]*LAND-3.6,z:SITES[10][1]*LAND-2.2};
      const mob={x:SITES[0][0]*LAND,z:SITES[0][1]*LAND};
      const work=root.StudioPreview.describe(mounts.find(m=>m.id===id));
      const [wx,wz]=SITES[id-1];
      const obstacles=[];
      if(id===11)obstacles.push({...tower,hx:10,hz:10});
      else if(![1,3,7].includes(id)){
        const art={x:wx*LAND-1.55,z:wz*LAND+.15,hx:(work.width||5.68)/2,hz:work.spatial ? work.spatial.depth/2 : .2};
        if(work.kind!=='piece')obstacles.push(art);
        if(work.piece){
          const radius=work.piece.size*Math.sqrt(3)/2;
          obstacles.push({x:art.x+work.piece.at[0],z:art.z+work.piece.at[2],hx:radius,hz:radius});
        }
      }
      function clear(px,pz,margin=4){
        if(!contains(EIGHT.x+px,EIGHT.z+pz))return false;
        if(surfaceLocal(px/LAND,pz/LAND)<=waterLevel+.2)return false;
        if(Math.abs(px-tower.x)<10+margin&&Math.abs(pz-tower.z)<10+margin)return false;
        if(Math.abs(px-mob.x)<9+margin&&Math.abs(pz-mob.z)<5+margin)return false;
        const e=edges(pz/LAND);return Math.min(px-e[0]*LAND,e[1]*LAND-px,pz-zMin*LAND,zMax*LAND-pz)>margin;
      }
      let best=null,bestCost=Infinity;
      function consider(cx,cz,yaw){
        const nx=Math.sin(yaw),nz=Math.cos(yaw),tx=nz,tz=-nx;
        // Opaque artwork should not form a dark patch directly behind the writing.
        for(const obstacle of obstacles){
          const ox=obstacle.x-cx,oz=obstacle.z-cz;
          const depth=distance-ox*nx-oz*nz;
          const depthRadius=Math.abs(nx)*obstacle.hx+Math.abs(nz)*obstacle.hz;
          const side=ox*tx+oz*tz,sideRadius=Math.abs(tx)*obstacle.hx+Math.abs(tz)*obstacle.hz;
          if(depth+depthRadius>0&&Math.abs(side)-sideRadius<(depth+depthRadius)*width/(2*distance)+.35)return;
        }
        // Check the text span and the real framing distance, rather than a fixed 9-unit corridor.
        for(const d of [0,distance*.5,distance])for(const side of [-1,-.5,0,.5,1]){
          const span=d===0?width/2:.8;
          if(!clear(cx+nx*d+tx*side*span,cz+nz*d+tz*side*span))return;
        }
        const cost=(cx-original.x)**2+(cz-original.z)**2+4*(yaw-angle)**2;
        if(cost<bestCost){best={x:cx-tx*width/2,z:cz-tz*width/2,yaw,clear:true};bestCost=cost;}
      }
      for(const turn of [0,-.2,.2,-.4,.4,-.7,.7,-1.1,1.1,-1.5,1.5]){
        consider(original.x,original.z,angle+turn);
        for(const radius of [1,2,3,4,6,8])for(let i=0;i<24;i++){
          const a=i*Math.PI/12;consider(original.x+Math.cos(a)*radius,original.z+Math.sin(a)*radius,angle+turn);
        }
      }
      return best||{x:original.x-Math.cos(angle)*width/2,z:original.z+Math.sin(angle)*width/2,yaw:angle,clear:false};
    }
    const workCopy=root.STUDIO_WORK_INFO||{};
    const sampleCopy={artist:'',title:'',bio:'',description:''};
    const labelReady = Promise.all([
      document.fonts.load('500 28px Pretendard'),
      document.fonts.load('700 72px Pretendard')
    ]);
    loader.manager.itemStart('studio-label-font');
    labelReady.catch(() => {}).then(() => {
      // Reuse identical copy textures across labels; the sample text is drawn only once.
      const textTextures = new Map();
      const pad = 8, lineHeight = 48 + .4 * 96 / 72, letterSpacing=-.1;
      const measure=document.createElement('canvas').getContext('2d');
      measure.font='500 '+bodySize+'px Pretendard';measure.letterSpacing=letterSpacing+'px';
      function textBlock(text, width, size = bodySize, weight = 500) {
        const key = JSON.stringify([text, width, size, weight]);
        if (textTextures.has(key)) return textTextures.get(key);
        const sheet = document.createElement('canvas');
        const ink = sheet.getContext('2d');
        const font = weight + ' ' + size + 'px Pretendard';
        ink.font = font; ink.letterSpacing=letterSpacing+'px';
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
        const metrics = ink.measureText(size === bodySize ? '가나다' : text);
        const ascent = Math.ceil(metrics.actualBoundingBoxAscent || size * .8);
        const descent = Math.ceil(metrics.actualBoundingBoxDescent || size * .15);
        const contentHeight = ascent + descent + (lines.length - 1) * lineHeight;
        const logicalWidth=width+pad*2, logicalHeight=Math.ceil(contentHeight+pad*2);
        const density=Math.min(2,renderer.capabilities.maxTextureSize/Math.max(logicalWidth,logicalHeight));
        sheet.width = Math.ceil(logicalWidth*density);
        sheet.height = Math.ceil(logicalHeight*density);
        ink.setTransform(density,0,0,density,0,0);
        ink.font = font; ink.letterSpacing=letterSpacing+'px'; ink.fillStyle = '#000'; ink.textAlign = 'left'; ink.textBaseline = 'alphabetic';
        lines.forEach((line, row) => ink.fillText(line, pad, pad + ascent + row * lineHeight));
        const texture = new T.CanvasTexture(sheet);
        texture.colorSpace = T.SRGBColorSpace;
        texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        const block = {texture,width:logicalWidth,height:logicalHeight,contentHeight,lines,ascent,size,weight,lineHeight};
        textTextures.set(key, block);
        return block;
      }
      SITES.forEach(([lx, lz], index) => {
        const id = index + 1;
        if (id === 8) return;
        const copy = workCopy[id] || sampleCopy;
        const heading=[copy.title,copy.artist].filter(Boolean).join(', ');
        const infoWidth=Math.max(390,Math.ceil(measure.measureText(heading).width)+4);
        const media=copy.medium?.trim()||'단채널 비디오, 실시간 반응';
        const mediaBlock=textBlock(media,infoWidth);
        const linkY=lineHeight+mediaBlock.contentHeight+lineHeight*.5;
        const bioY=linkY+bodySize+lineHeight*.65;
        const descriptionX=132+infoWidth+82;
        const columns = [
          {x:0,y:0,block:textBlock(String(id),104,72,700)},
          {x:132,y:0,block:textBlock(heading,infoWidth)},
          {x:132,y:lineHeight,block:mediaBlock},
          {x:132,y:bioY,block:textBlock(copy.bio||'',Math.min(infoWidth,450))},
          {x:descriptionX,y:0,block:textBlock(copy.description||'',600)}
        ];
        // Use the same Korean glyph size for every work.
        const label = new T.Group();
        label.name = 'work-label-' + id;
        label.rotation.y = 0;
        const front = new T.Group(), back = new T.Group();
        const frontText = new T.Group(), backText = new T.Group();
        front.add(frontText);
        back.add(backText);
        back.rotation.y = Math.PI;
        // Both sides read number → title/artist/media/link → description.
        const layoutWidth = (descriptionX+600) / pixelsPerUnit;
        back.position.x = layoutWidth;
        for (const {x,y,block} of columns) {
          const material = new T.MeshBasicMaterial({map: block.texture, transparent: true, alphaTest: .08,
            depthTest: true, depthWrite: true, fog: false, toneMapped: false, side: T.FrontSide});
          const shape = new T.PlaneGeometry(block.width / pixelsPerUnit, block.height / pixelsPerUnit);
          for (const side of [frontText, backText]) {
            const plane = new T.Mesh(shape, material);
            plane.position.set((x + block.width / 2 - pad) / pixelsPerUnit, (pad - block.height / 2-y) / pixelsPerUnit, 0);
            plane.userData.preview = id;
            side.add(plane);
          }
        }
        label.add(front, back);
        const textHeight = Math.max(...columns.map(column => column.y+column.block.contentHeight)) / pixelsPerUnit;
        const {x,z,yaw,clear}=readingPlacement(id,layoutWidth,textHeight+.12);
        label.rotation.y=yaw;
        let floor = -Infinity;
        for (let i = 0; i <= 8; i++) {
          const span = layoutWidth * i / 8;
          const y = surfaceLocal((x + Math.cos(yaw)*span) / LAND, (z-Math.sin(yaw)*span) / LAND);
          if (Number.isFinite(y)) floor = Math.max(floor, y);
        }
        const top = floor + textHeight + 1.25;
        label.position.set(x, top, z);
        label.userData={preview:id,width:layoutWidth,height:textHeight+.12,readingClear:!!clear};
        label.userData.textSides=[frontText,backText];
        label.userData.readingCopy={columns,width:layoutWidth*pixelsPerUnit,height:(textHeight+.12)*pixelsPerUnit,heading};
        const mark=new T.Group(), spin=new T.Group();
        mark.name='artist-link-'+id;mark.userData.artistLink=id;
        // Follow the media line, aligned with the title and artist name.
        mark.position.set(132/pixelsPerUnit+linkSize/2,-(linkY+bodySize/2)/pixelsPerUnit,.04);
        spin.add(chain.clone());mark.add(spin);
        // The stationary hit target remains easy to click as the printed symbol turns.
        const hit=new T.Mesh(new T.SphereGeometry(linkSize*.75,8,6),new T.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false,colorWrite:false}));
        hit.userData.artistLink=id;mark.add(hit);front.add(mark);
        artistMarks.push({label,front,back,mark,spin,id});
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

    const mapSites = SITES.map(([lx, lz], index) => ({id: index + 1, x: lx, z: lz})).filter(site => site.id !== 8);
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
    let introUntil = 0, idleUntil = 0, open = false, lastDraw = -Infinity, skipPaint = true;
    let wasEngaged = false, moving = false, onLand = false;
    const holdMs = 5000;
    const latest = {x: 0, z: 0, dirX: 0, dirZ: -1};
    const heading = new T.Vector3();

    function stayOpen(now) {
      return moving || now < introUntil || now < idleUntil;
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

    function showMap() {
      const now = performance.now();
      idleUntil=now+holdMs;
      if(!open)setOpen(true,now);
    }
    for(const event of ['pointermove','pointerdown','keydown','wheel'])
      window.addEventListener(event,showMap,{passive:true});

    root.STUDIO_EXHIBITION = {eight: EIGHT, mounts};

    return {
      group,
      labels,
      updateReadingText(camera,id){
        camera.getWorldPosition(readingEye);
        let activeLabel, activeFace;
        for(const {label,front,back,mark,id:workId} of artistMarks){
          label.updateWorldMatrix(true,false);
          const m=label.matrixWorld.elements;
          const facing=(readingEye.x-m[12])*m[8]+(readingEye.y-m[13])*m[9]+(readingEye.z-m[14])*m[10];
          const face=facing>=0?front:back;
          if(mark.parent!==face)face.add(mark);
          if(workId===id){activeLabel=label;activeFace=face;}
        }
        labelReader.update(activeLabel,activeFace,camera,innerWidth,innerHeight);
      },
      focusLabels(id){for(const label of labels)label.visible=!id||label.userData.preview===id;},
      layoutReport(){return labels.map(label=>{
        label.updateWorldMatrix(true,false);
        const w=label.userData.width;
        const inside=Array.from({length:11},(_,i)=>label.localToWorld(new T.Vector3(w*i/10,0,0))).every(p=>contains(p.x,p.z));
        return {id:label.userData.preview,inside,readingClear:label.userData.readingClear,link:!!root.STUDIO_ARTIST_LINKS?.[label.userData.preview]};
      });},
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
      showMap,
      sync(now, x, z, bodyY, camera, engaged, hidden) {
        waterClock.value = now * 0.001;
        if(!hidden)for(const {spin,id} of artistMarks){
          const t=now*.001+id*.7;
          spin.rotation.set(0,t*.6,0);
        }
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

    // Names stay attached to their work locations; only 4 is slightly lower on the map.
    function labelSpot(site) {
      return {x:site.x,z:site.z+(site.id===4?8:0)};
    }
    const marks = opts.sites.map(site => {
      const spot = labelSpot(site);
      const name=root.STUDIO_WORK_INFO?.[site.id]?.artist||String(site.id);
      const g = el('g', {class:'stop',role:'button',tabindex:'0','aria-label':name+' 작품으로 날아가기'},layer);
      const travel = () => { const [x,z] = opts.worldOf(site.x,site.z); root.STUDIO_TRAVEL?.(x,z,site.id); };
      g.addEventListener('click', event => { event.stopPropagation(); travel(); });
      g.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); travel(); } });
      el('rect',{x:'-14',y:'-8',width:'28',height:'16',fill:'transparent'},g);
      el('ellipse',{class:'near-ring',rx:'12',ry:'7'},g);
      const label = el('text', {class: 'stop-name', y: '2.7'}, g);
      label.textContent = name;
      return {g, site, spot};
    });
    const player = el('g', {class: 'player', 'pointer-events': 'none'}, layer);
    const cone = el('path', {class: 'player-cone', d: 'M0,0L23.5,-10.6A26,26 0 0 1 23.5,10.6Z'}, player);
    el('circle', {class: 'player-dot', r: '4.6'}, player);
    const eightMark = el('text', {class: 'player-eight', y: '2.2'}, player);
    eightMark.textContent = '8';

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
    return {panel, svg, root: rootEl, paint};
  }

  root.createExhibition = createExhibition;
})(window);
