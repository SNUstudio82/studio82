// Visible works keep moving. Distant videos use small 384px / 12fps copies;
// only nearby work uses the original. Offscreen and hidden-tab work pauses.
(function (root) {
  'use strict';

  const api = root.StudioPreview;
  const PLAY = 12;
  const HEAR = [PLAY, 4];
  const PREPARE = 30;
  const RELEASE = 40;
  const SHARP_PIXELS = 42;
  const BUDGET = 24 * 1024 * 1024;
  const CLIP_FPS = 30;

  function create(opts) {
    const T = opts.T;
    const cache = api.createCache(BUDGET);
    const loads = api.createLoader(T, cache, opts.renderer);
    const textureLoader = new T.TextureLoader();
    const items = [];
    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    let started = false;
    let engaged = null;
    const players = new Map();
    const frustum = new T.Frustum();
    const viewProjection = new T.Matrix4();
    let lastClipDraw = 0;

    // Every plate always carries a map, so swapping pictures never changes
    // the shader and never triggers a compile in the middle of a walk.
    const blank = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, T.RGBAFormat);
    blank.colorSpace = T.SRGBColorSpace;
    blank.needsUpdate = true;

    function plateMaterial(work) {
      const media = !!work.media;
      return new T.MeshBasicMaterial({
        map: blank,
        color: media ? 0xffffff : 0xd9d3c8,
        transparent: true,
        opacity: media ? 0 : 1,
        depthWrite: true,
        alphaTest: media ? 0.02 : 0,
        toneMapped: !media,
        forceSinglePass: true,
        side: T.DoubleSide
      });
    }

    const PLATE_WIDTH = 5.68;

    // A single opaque draw covers the card shapes. Offset depth keeps it behind
    // the coplanar artwork regardless of which side is viewed.
    function whiteCardBackdrop(spec, geometry, width, height) {
      const cards = spec.cards.slice(0, 4).map(([u0, v0, u1, v1]) => new T.Vector4(
        ((u0 + u1) / 2 - 0.5) * width, (0.5 - (v0 + v1) / 2) * height, (u1 - u0) / 2 * width, (v1 - v0) / 2 * height));
      while (cards.length < 4) cards.push(new T.Vector4(0, 0, 0, 0));
      const material = new T.ShaderMaterial({
        side: T.DoubleSide, toneMapped: false,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        uniforms: {cards: {value: cards}, count: {value: Math.min(4, spec.cards.length)}, radius: {value: spec.radius || 0.1}},
        vertexShader: `varying vec2 vPos;
          void main(){vPos=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader: `varying vec2 vPos; uniform vec4 cards[4]; uniform int count; uniform float radius;
          float box(vec2 p, vec2 b, float r){vec2 q=abs(p)-b+r;return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;}
          void main(){
            float d=1e3;
            for(int i=0;i<4;i++){
              if(i>=count) break;
              d=min(d,box(vPos-cards[i].xy,cards[i].zw,radius));
            }
            if(d>0.0) discard;
            gl_FragColor=vec4(1.0);
          }`
      });
      const backdrop = new T.Mesh(geometry, material);
      backdrop.name = 'preview-white-cards';
      backdrop.raycast = () => {};
      return backdrop;
    }

    for (const mount of opts.mounts) {
      const work = api.describe(mount);
      const group = new T.Group();
      group.name = 'preview-' + work.id;
      // A mount is part of the world; orbiting the camera cannot move its children.
      group.rotation.y = work.yaw;
      const afloat = work.y < -0.4;
      group.position.set(
        work.kind === 'model' ? work.x - 3.6 : afloat ? work.x : work.x - 1.55,
        work.y,
        work.kind === 'model' ? work.z - 2.2 : afloat ? work.z : work.z + 0.15
      );
      let mesh;
      let material;
      let foot = 0;
      if (work.kind === 'model') {
        mesh = new T.Group();
        mesh.userData.height = 5.3;
        api.loadSculpture(T, work.model).then(model => {
          model.rotation.y = 0.4;
          model.position.y -= 0.02;
          model.traverse(part => {
            if (part.isMesh) part.userData.preview = work.id;
          });
          mesh.userData.height = model.userData.height || 27;
          // Compile its shaders in the background before it is ever drawn.
          const renderer = opts.renderer;
          const ready = renderer && renderer.compileAsync
            ? renderer.compileAsync(model, opts.camera, opts.scene).catch(() => {})
            : Promise.resolve();
          return ready.then(() => {
            mesh.add(model);
            root.STUDIO_CLING = api.makeCling(T, model);
          });
        }).catch(error => console.warn(error));
      } else if (work.kind === 'piece') {
        mesh = new T.Group();
        mesh.userData.height = work.piece.size;
        foot = work.foot ?? (afloat ? 3.05 : 0.45);
      } else if (work.kind === 'solid') {
        const color = new T.Color().setStyle('hsl(' + ((work.id * 47) % 360) + ' 28% 42%)');
        material = new T.MeshStandardMaterial({color, roughness: 0.72, metalness: 0.02});
        mesh = new T.Mesh(new T.BoxGeometry(0.62, 0.78 + (work.id % 3) * 0.08, 0.62), material);
        mesh.position.y = 0.5;
        mesh.castShadow = true;
      } else {
        material = plateMaterial(work);
        const aspect = work.aspect || 1.42 / 1.02;
        const plateWidth = work.width || PLATE_WIDTH;
        const plateHeight = plateWidth / aspect;
        const geometry = new T.PlaneGeometry(plateWidth, plateHeight);
        if (work.flipX) {
          // The poster and live canvas share this plane, so both use the same orientation.
          const uv = geometry.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
        }
        mesh = new T.Mesh(geometry, material);
        // Works on the water float high like the lake work (7), clear of their number label.
        foot = work.foot != null ? work.foot : afloat ? 3.05 : 0.45;
        mesh.position.y = plateHeight * 0.5 + foot;
        // The panel keeps its mount's fixed direction in the exhibition.

        if (work.whiteCards) mesh.add(whiteCardBackdrop(work.whiteCards, geometry, plateWidth, plateHeight));
        if (work.overlay?.image) {
          textureLoader.load(work.overlay.image, tex => {
            tex.colorSpace = T.SRGBColorSpace;
            const scale = Math.max(0.1, work.overlay.scale || 1);
            const baseSize = (work.overlay.square ? Math.min(plateWidth, plateHeight) : plateWidth);
            const overlay = new T.Mesh(
              new T.PlaneGeometry(
                baseSize * scale,
                (work.overlay.square ? baseSize : plateHeight) * scale
              ),
              new T.MeshBasicMaterial({
                map: tex,
                transparent: true,
                opacity: Math.max(0, Math.min(1, work.overlay.opacity ?? 1)),
                depthWrite: true,
                alphaTest: 0.02,
                toneMapped: false,
                forceSinglePass: true,
                side: T.DoubleSide
              })
            );
            overlay.name = 'preview-overlay-' + work.id;
            if (work.link) {
              overlay.userData.preview = work.id;
              overlay.userData.opensWorkLink = true;
            }
            // Keep the artwork image floating above the piece on world Y, not pasted on the plate.
            const lift = Math.max(0.2, work.overlay.lift ?? 0.8);
            overlay.position.set(0, mesh.position.y + plateHeight * 0.5 + lift, 0);

            group.add(overlay);
          });
        }
      }
      mesh.name = 'preview-hit-' + work.id;
      mesh.userData.preview = work.id;
      group.add(mesh);
      opts.scene.add(group);
      const item = {
        work, group, mesh, material, foot,
        plate: !!material && work.kind !== 'solid',
        fitted: !!work.aspect,
        dist: Infinity, pixels: 0, tier: null, bound: null, showingVideo: false,
        live: null, piece: null, visible: false, lastVisible: 0, lastLiveFrame: 0
      };
      items.push(item);
      if (work.piece) addPiece(item);
    }

    // The piece's animation runs on the exhibition clock, independent of camera movement.
    function addPiece(item) {
      const spec = item.work.piece;
      const holder = item.plate ? new T.Group() : item.mesh;
      holder.name = 'preview-piece-' + item.work.id;
      holder.position.set(spec.at?.[0] ?? 3, (spec.at?.[1] ?? 1.6) + item.foot, spec.at?.[2] ?? 0.4);
      if (item.plate) item.group.add(holder);
      api.loadGlb(T, spec.model).then(({scene, clips}) => {
        const box = new T.Box3().setFromObject(scene);
        const size = box.getSize(new T.Vector3());
        scene.scale.setScalar((spec.size || 1.5) / Math.max(size.x, size.y, size.z, 1e-6));
        scene.position.sub(box.getCenter(new T.Vector3()).multiplyScalar(scene.scale.x));
        scene.traverse(part => {
          if (!part.isMesh) return;
          part.userData.preview = item.work.id;
          if (item.work.link) part.userData.opensWorkLink = true;
          // The glyph faces sit only 0.0004 outside each cubie's body. From a distance the
          // depth buffer cannot tell the two apart and they flicker through each other
          // (the "static" on the faces), so the glyph faces always win the depth test.
          if (part.material.map) {
            part.material.polygonOffset = true;
            part.material.polygonOffsetFactor = -1;
            part.material.polygonOffsetUnits = -4;
          }
        });
        const mixer = new T.AnimationMixer(scene);
        const actions = clips.map(clip => mixer.clipAction(clip).play());
        mixer.update(0);
        const renderer = opts.renderer;
        const ready = renderer && renderer.compileAsync
          ? renderer.compileAsync(scene, opts.camera, opts.scene).catch(() => {})
          : Promise.resolve();
        return ready.then(() => {
          holder.add(scene);
          freezePiece(scene, true);
          item.piece = {holder, mixer, actions, bob: Math.random() * 6, moving: false};
        });
      }).catch(error => console.warn(error));
    }

    // Freeze the last pose when the piece leaves view and hide it at a distance.
    const PIECE_FAR = 45;
    const pieceBounds = new T.Sphere();
    function freezePiece(model, frozen) {
      // Settle the pose first, then stop recomputing it; the plate turning still carries it along.
      if (frozen) model.traverse(part => { part.matrixAutoUpdate = true; });
      if (frozen) model.updateMatrixWorld(true);
      model.traverse(part => { part.matrixAutoUpdate = !frozen; });
    }
    function drivePiece(item, play, now) {
      const piece = item.piece;
      if (!piece) return;
      const model = piece.holder.children[0];
      const visible = play || item.dist < PIECE_FAR;
      if (piece.holder.visible !== visible) piece.holder.visible = visible;
      if (play) {
        if (!piece.moving) { piece.moving = true; freezePiece(model, false); }
        piece.mixer.setTime(now * 0.001);
        // A slow float, so it reads as an object held in the air, not a sign.
        model.position.y = Math.sin(now * 0.0011 + piece.bob) * 0.06;
      } else if (piece.moving) {
        piece.moving = false;
        freezePiece(model, true);
      }
    }

    // ---- live works: the artist's own code drawing onto the plate --------
    // Only the work you stand at draws; elsewhere its poster shows, as with videos.
    // Loads a live work's module and starts it. Its heavy setup (and, where the work
    // offers warm(), every shader it will ever need) is done before this resolves.
    function startLive(item) {
      const work = item.work;
      item.live = {instance: null, texture: null};
      return import('./' + work.live).then(module => {
        const instance = module.create();
        return instance.whenReady.then(() => instance.warm?.()).then(() => {
          if (instance.failed) { item.liveFailed = true; instance.dispose?.(); return; }
          const texture = new T.CanvasTexture(instance.canvas);
          texture.colorSpace = T.SRGBColorSpace;
          texture.minFilter = T.LinearFilter;
          texture.generateMipmaps = false;
          item.live.instance = instance;
          item.live.texture = texture;
        });
      }).catch(error => { item.liveFailed = true; console.warn(work.live, error); });
    }

    function proximityGain(item) {
      const [far, near] = item.work.hear || HEAR;
      const reach = Math.min(far, PLAY);
      return 1 - T.MathUtils.smoothstep(item.dist, Math.min(near, reach - 1), reach);
    }

    function driveLive(item, play, now) {
      if (!item.live) {
        if (!started || !play || item.liveFailed) return;
        startLive(item);
        return;
      }
      const instance = item.live.instance;
      // Failed (or too heavy here): back to the poster, and the work's video takes over if it has one.
      // Walked away: works that can be torn down (박동원's frame) are, and come back fresh.
      const failedNow = instance && instance.failed;
      if (failedNow || (instance && instance.dispose && item.dist > RELEASE && !play)) {
        if (item.material.map === item.live.texture) {
          item.showingVideo = false;
          const asset = item.bound && cache.get(item.bound);
          if (asset && asset.texture) item.material.map = asset.texture;
          else resetPlate(item);
        }
        instance.pause();
        instance.dispose?.();
        item.live.texture.dispose();
        item.live = failedNow ? {instance: null, texture: null} : null;
        if (failedNow) item.liveFailed = true;
        return;
      }
      if (!instance || instance.failed) return;
      if (play || item.dist < PREPARE) instance.prepare();
      const show = play && instance.ready;
      if (show) {
        instance.play();
        const gain = proximityGain(item);
        const fps = item.dist < PLAY ? 30 : 12;
        if (now - item.lastLiveFrame >= 1000 / fps) {
          item.lastLiveFrame = now;
          if (instance.frame(now, gain)) item.live.texture.needsUpdate = true;
        }
        if (item.material.map !== item.live.texture) {
          item.showingVideo = true;
          item.live.texture.needsUpdate = true;
          item.material.map = item.live.texture;
          item.material.color.set(0xffffff);
          item.material.opacity = 1;
        }
      } else {
        instance.pause();
        if (item.material.map === item.live.texture) {
          item.showingVideo = false;
          const asset = item.bound && cache.get(item.bound);
          if (asset && asset.texture) item.material.map = asset.texture;
        }
      }
    }

    function resetPlate(item) {
      item.material.map = blank;
      item.material.color.set(item.work.media ? 0xffffff : 0xd9d3c8);
      item.material.opacity = item.work.media ? 0 : 1;
      item.bound = null;
      item.tier = null;
    }

    cache.onEvict(key => {
      const item = items.find(entry => entry.bound === key);
      if (!item || !item.plate) return;
      if (!item.showingVideo) resetPlate(item);
      else { item.bound = null; item.tier = null; }
    });

    // A poster tells us the real picture shape. Stretch the plate to match
    // once, keeping its width and its foot on the ground.
    function fitPlate(item, aspect) {
      if (item.fitted || !aspect || !Number.isFinite(aspect)) return;
      item.fitted = true;
      const base = item.mesh.geometry.parameters.height;
      const height = item.mesh.geometry.parameters.width / aspect;
      item.mesh.scale.y = height / base;
      item.mesh.position.y = height * 0.5 + item.foot;
    }

    function bind(item, tier) {
      const key = item.work.id + ':' + tier;
      const asset = cache.get(key);
      if (!asset) return false;
      if (item.bound && item.bound !== key) cache.unpin(item.bound);
      cache.pin(key);
      cache.touch(key);
      item.bound = key;
      item.tier = tier;
      if (asset.aspect) fitPlate(item, asset.aspect);
      if (asset.texture && !item.showingVideo) {
        item.material.map = asset.texture;
        item.material.color.set(item.work.media || tier === 'high' ? 0xffffff : 0xb9b3aa);
        item.material.opacity = 1;
      }
      return true;
    }

    // Each visible clip has one decoder. Small distant sources limit decode/upload cost.
    function openPlayer(item, high) {
      const video = document.createElement('video');
      video.muted = video.defaultMuted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.setAttribute('playsinline', '');
      video.setAttribute('muted', '');
      const texture = new T.VideoTexture(video);
      texture.colorSpace = T.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = texture.magFilter = T.LinearFilter;
      texture.wrapS = item.work.videoFlipX ? T.RepeatWrapping : T.ClampToEdgeWrapping;
      texture.repeat.x = item.work.videoFlipX ? -1 : 1;
      texture.offset.x = item.work.videoFlipX ? 1 : 0;
      const source = !high && item.work.previewVideo ? item.work.previewVideo : item.work.media.video;
      const clips = (Array.isArray(source) ? source : [source]).filter(Boolean);
      const state = {item, video, texture, high, ready:false, framed:false, wanted:false,
        retryAt:0, failed:false, level:0, clips, clipIndex:(item.clipIndex || 0) % clips.length};
      video.addEventListener('loadedmetadata', () => {
        if (item.clipTime && Number.isFinite(video.duration)) video.currentTime = Math.min(item.clipTime, Math.max(0, video.duration - 0.05));
      });
      video.addEventListener('loadeddata', () => { state.ready = state.framed = true; });
      video.addEventListener('error', () => { state.failed = true; });
      video.loop = clips.length <= 1;
      video.addEventListener('ended', () => {
        if (clips.length < 2) return;
        state.clipIndex = (state.clipIndex + 1) % clips.length;
        item.clipTime = 0; state.ready = state.framed = state.wanted = false;
        video.src = clips[state.clipIndex]; video.load();
      });
      video.src = clips[state.clipIndex]; video.load();
      players.set(item.work.id, state);
      return state;
    }
    function closePlayer(state) {
      if (!state) return;
      const {item, video, texture} = state;
      item.clipTime = video.currentTime; item.clipIndex = state.clipIndex;
      video.pause(); video.removeAttribute('src'); video.load();
      if (item.material.map === texture) {
        item.showingVideo = false;
        const asset = item.bound && cache.get(item.bound);
        if (asset?.texture) item.material.map = asset.texture; else resetPlate(item);
      }
      texture.dispose(); players.delete(item.work.id);
    }
    function drivePlayer(item, play, high) {
      let state = players.get(item.work.id);
      if (state?.failed) {
        item.videoFailed = true; closePlayer(state); return;
      }
      if (state && high !== state.high && play) { closePlayer(state); state = null; }
      if (!state && play && started && !item.videoFailed) state = openPlayer(item, high);
      if (!state) return;
      const video = state.video;
      if (!play) {
        state.wanted = false;
        if (!video.paused) video.pause();
      } else if (state.ready && !state.wanted && performance.now() >= state.retryAt) {
        state.wanted = true;
        video.play().catch(() => { state.wanted = false; state.retryAt = performance.now() + 2000; });
      }
      const audible = play && high && root.STUDIO_AUDIBLE !== false && navigator.userActivation?.hasBeenActive !== false;
      state.level = audible ? state.level + (proximityGain(item) - state.level) * 0.12 : 0;
      if (state.level < 0.001) state.level = 0;
      if (video.volume !== state.level) video.volume = state.level;
      const muted = state.level === 0;
      if (video.muted !== muted) video.muted = muted;
      if (play && state.framed && item.material.map !== state.texture) {
        item.showingVideo = true;
        item.material.map = state.texture;
        item.material.color.set(0xffffff); item.material.opacity = 1;
      }
    }

    function projectedPixels(item, camera, focalPixels) {
      const height = item.mesh.userData.height || (item.mesh.geometry?.parameters?.height || 0.9) * item.mesh.scale.y;
      const dist = Math.max(0.8, camera.position.distanceTo(item.group.position));
      return height * focalPixels / dist;
    }

    function nearestItem() {
      let best = null;
      for (const item of items) if (!best || item.dist < best.dist) best = item;
      return best;
    }

    function viewingPlan(id, terrain) {
      const item = items.find(entry => entry.work.id === id);
      if (!item) return null;
      const art = new T.Box3().setFromObject(item.group);
      const label = opts.labels?.find(node => node.name === 'work-label-' + id);
      label?.updateWorldMatrix(true, false);
      const text = label ? new T.Box3().setFromObject(label) : new T.Box3();
      const proxy = item.mesh.getWorldPosition(new T.Vector3());
      if (item.work.kind === 'piece') {
        const diameter = item.work.piece.size * Math.sqrt(3);
        art.setFromCenterAndSize(proxy, new T.Vector3().setScalar(diameter));
      } else if (art.isEmpty()) {
        proxy.y += 4;
        art.setFromCenterAndSize(proxy, new T.Vector3(5, 8, 5));
      }
      // Read the tower's entrance and label together at a useful scale.
      if (item.work.kind === 'model') art.max.y = Math.min(art.max.y, art.min.y + 9);
      const focus = art.clone().union(text).getCenter(new T.Vector3());
      const corners = [];
      const sightTargets = [];
      for (const box of [art, text]) {
        if (box.isEmpty()) continue;
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) {
          for (const z of [box.min.z, box.max.z]) corners.push(new T.Vector3(x, y, z).sub(focus));
        }
        const center = box.getCenter(new T.Vector3());
        sightTargets.push(center);
        if (box === text) {
          sightTargets.push(new T.Vector3(box.min.x, box.min.y + .12, center.z),
            new T.Vector3(box.max.x, box.min.y + .12, center.z));
        }
      }

      const vertical = Math.tan(opts.camera.fov * Math.PI / 360);
      const horizontal = vertical * opts.camera.aspect;
      const slope = new T.Vector3();
      const tower = root.STUDIO_CLING?.flightBounds;
      let best = null;
      for (const yaw of [.13, .38, -.18, .71, -.52, 1.1, -.94, Math.PI]) {
        const forward = new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new T.Vector3(forward.z, 0, -forward.x);
        let landing = null;
        for (const distance of [4.2, 6.5, 9, 12, 16, 20, 24, 29, 34]) {
          for (const side of [0, -2.5, 2.5, -5, 5]) {
            const x = focus.x + forward.x * distance + right.x * side;
            const z = focus.z + forward.z * distance + right.z * side;
            if (tower && x >= tower.min.x && x <= tower.max.x && z >= tower.min.z && z <= tower.max.z) continue;
            const y = terrain.sample(x, z, slope);
            if (!Number.isFinite(y) || slope.y < .72 || terrain.waterAt(x, z, y)) continue;
            const score = Math.abs(distance - 5.5) + Math.abs(side) * .45 + (1 - slope.y) * 6;
            if (!landing || score < landing.score) landing = {x, z, score};
          }
        }
        if (!landing) continue;
        for (const pitch of [.07, .20, .36, .54]) {
          const eyeDirection = forward.clone().multiplyScalar(Math.cos(pitch));
          eyeDirection.y = Math.sin(pitch);
          const up = eyeDirection.clone().cross(right);
          let distance = 3;
          for (const corner of corners) {
            const extent = Math.max(Math.abs(corner.dot(right)) / (horizontal * .90),
              Math.abs(corner.dot(up)) / (vertical * .83));
            distance = Math.max(distance, extent + corner.dot(eyeDirection) + .25);
          }
          const eye = focus.clone().addScaledVector(eyeDirection, distance);
          if (eye.y < terrain.sample(eye.x, eye.z) + .45) continue;
          let blocked = 0;
          for (const point of sightTargets) for (let i = 1; i < 10; i++) {
            const t = i / 10;
            const x = T.MathUtils.lerp(eye.x, point.x, t);
            const y = T.MathUtils.lerp(eye.y, point.y, t);
            const z = T.MathUtils.lerp(eye.z, point.z, t);
            if (terrain.sample(x, z) > y - .14) blocked++;
          }
          const score = blocked * 20 + distance * .14 + landing.score * .19 + Math.abs(yaw - .13) * 2 + pitch * 3;
          if (!best || score < best.score) best = {x: landing.x, z: landing.z, eye, focus, yaw, score};
        }
      }
      return best;
    }

    // Meshes that stand for the shader variants plates switch between, so the
    // page can compile them up front together with the rest of the scene.
    function warmGroup() {
      const warm = new T.Group();
      warm.name = 'preview-warm';
      const geometry = new T.PlaneGeometry(1, 1);
      const sample = items.find(item => item.work.media) || items.find(item => item.plate);
      if (!sample) return warm;
      const videoMat = plateMaterial(sample.work);
      videoMat.map = new T.VideoTexture(document.createElement('video'));
      videoMat.map.colorSpace = T.SRGBColorSpace;
      warm.add(new T.Mesh(geometry, videoMat));
      warm.userData.dispose = () => { geometry.dispose(); videoMat.map.dispose(); videoMat.dispose(); };
      return warm;
    }

    return {
      cache,
      viewingPlan,
      pause() {
        for (const state of players.values()) { state.video.pause(); state.wanted = false; }
        for (const item of items) item.live?.instance?.pause();
      },
      warmGroup,
      focus() { return (engaged || nearestItem())?.work.id || 0; },
      // While the loading note is still up: start the live works within reach of the
      // starting point, so their one-time setup never stalls the walk. Resolves when
      // they are ready, or after `wait` ms whatever happens.
      preloadNear(x, z, wait = 8000) {
        const near = items.filter(item => item.work.live && !item.live &&
          Math.hypot(item.work.x - x, item.work.z - z) < PREPARE);
        if (!near.length) return Promise.resolve();
        return Promise.race([
          Promise.all(near.map(startLive)),
          new Promise(resolve => setTimeout(resolve, wait))
        ]);
      },
      // The work whose video is on screen right now, if it carries a sky timeline.
      playback() {
        for (const {wanted, item, video} of players.values()) {
          if (wanted && item.work.sky) return {work:item.work, time:video.currentTime, duration:video.duration, dist:item.dist};
        }
        return null;
      },
      press(clientX, clientY) {
        const rect = opts.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, opts.camera);
        const groups = items.filter(item => item.work.kind !== 'piece' || item.mesh.visible).map(item => item.group);
        const hits = raycaster.intersectObjects([...groups, ...(opts.labels || [])], true);
        engaged = null;
        if (hits.length) {
          let obj = hits[0].object;
          while (obj) {
            if (obj.userData && obj.userData.preview) {
              engaged = items.find(item => item.work.id === obj.userData.preview) || null;
              break;
            }
            obj = obj.parent;
          }
        }
        if (!engaged) return null;
        return {
          id: engaged.work.id,
          x: engaged.work.x,
          z: engaged.work.z,
          lookX: engaged.group.position.x,
          lookZ: engaged.group.position.z,
          link: hits[0].object === engaged.mesh || hits[0].object.userData.opensWorkLink ? engaged.work.link : null
        };
      },
      arm() {
        started = true;
        loads.arm();
      },
      update(now, dt, location, velocity, camera, hidden, viewedId) {
        if (hidden) {
          for (const state of players.values()) { state.video.pause(); state.wanted = false; }
          for (const item of items) item.live?.instance?.pause();
          return;
        }
        const viewHeight = opts.canvas.clientHeight || 1;
        const focalPixels = viewHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
        camera.updateMatrixWorld();
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(viewProjection);
        for (const item of items) {
          item.dist = Math.hypot(item.work.x - location.x, item.work.z - location.z);
          item.pixels = projectedPixels(item, camera, focalPixels);
          let inView = false;
          if (item.plate && item.pixels >= 8) {
            item.mesh.updateWorldMatrix(true, false);
            inView = frustum.intersectsObject(item.mesh);
          } else if (item.work.kind === 'piece' && item.pixels >= 8) {
            item.mesh.getWorldPosition(pieceBounds.center);
            pieceBounds.radius = item.work.piece.size * Math.sqrt(3) / 2 + 0.1;
            inView = frustum.intersectsSphere(pieceBounds);
          }
          if (inView) item.lastVisible = now;
          item.visible = inView || now - item.lastVisible < 350;
        }
        if (engaged && engaged.dist > RELEASE) engaged = null;
        const viewed = viewedId ? items.find(item => item.work.id === viewedId) : null;
        const focus = viewed || engaged || nearestItem();
        const sharp = !!(focus && (focus === viewed || focus === engaged || focus.pixels >= SHARP_PIXELS || focus.dist < PREPARE));

        for (const state of players.values()) {
          if (!state.item.visible && now - state.item.lastVisible > 15000) closePlayer(state);
        }

        const clipDue = now - lastClipDraw >= 1000 / CLIP_FPS;
        if (clipDue) lastClipDraw = now;
        for (const item of items) {
          const playing = item.visible;
          if (item.piece) drivePiece(item, playing, now);
          if (!item.plate) {
            if (playing && item.work.kind === 'solid') item.mesh.rotation.y += dt * 0.7;
            continue;
          }
          const want = sharp && item === focus ? 'high' : 'low';
          const tier = cache.has(item.work.id + ':' + want) ? want : 'low';
          if (cache.has(item.work.id + ':' + tier)) {
            if (item.tier !== tier) bind(item, tier);
            else if (item.bound) cache.touch(item.bound);
          }
          const liveWanted = playing && !!item.work.live && !item.liveFailed &&
            (!item.work.media?.video || (item === focus && item.dist < PLAY + 2));
          if (item.work.live) driveLive(item, liveWanted, now);
          const liveReady = liveWanted && item.live?.instance?.ready && !item.live.instance.failed;
          if (item.work.media?.video) {
            const existing = players.get(item.work.id);
            const high = item === viewed || item.dist < (existing?.high ? PLAY + 4 : PLAY);
            drivePlayer(item, playing && !liveReady, high);
          }
          if (playing && clipDue && item.work.kind === 'clip') {
            const asset = cache.get(item.work.id + ':' + item.tier);
            if (asset && asset.canvas) {
              api.draw(asset.canvas, item.work, now);
              asset.texture.needsUpdate = true;
            }
          }
        }
        if (!started) return;
        // Thumbnails: everything gets one, nearest first, one at a time.
        let next = null;
        for (const item of items) {
          if (!item.plate) continue;
          const key = item.work.id + ':low';
          if (cache.has(key) || loads.queued(key)) continue;
          if (!next || item.dist < next.dist) next = item;
        }
        if (next) loads.request(next.work, 'low', next.dist);
        if (sharp && focus && focus.plate && !cache.has(focus.work.id + ':high')) {
          loads.request(focus.work, 'high', focus.dist);
        }
      }
    };
  }

  api.create = create;
})(window);
