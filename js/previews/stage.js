// One quiet preview stands at each work.
//
// Distances (world units from the work's site):
//   far              low-resolution poster or stand-in
//   < PREPARE        sharp poster; the work's video starts buffering
//   < PLAY           the video (or animated stand-in) plays
//   > RELEASE        the video element is torn down
// Only the focused work (nearest, or the one just clicked) gets a video,
// so at most one decoder is ever alive no matter how many works have clips.
(function (root) {
  'use strict';

  const api = root.StudioPreview;
  const PLAY = 12;
  const PREPARE = 30;
  const RELEASE = 40;
  const SHARP_PIXELS = 42;
  const BUDGET = 24 * 1024 * 1024;
  const CLIP_FPS = 30;

  function create(opts) {
    const T = opts.T;
    const cache = api.createCache(BUDGET);
    const loads = api.createLoader(T, cache, opts.renderer);
    const items = [];
    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    let started = false;
    let engaged = null;
    let player = null;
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
        depthWrite: !media,
        alphaTest: media ? 0.005 : 0,
        toneMapped: !media,
        side: T.DoubleSide
      });
    }

    const PLATE_WIDTH = 5.68;

    for (const mount of opts.mounts) {
      const work = api.describe(mount);
      const group = new T.Group();
      group.name = 'preview-' + work.id;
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
      } else if (work.kind === 'solid') {
        const color = new T.Color().setStyle('hsl(' + ((work.id * 47) % 360) + ' 28% 42%)');
        material = new T.MeshStandardMaterial({color, roughness: 0.72, metalness: 0.02});
        mesh = new T.Mesh(new T.BoxGeometry(0.62, 0.78 + (work.id % 3) * 0.08, 0.62), material);
        mesh.position.y = 0.5;
        mesh.castShadow = true;
      } else {
        material = plateMaterial(work);
        const aspect = work.aspect || 1.42 / 1.02;
        const plateHeight = PLATE_WIDTH / aspect;
        mesh = new T.Mesh(new T.PlaneGeometry(PLATE_WIDTH, plateHeight), material);
        foot = work.id === 7 ? 3.05 : 0.45;
        mesh.position.y = plateHeight * 0.5 + foot;
        mesh.rotation.y = Math.PI;
        if (work.media) mesh.renderOrder = 3;
      }
      mesh.name = 'preview-hit-' + work.id;
      mesh.userData.preview = work.id;
      group.add(mesh);
      opts.scene.add(group);
      items.push({
        work, group, mesh, material, foot,
        plate: !!material && work.kind !== 'solid',
        fitted: !!work.aspect,
        dist: Infinity, pixels: 0, tier: null, bound: null, showingVideo: false
      });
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
      const height = PLATE_WIDTH / aspect;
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

    // ---- the single video player -------------------------------------
    function openPlayer(item) {
      const video = document.createElement('video');
      video.muted = video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.setAttribute('playsinline', '');
      video.setAttribute('muted', '');
      const texture = new T.VideoTexture(video);
      texture.colorSpace = T.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = T.LinearFilter;
      texture.magFilter = T.LinearFilter;
      const state = {item, video, texture, ready: false, framed: false, wanted: false, retryAt: 0, failed: false};
      video.addEventListener('loadeddata', () => { state.ready = true; }, {once: true});
      video.addEventListener('error', () => { state.failed = true; }, {once: true});
      // Swap the plate over only once a real frame exists, never a black one.
      const onFrame = () => { state.framed = true; };
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(onFrame);
      else video.addEventListener('playing', onFrame, {once: true});
      video.src = item.work.media.video;
      video.load();
      return state;
    }

    function closePlayer() {
      if (!player) return;
      const {item, video, texture} = player;
      video.pause();
      video.removeAttribute('src');
      video.load();
      texture.dispose();
      if (item.showingVideo) {
        item.showingVideo = false;
        const asset = item.bound && cache.get(item.bound);
        if (asset && asset.texture) item.material.map = asset.texture;
        else resetPlate(item);
      }
      player = null;
    }

    function drivePlayer(item, play) {
      if (!player || player.item !== item || player.failed) return;
      const video = player.video;
      if (!play) {
        player.wanted = false;
        if (!video.paused) video.pause();
      } else if (player.ready && !player.wanted && performance.now() >= player.retryAt) {
        player.wanted = true;
        video.play().catch(() => { if (player) { player.wanted = false; player.retryAt = performance.now() + 2000; } });
      }
      const show = play && player.framed;
      if (show && !item.showingVideo) {
        item.showingVideo = true;
        item.material.map = player.texture;
        item.material.color.set(0xffffff);
        item.material.opacity = 1;
      } else if (!show && item.showingVideo) {
        item.showingVideo = false;
        const asset = item.bound && cache.get(item.bound);
        if (asset && asset.texture) item.material.map = asset.texture;
      }
    }

    function projectedPixels(item, camera, viewHeight) {
      const height = item.mesh.userData.height || (item.mesh.geometry?.parameters?.height || 0.9) * item.mesh.scale.y;
      const dist = Math.max(0.8, camera.position.distanceTo(item.group.position));
      return height / (2 * Math.tan(camera.fov * Math.PI / 360) * dist) * viewHeight;
    }

    function nearestItem() {
      let best = null;
      for (const item of items) if (!best || item.dist < best.dist) best = item;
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
      warmGroup,
      focus() { return (engaged || nearestItem())?.work.id || 0; },
      press(clientX, clientY) {
        const rect = opts.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, opts.camera);
        const hits = raycaster.intersectObjects(items.map(item => item.group), true);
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
          x: engaged.work.x,
          z: engaged.work.z,
          lookX: engaged.group.position.x,
          lookZ: engaged.group.position.z
        };
      },
      arm() {
        started = true;
        loads.arm();
      },
      update(now, dt, location, velocity, camera, hidden) {
        if (hidden) {
          if (player && !player.video.paused) player.video.pause();
          if (player) player.wanted = false;
          return;
        }
        const viewHeight = opts.canvas.clientHeight || 1;
        for (const item of items) {
          item.dist = Math.hypot(item.work.x - location.x, item.work.z - location.z);
          item.pixels = projectedPixels(item, camera, viewHeight);
          if (item.plate && item.dist < 160) {
            item.group.lookAt(camera.position.x, item.group.position.y, camera.position.z);
          }
        }
        if (engaged && engaged.dist > RELEASE) engaged = null;
        const focus = engaged || nearestItem();
        const sharp = !!(focus && (focus === engaged || focus.pixels >= SHARP_PIXELS || focus.dist < PREPARE));

        // Keep the one video with the focused work; drop it when that changes.
        // A player is only replaced when another work actually wants it, so
        // standing between two works never makes the video flicker in and out.
        const wantsVideo = !!(focus && focus.work.media && focus.work.media.video && started &&
          !focus.videoFailed && (focus === engaged || focus.dist < PREPARE));
        if (player && player.failed) player.item.videoFailed = true;
        if (player && (player.failed || player.item.dist > RELEASE || (wantsVideo && player.item !== focus))) closePlayer();
        if (wantsVideo && !player) player = openPlayer(focus);

        const clipDue = now - lastClipDraw >= 1000 / CLIP_FPS;
        if (clipDue) lastClipDraw = now;
        for (const item of items) {
          const playing = item === focus && (item.dist < PLAY || item === engaged);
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
          if (item.work.media && item.work.media.video) drivePlayer(item, playing);
          if (playing && clipDue && item.work.kind === 'clip' && item.tier === 'high') {
            const asset = cache.get(item.work.id + ':high');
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
