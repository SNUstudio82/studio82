// A small glTF binary reader for works that move: node hierarchy, indexed
// triangles, PNG/JPEG base colour maps and node animations (translation,
// rotation, scale). Enough for 박주찬 〈풀어 읽기〉 (exhibition 4) without
// pulling a full GLTFLoader into the page.
(function (root) {
  'use strict';

  const COMPONENTS = {5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array};
  const SIZES = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};

  function chunk(view, start) {
    const length = view.getUint32(start, true);
    return {length, data: start + 8};
  }

  function loadGlb(T, url) {
    return fetch(url).then(response => {
      if (!response.ok) throw new Error('glb ' + response.status);
      return response.arrayBuffer();
    }).then(buffer => {
      const view = new DataView(buffer);
      const jsonChunk = chunk(view, 12);
      const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, jsonChunk.data, jsonChunk.length)));
      const binChunk = chunk(view, jsonChunk.data + jsonChunk.length);
      const bin = new Uint8Array(buffer, binChunk.data, binChunk.length);

      function accessor(index) {
        const a = json.accessors[index];
        const bufferView = json.bufferViews[a.bufferView];
        const Type = COMPONENTS[a.componentType];
        const size = SIZES[a.type];
        const start = (bufferView.byteOffset || 0) + (a.byteOffset || 0);
        const copy = new Uint8Array(a.count * size * Type.BYTES_PER_ELEMENT);
        copy.set(bin.subarray(start, start + copy.byteLength));
        return {array: new Type(copy.buffer), size};
      }

      const textures = (json.textures || []).map(texture => {
        const image = json.images[texture.source];
        const bufferView = json.bufferViews[image.bufferView];
        const start = bufferView.byteOffset || 0;
        const blob = new Blob([bin.subarray(start, start + bufferView.byteLength)], {type: image.mimeType || 'image/png'});
        const src = URL.createObjectURL(blob);
        const map = new T.TextureLoader().load(src, () => URL.revokeObjectURL(src));
        map.colorSpace = T.SRGBColorSpace;
        map.flipY = false;
        map.anisotropy = 4;
        return map;
      });
      const materials = (json.materials || []).map(m => {
        const pbr = m.pbrMetallicRoughness || {};
        const color = pbr.baseColorFactor || [1, 1, 1, 1];
        return new T.MeshStandardMaterial({
          name: m.name || '',
          color: new T.Color().setRGB(color[0], color[1], color[2]),
          map: pbr.baseColorTexture ? textures[pbr.baseColorTexture.index] : null,
          roughness: pbr.roughnessFactor == null ? 1 : pbr.roughnessFactor,
          metalness: pbr.metallicFactor == null ? 1 : pbr.metallicFactor
        });
      });

      const nodes = json.nodes.map(node => {
        let object;
        if (node.mesh != null) {
          object = new T.Group();
          for (const primitive of json.meshes[node.mesh].primitives) {
            const geometry = new T.BufferGeometry();
            const names = {POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv'};
            for (const [key, name] of Object.entries(names)) {
              if (primitive.attributes[key] == null) continue;
              const data = accessor(primitive.attributes[key]);
              geometry.setAttribute(name, new T.BufferAttribute(data.array, data.size));
            }
            if (primitive.indices != null) {
              const data = accessor(primitive.indices);
              geometry.setIndex(new T.BufferAttribute(data.array, 1));
            }
            if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
            const mesh = new T.Mesh(geometry, materials[primitive.material] || new T.MeshStandardMaterial());
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            object.add(mesh);
          }
        } else {
          object = new T.Group();
        }
        object.name = node.name || '';
        if (node.translation) object.position.fromArray(node.translation);
        if (node.rotation) object.quaternion.fromArray(node.rotation);
        if (node.scale) object.scale.fromArray(node.scale);
        return object;
      });
      json.nodes.forEach((node, i) => (node.children || []).forEach(child => nodes[i].add(nodes[child])));

      const scene = new T.Group();
      const sceneDef = json.scenes[json.scene || 0];
      for (const index of sceneDef.nodes) scene.add(nodes[index]);

      const PATHS = {translation: ['position', T.VectorKeyframeTrack], rotation: ['quaternion', T.QuaternionKeyframeTrack], scale: ['scale', T.VectorKeyframeTrack]};
      const clips = (json.animations || []).map(animation => {
        const tracks = [];
        for (const channel of animation.channels) {
          const target = PATHS[channel.target.path];
          if (!target) continue;
          const sampler = animation.samplers[channel.sampler];
          const times = accessor(sampler.input).array;
          const values = accessor(sampler.output).array;
          const track = new target[1](nodes[channel.target.node].uuid + '.' + target[0], times, values);
          if (sampler.interpolation === 'STEP') track.setInterpolation(T.InterpolateDiscrete);
          tracks.push(track);
        }
        return new T.AnimationClip(animation.name || 'clip', -1, tracks);
      });
      return {scene, clips};
    });
  }

  root.StudioPreview = root.StudioPreview || {};
  root.StudioPreview.loadGlb = loadGlb;
})(window);
