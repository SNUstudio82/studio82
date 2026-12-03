// The wood-and-steel column at exhibition 11. The file is a plain
// static glTF binary: four meshes, four JPEG maps, no animation.
(function (root) {
  'use strict';

  function chunk(view, start) {
    const length = view.getUint32(start, true);
    const type = String.fromCharCode(view.getUint8(start + 4), view.getUint8(start + 5), view.getUint8(start + 6), view.getUint8(start + 7));
    return {length, type, data: start + 8};
  }

  function attribute(T, bin, json, index, itemSize, arrayType) {
    const accessor = json.accessors[index];
    const bufferView = json.bufferViews[accessor.bufferView];
    const start = (bufferView.byteOffset || 0) + (accessor.byteOffset || 0);
    const bytes = accessor.count * itemSize * arrayType.BYTES_PER_ELEMENT;
    const copy = new Uint8Array(bytes);
    copy.set(bin.subarray(start, start + bytes));
    return new T.BufferAttribute(new arrayType(copy.buffer), itemSize);
  }

  function texture(T, bin, json, index) {
    const source = json.images[json.textures[index].source];
    const bufferView = json.bufferViews[source.bufferView];
    const start = bufferView.byteOffset || 0;
    const bytes = bin.subarray(start, start + bufferView.byteLength);
    const blob = new Blob([bytes], {type: source.mimeType || 'image/jpeg'});
    const url = URL.createObjectURL(blob);
    const map = new T.TextureLoader().load(url, () => URL.revokeObjectURL(url));
    map.colorSpace = T.SRGBColorSpace;
    map.flipY = false;
    map.wrapS = map.wrapT = T.MirroredRepeatWrapping;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    return map;
  }

  function loadSculpture(T, url) {
    return fetch(url).then(response => {
      if (!response.ok) throw new Error('sculpture ' + response.status);
      return response.arrayBuffer();
    }).then(buffer => {
      const view = new DataView(buffer);
      const jsonChunk = chunk(view, 12);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, jsonChunk.data, jsonChunk.length)));
      const binChunk = chunk(view, jsonChunk.data + jsonChunk.length);
      const bin = new Uint8Array(buffer, binChunk.data, binChunk.length);
      const group = new T.Group();
      group.name = 'wood-steel';
      json.nodes.forEach(node => {
        const primitive = json.meshes[node.mesh].primitives[0];
        const geometry = new T.BufferGeometry();
        geometry.setAttribute('position', attribute(T, bin, json, primitive.attributes.POSITION, 3, Float32Array));
        geometry.setAttribute('normal', attribute(T, bin, json, primitive.attributes.NORMAL, 3, Float32Array));
        geometry.setAttribute('uv', attribute(T, bin, json, primitive.attributes.TEXCOORD_0, 2, Float32Array));
        geometry.setIndex(attribute(T, bin, json, primitive.indices, 1, Uint32Array));
        const pbr = json.materials[primitive.material].pbrMetallicRoughness || {};
        const material = new T.MeshStandardMaterial({
          map: texture(T, bin, json, pbr.baseColorTexture.index),
          roughness: pbr.roughnessFactor == null ? 1 : pbr.roughnessFactor,
          metalness: pbr.metallicFactor == null ? 1 : pbr.metallicFactor
        });
        const mesh = new T.Mesh(geometry, material);
        mesh.name = node.name || 'wood-steel-part';
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      });
      const SCALE = 4 * Math.cbrt(4);
      group.scale.setScalar(SCALE);
      const fitted = new T.Box3().setFromObject(group);
      group.position.y -= fitted.min.y;
      group.updateMatrixWorld(true);
      const bounds = new T.Box3().setFromObject(group);
      const worldSize = bounds.getSize(new T.Vector3());
      const shell = new T.Mesh(new T.BoxGeometry(worldSize.x / SCALE, worldSize.y / SCALE, worldSize.z / SCALE));
      shell.name = 'wood-steel-shell';
      shell.visible = false;
      shell.raycast = function () {};
      shell.position.copy(bounds.getCenter(new T.Vector3()).applyMatrix4(group.matrixWorld.clone().invert()));
      group.add(shell);
      group.userData.height = worldSize.y;
      return group;
    });
  }

  function makeCling(T, model) {
    const shell = model.getObjectByName('wood-steel-shell');
    shell.updateWorldMatrix(true, true);
    const inv = shell.matrixWorld.clone().invert();
    const world = shell.matrixWorld;
    shell.geometry.computeBoundingBox();
    const min = shell.geometry.boundingBox.min;
    const max = shell.geometry.boundingBox.max;
    const scale = shell.getWorldScale(new T.Vector3()).x;
    const normals = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
    const local = new T.Vector3();
    const worldPoint = new T.Vector3();
    const worldNormal = new T.Vector3();
    const bounds = new T.Box3().setFromObject(shell);
    const center = bounds.getCenter(new T.Vector3());
    const size = bounds.getSize(new T.Vector3());
    function facePoint(face, lx, ly, lz) {
      const n = normals[face];
      const x = n[0] ? (n[0] < 0 ? min.x : max.x) : Math.max(min.x, Math.min(max.x, lx));
      const y = n[1] ? (n[1] < 0 ? min.y : max.y) : Math.max(min.y, Math.min(max.y, ly));
      const z = n[2] ? (n[2] < 0 ? min.z : max.z) : Math.max(min.z, Math.min(max.z, lz));
      const inside = (n[0] || (lx >= min.x && lx <= max.x)) && (n[1] || (ly >= min.y && ly <= max.y)) && (n[2] || (lz >= min.z && lz <= max.z));
      worldPoint.set(x, y, z).applyMatrix4(world);
      worldNormal.set(n[0], n[1], n[2]).transformDirection(world);
      return {face, x: worldPoint.x, y: worldPoint.y, z: worldPoint.z, nx: worldNormal.x, ny: worldNormal.y, nz: worldNormal.z, inside};
    }
    function project(face, px, py, pz) {
      local.set(px, py, pz).applyMatrix4(inv);
      return facePoint(face, local.x, local.y, local.z);
    }
    function nearest(px, py, pz, skip) {
      local.set(px, py, pz).applyMatrix4(inv);
      const lx = local.x, ly = local.y, lz = local.z;
      let best = null;
      for (let face = 0; face < 6; face++) {
        if (face === skip || face === 2) continue;
        const placed = facePoint(face, lx, ly, lz);
        const dist = (px - placed.x) ** 2 + (py - placed.y) ** 2 + (pz - placed.z) ** 2;
        if (!best || dist < best.dist) best = {dist, ...placed};
      }
      return best;
    }
    function pushOut(px, py, pz, clearance) {
      const skin = clearance / scale;
      local.set(px, py, pz).applyMatrix4(inv);
      const lx = local.x, ly = local.y, lz = local.z;
      if (lx < min.x - skin || lx > max.x + skin || ly < min.y - skin || ly > max.y + skin || lz < min.z - skin || lz > max.z + skin) return null;
      let best = null;
      for (let face = 0; face < 6; face++) {
        if (face === 2) continue;
        const n = normals[face];
        const coord = n[0] ? lx : n[1] ? ly : lz;
        const limit = n[0] < 0 || n[1] < 0 || n[2] < 0 ? (n[0] ? min.x : n[1] ? min.y : min.z) : (n[0] ? max.x : n[1] ? max.y : max.z);
        const outside = (n[0] + n[1] + n[2]) > 0 ? coord - limit : limit - coord;
        const push = skin - outside;
        if (push < 0) continue;
        if (!best || push < best.push) best = {push, face};
      }
      if (!best) return null;
      if (best.face === 3 && (max.y - ly) * scale > 0.8) {
        best = null;
        for (let face = 0; face < 6; face++) {
          if (face === 2 || face === 3) continue;
          const n = normals[face];
          const coord = n[0] ? lx : lz;
          const limit = n[0] < 0 || n[2] < 0 ? (n[0] ? min.x : min.z) : (n[0] ? max.x : max.z);
          const outside = (n[0] + n[2]) > 0 ? coord - limit : limit - coord;
          const push = skin - outside;
          if (push < 0) continue;
          if (!best || push < best.push) best = {push, face};
        }
        if (!best) return null;
      }
      const placed = facePoint(best.face, lx, ly, lz);
      return {
        face: placed.face,
        x: placed.x + placed.nx * clearance,
        y: placed.y + placed.ny * clearance,
        z: placed.z + placed.nz * clearance,
        nx: placed.nx, ny: placed.ny, nz: placed.nz,
        depth: best.push * scale
      };
    }
    function hit(ox, oy, oz, dx, dy, dz, maxDist) {
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-8) return null;
      const ux = dx / len, uy = dy / len, uz = dz / len;
      local.set(ox, oy, oz).applyMatrix4(inv);
      const e = inv.elements;
      const dir = [
        e[0] * ux + e[4] * uy + e[8] * uz,
        e[1] * ux + e[5] * uy + e[9] * uz,
        e[2] * ux + e[6] * uy + e[10] * uz
      ];
      const origin = [local.x, local.y, local.z];
      const bmin = [min.x, min.y, min.z], bmax = [max.x, max.y, max.z];
      let tmin = 0, tmax = maxDist, face = -1;
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(dir[axis]) < 1e-8) {
          if (origin[axis] < bmin[axis] || origin[axis] > bmax[axis]) return null;
          continue;
        }
        let t1 = (bmin[axis] - origin[axis]) / dir[axis];
        let t2 = (bmax[axis] - origin[axis]) / dir[axis];
        let near = axis * 2;
        if (t1 > t2) { const swap = t1; t1 = t2; t2 = swap; near = axis * 2 + 1; }
        if (t1 > tmin) { tmin = t1; face = near; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
      if (face < 0 || face === 2 || tmin < 0 || tmin > maxDist) return null;
      const n = normals[face];
      worldNormal.set(n[0], n[1], n[2]).transformDirection(world);
      return {dist: tmin, x: ox + ux * tmin, y: oy + uy * tmin, z: oz + uz * tmin, nx: worldNormal.x, ny: worldNormal.y, nz: worldNormal.z, face};
    }
    function wrap(px, py, pz, clearance) {
      const r = Math.max(clearance / scale, 1e-4);
      local.set(px, py, pz).applyMatrix4(inv);
      const lx = local.x, ly = local.y, lz = local.z;
      const cx = Math.max(min.x, Math.min(max.x, lx));
      const cy = Math.max(min.y, Math.min(max.y, ly));
      const cz = Math.max(min.z, Math.min(max.z, lz));
      let dx = lx - cx, dy = ly - cy, dz = lz - cz;
      let len = Math.hypot(dx, dy, dz);
      let nx, ny, nz, sx, sy, sz;
      if (len > 1e-4) {
        nx = dx / len; ny = dy / len; nz = dz / len;
        sx = cx + nx * r; sy = cy + ny * r; sz = cz + nz * r;
      } else {
        const options = [
          {d: lx - min.x, n: [-1, 0, 0]},
          {d: max.x - lx, n: [1, 0, 0]},
          {d: max.y - ly, n: [0, 1, 0]},
          {d: lz - min.z, n: [0, 0, -1]},
          {d: max.z - lz, n: [0, 0, 1]}
        ];
        let best = options[0];
        for (let i = 1; i < options.length; i++) if (options[i].d < best.d) best = options[i];
        nx = best.n[0]; ny = best.n[1]; nz = best.n[2];
        sx = (nx ? (nx < 0 ? min.x : max.x) : lx) + nx * r;
        sy = (ny ? (ny < 0 ? min.y : max.y) : ly) + ny * r;
        sz = (nz ? (nz < 0 ? min.z : max.z) : lz) + nz * r;
      }
      if (ny < -0.35 || sy < min.y - r * 0.25) return {drop: true};
      worldPoint.set(sx, sy, sz).applyMatrix4(world);
      worldNormal.set(nx, ny, nz).transformDirection(world);
      const ax = Math.abs(worldNormal.x), ay = Math.abs(worldNormal.y), az = Math.abs(worldNormal.z);
      let face = 5;
      if (ay >= ax && ay >= az) face = worldNormal.y >= 0 ? 3 : 2;
      else if (ax >= az) face = worldNormal.x >= 0 ? 1 : 0;
      else face = worldNormal.z >= 0 ? 5 : 4;
      return {drop: false, face, x: worldPoint.x, y: worldPoint.y, z: worldPoint.z, nx: worldNormal.x, ny: worldNormal.y, nz: worldNormal.z};
    }
    const skin = makeSkin(T, model, shell, inv, min, max);
    const flightBounds = bounds.clone().expandByScalar(1);
    flightBounds.min.y = -1;
    flightBounds.max.y = 1;
    return {hit, project, nearest, pushOut, wrap, center, radius: size.length() * 0.5, minY: bounds.min.y, maxY: bounds.max.y, flightBounds, steelAt: skin.steelAt};
  }

  // What the outside of the column is made of, face by face: for each cell of each
  // box face, how much of the outermost surface there is steel rather than timber.
  // Built a few milliseconds at a time once the model is in, so it never costs a frame.
  function makeSkin(T, model, shell, inv, min, max) {
    const CELL = 0.04;
    const span = {x: max.x - min.x, y: max.y - min.y, z: max.z - min.z};
    // face index -> [u axis, v axis, normal axis, sign]
    const layout = {0: ['z', 'y', 'x', -1], 1: ['z', 'y', 'x', 1], 3: ['x', 'z', 'y', 1], 4: ['x', 'y', 'z', -1], 5: ['x', 'y', 'z', 1]};
    const grids = {};
    for (const face in layout) {
      const [u, v] = layout[face];
      const w = Math.max(4, Math.ceil(span[u] / CELL)), h = Math.max(4, Math.ceil(span[v] / CELL));
      grids[face] = {w, h, top: new Float32Array(w * h).fill(-Infinity), wood: new Float32Array(w * h), steel: new Float32Array(w * h), mix: null};
    }
    const meshes = [];
    model.traverse(object => { if (object.isMesh && object !== shell && object.geometry.index) meshes.push(object); });
    const prepared = [];
    let ready = false;

    function prepare(mesh) {
      const matrix = inv.clone().multiply(mesh.matrixWorld);
      const source = mesh.geometry.attributes.position;
      const points = new Float32Array(source.count * 3);
      const e = matrix.elements;
      for (let i = 0; i < source.count; i++) {
        const x = source.getX(i), y = source.getY(i), z = source.getZ(i);
        points[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
        points[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        points[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      return {points, index: mesh.geometry.index.array, steel: (material && material.metalness > 0.5) || mesh.name === '쇠'};
    }

    const centre = {x: 0, y: 0, z: 0};
    function visit(part, pass, from, to) {
      const {points: p, index} = part;
      const end = Math.min(index.length, to);
      for (let t = from; t < end; t += 3) {
        const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const area = Math.hypot(nx, ny, nz);
        if (area < 1e-12) continue;
        const ax = Math.abs(nx) / area, ay = Math.abs(ny) / area, az = Math.abs(nz) / area;
        let face;
        if (ax >= ay && ax >= az) face = nx > 0 ? 1 : 0;
        else if (ay >= az) { if (ny < 0) continue; face = 3; }
        else face = nz > 0 ? 5 : 4;
        if (Math.max(ax, ay, az) < 0.45) continue;
        centre.x = (p[a] + p[b] + p[c]) / 3;
        centre.y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
        centre.z = (p[a + 2] + p[b + 2] + p[c + 2]) / 3;
        const [u, v, n, sign] = layout[face];
        const grid = grids[face];
        const i = Math.min(grid.w - 1, Math.max(0, Math.floor((centre[u] - min[u]) / CELL)));
        const j = Math.min(grid.h - 1, Math.max(0, Math.floor((centre[v] - min[v]) / CELL)));
        const cell = j * grid.w + i;
        const score = centre[n] * sign;
        if (pass === 0) { if (score > grid.top[cell]) grid.top[cell] = score; }
        else if (score >= grid.top[cell] - 0.06) {
          if (part.steel) grid.steel[cell] += area; else grid.wood[cell] += area;
        }
      }
    }

    function settle() {
      for (const face in grids) {
        const grid = grids[face];
        let mix = new Float32Array(grid.w * grid.h);
        for (let k = 0; k < mix.length; k++) {
          const total = grid.wood[k] + grid.steel[k];
          mix[k] = total > 0 ? grid.steel[k] / total : -1;
        }
        // Fill gaps and soften single-cell noise from the neighbours.
        for (let round = 0; round < 3; round++) {
          const next = new Float32Array(mix.length);
          for (let j = 0; j < grid.h; j++) for (let i = 0; i < grid.w; i++) {
            let sum = 0, count = 0;
            for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
              const x = i + di, y = j + dj;
              if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) continue;
              const value = mix[y * grid.w + x];
              if (value >= 0) { sum += value; count++; }
            }
            next[j * grid.w + i] = count ? sum / count : -1;
          }
          mix = next;
        }
        grid.mix = mix;
        grid.top = grid.wood = grid.steel = null;
      }
      ready = true;
    }

    const steps = [];
    // Small slices (a couple of milliseconds each) so no single idle step can cost a frame.
    const SLICE = 3 * 6000;
    meshes.forEach(mesh => steps.push(() => prepared.push(prepare(mesh))));
    for (let pass = 0; pass < 2; pass++) {
      meshes.forEach((mesh, k) => {
        for (let from = 0; from < mesh.geometry.index.count; from += SLICE) {
          steps.push(() => visit(prepared[k], pass, from, from + SLICE));
        }
      });
    }
    steps.push(() => { prepared.length = 0; settle(); });
    const idle = root.requestIdleCallback ? fn => root.requestIdleCallback(fn, {timeout: 2000}) : fn => setTimeout(fn, 60);
    function run() {
      const step = steps.shift();
      if (!step) return;
      try { step(); } catch (error) { steps.length = 0; return; }
      idle(run);
    }
    if (meshes.length) setTimeout(() => idle(run), 1500);

    const local = new T.Vector3();
    const normal = new T.Vector3();
    // Steel share (0..1) of the surface under a world point, or null while still building.
    function steelAt(px, py, pz, nx, ny, nz) {
      if (!ready) return null;
      local.set(px, py, pz).applyMatrix4(inv);
      normal.set(nx, ny, nz).transformDirection(inv);
      const ax = Math.abs(normal.x), ay = Math.abs(normal.y), az = Math.abs(normal.z);
      let face;
      if (ax >= ay && ax >= az) face = normal.x > 0 ? 1 : 0;
      else if (ay >= az) face = 3;
      else face = normal.z > 0 ? 5 : 4;
      const grid = grids[face];
      const [u, v] = layout[face];
      const i = Math.min(grid.w - 1, Math.max(0, Math.floor((local[u] - min[u]) / CELL)));
      const j = Math.min(grid.h - 1, Math.max(0, Math.floor((local[v] - min[v]) / CELL)));
      const value = grid.mix[j * grid.w + i];
      return value >= 0 ? value : null;
    }
    return {steelAt};
  }



  root.StudioPreview = root.StudioPreview || {};
  root.StudioPreview.loadSculpture = loadSculpture;
  root.StudioPreview.makeCling = makeCling;
})(window);
