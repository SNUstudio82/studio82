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
  // Default sound distances [starts to be heard, loudest] for any work that makes a sound.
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

    // Frosted glass cards behind a transparent work: one quad, one cheap shader. No real
    // backdrop blur (that would need an extra render pass); a milky body, a brighter top,
    // a diagonal sheen, a fine frost grain, a bright inner rim and a soft drop shadow
    // carry the look.
    function glassPanel(spec, width, height) {
      const pad = 0.16;
      const cards = spec.cards.slice(0, 4).map(([u0, v0, u1, v1]) => new T.Vector4(
        ((u0 + u1) / 2 - 0.5) * width, (0.5 - (v0 + v1) / 2) * height, (u1 - u0) / 2 * width, (v1 - v0) / 2 * height));
      while (cards.length < 4) cards.push(new T.Vector4(0, 0, 0, 0));
      const material = new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
        uniforms: {cards: {value: cards}, count: {value: Math.min(4, spec.cards.length)}, radius: {value: spec.radius || 0.1}},
        vertexShader: `varying vec2 vPos;
          void main(){vPos=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
        fragmentShader: `varying vec2 vPos; uniform vec4 cards[4]; uniform int count; uniform float radius;
          float box(vec2 p, vec2 b, float r){vec2 q=abs(p)-b+r;return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;}
          float grain(vec2 p){return fract(sin(dot(floor(p),vec2(12.9898,78.233)))*43758.5453);}
          void main(){
            float d=1e3; vec2 local=vec2(0.0);
            for(int i=0;i<4;i++){
              if(i>=count) break;
              float di=box(vPos-cards[i].xy,cards[i].zw,radius);
              if(di<d){d=di;local=(vPos-cards[i].xy)/cards[i].zw;}
            }
            float inside=1.0-smoothstep(-0.008,0.008,d);
            float rim=(1.0-smoothstep(0.0,0.035,-d))*inside;
            float sheen=(1.0-smoothstep(0.0,0.42,abs(local.x*0.55-local.y*0.85+0.35)))*0.09;
            float body=0.5+0.12*(local.y*0.5+0.5)+(grain(vPos*260.0)-0.5)*0.035;
            vec3 colour=mix(vec3(0.955,0.972,0.982),vec3(1.0),clamp(rim*0.85+sheen*2.0,0.0,1.0));
            float alpha=inside*(body+sheen)+rim*0.3;
            float shadow=(1.0-inside)*0.11*exp(-max(d,0.0)/0.07);
            colour=mix(colour,vec3(0.15,0.21,0.24),shadow/max(alpha+shadow,1e-4));
            gl_FragColor=vec4(colour,min(1.0,alpha+shadow));
          }`
      });
      const glass = new T.Mesh(new T.PlaneGeometry(width + pad * 2, height + pad * 2), material);
      glass.name = 'preview-glass';
      // Just behind the work: the plate is turned half a revolution, so its local +z faces away.
      glass.position.z = 0.04;
      glass.renderOrder = 2;
      return glass;
    }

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
        const plateWidth = work.width || PLATE_WIDTH;
        const plateHeight = plateWidth / aspect;
        mesh = new T.Mesh(new T.PlaneGeometry(plateWidth, plateHeight), material);
        // Works on the water float high like the lake work (7), clear of their number label.
        foot = work.foot != null ? work.foot : afloat ? 3.05 : 0.45;
        mesh.position.y = plateHeight * 0.5 + foot;
        // No half-turn here: group.lookAt already points the plate's front (+Z) at the camera,
        // and turning it again showed every poster and video mirrored from behind.
        if (work.media) mesh.renderOrder = 3;
        if (work.glass) mesh.add(glassPanel(work.glass, plateWidth, plateHeight));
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
                depthWrite: false,
                toneMapped: false,
                side: T.DoubleSide
              })
            );
            overlay.name = 'preview-overlay-' + work.id;
            // Keep the artwork image floating above the piece on world Y, not pasted on the plate.
            const lift = Math.max(0.2, work.overlay.lift ?? 0.8);
            overlay.position.set(0, mesh.position.y + plateHeight * 0.5 + lift, 0);
            overlay.renderOrder = 5;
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
        live: null, piece: null
      };
      items.push(item);
      if (work.piece) addPiece(item);
    }

    // ---- a 3D piece standing beside the plate (박주찬's cube) ---------
    // It turns with the plate, so it always stands at the plate's right as seen.
    // Its animation holds at the first frame until the work's preview plays.
    function addPiece(item) {
      const spec = item.work.piece;
      const holder = new T.Group();
      holder.name = 'preview-piece-' + item.work.id;
      holder.position.set(spec.at?.[0] ?? 3, (spec.at?.[1] ?? 1.6) + item.foot, spec.at?.[2] ?? 0.4);
      item.group.add(holder);
      api.loadGlb(T, spec.model).then(({scene, clips}) => {
        const box = new T.Box3().setFromObject(scene);
        const size = box.getSize(new T.Vector3());
        scene.scale.setScalar((spec.size || 1.5) / Math.max(size.x, size.y, size.z, 1e-6));
        scene.position.sub(box.getCenter(new T.Vector3()).multiplyScalar(scene.scale.x));
        scene.traverse(part => {
          if (!part.isMesh) return;
          part.userData.preview = item.work.id;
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

    // Only while its preview plays does the piece move at all: roll and float. Otherwise it
    // rests in its first pose (the cipher), its matrices frozen, and far off it is not drawn
    // (the plate's picture already shows it), so it costs nothing until you come close.
    const PIECE_FAR = 45;
    function freezePiece(model, frozen) {
      // Settle the pose first, then stop recomputing it; the plate turning still carries it along.
      if (frozen) model.traverse(part => { part.matrixAutoUpdate = true; });
      if (frozen) model.updateMatrixWorld(true);
      model.traverse(part => { part.matrixAutoUpdate = !frozen; });
    }
    function drivePiece(item, play, dt, now) {
      const piece = item.piece;
      if (!piece) return;
      const model = piece.holder.children[0];
      const visible = play || item.dist < PIECE_FAR;
      if (piece.holder.visible !== visible) piece.holder.visible = visible;
      if (play) {
        if (!piece.moving) { piece.moving = true; freezePiece(model, false); }
        piece.mixer.update(dt);
        // A slow float, so it reads as an object held in the air, not a sign.
        model.position.y = Math.sin(now * 0.0011 + piece.bob) * 0.06;
      } else if (piece.moving) {
        piece.moving = false;
        piece.mixer.setTime(0);
        model.position.y = 0;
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

    function driveLive(item, play, now) {
      if (!item.live) {
        if (!started || item.dist > PREPARE || item.liveFailed) return;
        startLive(item);
        return;
      }
      const work = item.work;
      const instance = item.live.instance;
      // Failed (or too heavy here): back to the poster, and the work's video takes over if it has one.
      // Walked away: works that can be torn down (박동원's frame) are, and come back fresh.
      const failedNow = instance && instance.failed;
      if (failedNow || (instance && instance.dispose && item.dist > RELEASE && !play)) {
        if (item.showingVideo) {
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
      if (item.dist < PREPARE) instance.prepare();
      const show = play && instance.ready;
      if (show) {
        instance.play();
        // Same rule as a video's sound: silent where playing starts, loudest up close.
        const [far, near] = work.hear || HEAR;
        const reach = Math.min(far, PLAY);
        const gain = 1 - T.MathUtils.smoothstep(item.dist, Math.min(near, reach - 1), reach);
        if (instance.frame(now, gain)) item.live.texture.needsUpdate = true;
        if (!item.showingVideo) {
          item.showingVideo = true;
          item.live.texture.needsUpdate = true;
          item.material.map = item.live.texture;
          item.material.color.set(0xffffff);
          item.material.opacity = 1;
        }
      } else {
        instance.pause();
        if (item.showingVideo) {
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

    // ---- the single video player -------------------------------------
    function openPlayer(item) {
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
      texture.minFilter = T.LinearFilter;
      texture.magFilter = T.LinearFilter;
      const list = Array.isArray(item.work.media.video) ? item.work.media.video : [item.work.media.video];
      const clips = list.filter(Boolean);
      const state = {item, video, texture, ready: false, framed: false, wanted: false, retryAt: 0, failed: false, clips, clipIndex: 0};
      video.addEventListener('loadeddata', () => { state.ready = true; }, {once: true});
      video.addEventListener('error', () => { state.failed = true; }, {once: true});
      // Swap the plate over only once a real frame exists, never a black one.
      const onFrame = () => { state.framed = true; };
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(onFrame);
      else video.addEventListener('playing', onFrame, {once: true});
      video.loop = state.clips.length <= 1;
      if (state.clips.length > 1) {
        video.addEventListener('ended', () => {
          if (!player || player !== state || !state.clips.length) return;
          state.clipIndex = (state.clipIndex + 1) % state.clips.length;
          state.ready = false;
          state.framed = false;
          video.src = state.clips[state.clipIndex];
          video.load();
          if (state.wanted) {
            video.play().catch(() => { state.wanted = false; state.retryAt = performance.now() + 800; });
          }
        });
      }
      video.src = state.clips[0] || '';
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
      // Every video is heard from where it stands: louder up close, fading out as you walk
      // away (videos without a sound track simply stay silent). Silent with the site's sound
      // off, and only after the visitor has touched the page (unmuting before that makes the
      // browser stop the video). The fade ends where the video stops playing, so the sound
      // never cuts off mid-volume, and it eases so a step never jumps the level.
      {
        const allowed = play && window.STUDIO_AUDIBLE !== false && navigator.userActivation?.hasBeenActive !== false;
        const [far, near] = item.work.hear || HEAR;
        const reach = Math.min(far, PLAY);
        const target = allowed ? 1 - T.MathUtils.smoothstep(item.dist, Math.min(near, reach - 1), reach) : 0;
        player.level = (player.level || 0) + (target - (player.level || 0)) * 0.12;
        if (target === 0 && player.level < 0.005) player.level = 0;
        if (player.level > 0.001) {
          if (video.muted) video.muted = false;
          video.volume = Math.min(1, player.level);
        } else if (!video.muted) video.muted = true;
      }
      const show = play && player.framed;
      if (show && !item.showingVideo) {
        item.showingVideo = true;
        // Keep posters untouched; mirror only the playing video on selected works.
        player.texture.wrapS = item.work.videoFlipX ? T.RepeatWrapping : T.ClampToEdgeWrapping;
        player.texture.repeat.x = item.work.videoFlipX ? -1 : 1;
        player.texture.offset.x = item.work.videoFlipX ? 1 : 0;
        player.texture.needsUpdate = true;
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
        if (!player || !player.item.showingVideo || !player.item.work.sky) return null;
        const video = player.video;
        return {work: player.item.work, time: video.currentTime, duration: video.duration, dist: player.item.dist};
      },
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
          for (const item of items) item.live?.instance?.pause();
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
        // A live work plays its video only as a stand-in, when its code could not run.
        const wantsVideo = !!(focus && focus.work.media && focus.work.media.video && started &&
          (!focus.work.live || focus.liveFailed) &&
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
          if (item.work.live) driveLive(item, playing, now);
          if (item.work.piece) drivePiece(item, playing, dt, now);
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
