// Visible works keep moving. Distant videos use small 384px / 12fps copies;
// only nearby work uses the original. Offscreen and hidden-tab work pauses.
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
    const textureLoader = new T.TextureLoader();
    const items = [];
    const raycaster = new T.Raycaster();
    const pointer = new T.Vector2();
    const linkProjection = new T.Vector3();
    let started = false;
    let engaged = null;
    let mediaFocus = null;
    const players = new Map();
    const frustum = new T.Frustum();
    const workBounds = new T.Sphere();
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
        depthWrite: !work.packedAlphaVideo,
        alphaTest: media ? 0.02 : 0,
        toneMapped: !media,
        side: T.DoubleSide,
        forceSinglePass: work.packedAlphaVideo || work.dropletPaper
      });
    }

    function usePackedVideoAlpha(mesh) {
      const material = mesh.material;
      const inset = {value: 0};
      const mapFragment = T.ShaderChunk.map_fragment.replace(
        'vec4 sampledDiffuseColor = texture2D( map, vMapUv );',
        `vec4 sampledDiffuseColor;
        if (packedVideoInset > 0.0) {
          // VideoTexture flips Y. The top half contains color, the bottom half contains the mask.
          float row = mix(packedVideoInset, 0.5 - packedVideoInset, vMapUv.y);
          vec3 rgb = texture2D(map, vec2(vMapUv.x, row + 0.5)).rgb;
          float alpha = texture2D(map, vec2(vMapUv.x, row)).r;
          sampledDiffuseColor = vec4(rgb, alpha);
        } else {
          sampledDiffuseColor = texture2D(map, vMapUv);
        }`
      );
      material.onBeforeCompile = shader => {
        shader.uniforms.packedVideoInset = inset;
        shader.fragmentShader = 'uniform float packedVideoInset;\n' +
          shader.fragmentShader.replace('#include <map_fragment>', mapFragment);
      };
      mesh.onBeforeRender = () => {
        const map = material.map;
        const height = map?.isVideoTexture ? map.image.videoHeight : 0;
        inset.value = height ? 0.5 / height : 0;
      };
    }

    function useDropletPaper(material) {
      const ink = {value: new T.Color(0x14283a)};
      const mapFragment = T.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;', `
        float pencil = dropletPaperAlpha(sampledDiffuseColor.rgb, vMapUv, 0.925, 0.075, 0.36);
        diffuseColor *= vec4(mix(sampledDiffuseColor.rgb * 0.45, dropletInk, 0.8), min(1.0, pencil * 1.2));`
      );
      material.onBeforeCompile = shader => {
        shader.uniforms.dropletInk = ink;
        shader.fragmentShader = 'uniform vec3 dropletInk;\n' + root.StudioDropletPaperAlpha + '\n' +
          shader.fragmentShader.replace('#include <map_fragment>', mapFragment);
      };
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
      glass.position.z = -0.025;

      return glass;
    }

    function darkFog(group, width, height, centerY, strength) {
      const eye = new T.Vector3();
      const material = new T.ShaderMaterial({
        transparent: true, depthWrite: false, side: T.BackSide, toneMapped: false, fog: true,
        uniforms: {...T.UniformsUtils.clone(T.UniformsLib.fog), eye: {value: eye}, strength: {value: strength}},
        vertexShader: `#include <fog_pars_vertex>
          attribute float groundClearance;
          varying vec3 surface;
          varying float floorFade;
          void main(){
            surface=position;
            floorFade=smoothstep(0.2,2.2,groundClearance);
            vec4 mvPosition=modelViewMatrix*vec4(position,1.0);
            gl_Position=projectionMatrix*mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `#include <fog_pars_fragment>
          uniform vec3 eye;
          uniform float strength;
          varying vec3 surface;
          varying float floorFade;
          float grain(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
          float noise(vec2 p){
            vec2 cell=floor(p), f=fract(p);
            f=f*f*(3.0-2.0*f);
            return mix(mix(grain(cell),grain(cell+vec2(1.0,0.0)),f.x),
              mix(grain(cell+vec2(0.0,1.0)),grain(cell+vec2(1.0)),f.x),f.y);
          }
          float puff(vec3 origin,vec3 ray,vec3 center,vec3 size){
            vec3 offset=(origin-center)/size;
            vec3 direction=ray/size;
            float rate=dot(direction,direction);
            float along=-dot(offset,direction)/rate;
            vec3 nearest=offset+direction*along;
            float radiusSquared=dot(nearest,nearest);
            float halfSpan=sqrt(max(0.0,1.0-radiusSquared)/rate);
            float span=max(0.0,along+halfSpan)-max(0.0,along-halfSpan);
            return span*(1.0-smoothstep(0.0,1.0,radiusSquared));
          }
          void main(){
            vec3 ray=normalize(surface-eye);
            vec3 closest=eye-ray*dot(eye,ray);
            vec2 grainUV=closest.xy+closest.z*vec2(0.55,0.31);
            vec2 warp=vec2(noise(grainUV*4.8),noise(grainUV.yx*5.1+vec2(2.7,6.2)))-0.5;
            vec3 origin=eye+vec3(warp*0.18,0.0);
            // Offset the lobes in depth as well as height so the clumps change with the view.
            float mass=1.05*puff(origin,ray,vec3(0.01,0.055,-0.01),vec3(0.38,0.43,0.39))
              +1.25*puff(origin,ray,vec3(-0.56,-0.12,0.08),vec3(0.34,0.29,0.46))
              +1.40*puff(origin,ray,vec3(-0.29,0.20,0.27),vec3(0.36,0.40,0.44))
              +1.10*puff(origin,ray,vec3(-0.14,-0.24,-0.24),vec3(0.43,0.32,0.56))
              +1.60*puff(origin,ray,vec3(0.10,0.43,-0.08),vec3(0.36,0.38,0.49))
              +1.30*puff(origin,ray,vec3(0.48,0.17,0.05),vec3(0.42,0.31,0.55))
              +1.10*puff(origin,ray,vec3(0.36,-0.24,0.24),vec3(0.39,0.34,0.48))
              +0.85*puff(origin,ray,vec3(0.31,-0.04,-0.45),vec3(0.42,0.29,0.40));
            float edge=1.0-smoothstep(0.72,1.0,dot(closest,closest));
            float density=mix(0.55,1.22,noise(grainUV*8.2));
            float alpha=(1.0-exp(-mass*density))*edge*strength*floorFade;
            float core=smoothstep(0.12,1.06,mass*density);
            vec3 smoke=mix(vec3(0.29,0.31,0.33),vec3(0.042,0.047,0.053),core);
            #ifdef USE_FOG
              // Pale haze varies across the cloud, with thicker bands low to the horizon.
              float band=noise(grainUV*vec2(2.1,5.0)+vec2(1.7,3.4));
              float low=1.0-smoothstep(-0.55,0.55,closest.y);
              float depth=max(0.0,vFogDepth)*mix(0.56,0.84,mix(band,low,0.42));
              #ifdef FOG_EXP2
                float haze=1.0-exp(-fogDensity*fogDensity*depth*depth);
              #else
                float haze=smoothstep(fogNear,fogFar,depth);
              #endif
              smoke=mix(smoke,fogColor,haze);
              alpha*=mix(1.0,0.55,haze);
            #endif
            gl_FragColor=vec4(smoke,alpha);
          }`
      });
      const geometry = new T.SphereGeometry(1, 32, 20);
      const volume = new T.Mesh(geometry, material);
      volume.name = 'preview-dark-fog';
      volume.scale.set(width * .86, height * .95, width * .54);
      volume.position.y = centerY + height * .07;
      // Fade the proxy before its back face hits the terrain depth buffer.
      const positions = geometry.attributes.position;
      const clearance = new Float32Array(positions.count);
      const point = new T.Vector3();
      group.updateMatrix();
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).multiply(volume.scale).add(volume.position).applyMatrix4(group.matrix);
        const ground = opts.groundAt(point.x, point.z);
        clearance[i] = point.y - (Number.isFinite(ground) ? ground : -1);
      }
      geometry.setAttribute('groundClearance', new T.BufferAttribute(clearance, 1));
      // Composite behind both the art's alpha and the floating labels.
      volume.renderOrder = -1;
      volume.raycast = () => {};
      volume.onBeforeRender = (_renderer, _scene, camera) => {
        volume.worldToLocal(camera.getWorldPosition(eye));
      };
      return volume;
    }

    for (const mount of opts.mounts) {
      const work = api.describe(mount);
      const group = new T.Group();
      group.name = 'preview-' + work.id;
      // A mount is part of the world; orbiting the camera cannot move its children.
      group.rotation.y = work.kind === 'mob' ? 0 : work.yaw;
      const {afloat} = work;
      group.position.set(work.x, work.y, work.z);
      let mesh;
      let material;
      let foot = 0, mob = null;
      if (work.kind === 'mob') {
        mob = api.createMobField({...opts, work});
        mesh = mob.group;
      } else if (work.kind === 'model') {
        mesh = new T.Group();
        mesh.userData.height = work.bounds.height;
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
      } else if (work.kind === 'spatial') {
        mesh = new T.Group();
        mesh.scale.setScalar(work.spatial.scale);
        mesh.userData.height = work.spatial.height;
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
        mesh = new T.Mesh(new T.PlaneGeometry(plateWidth, plateHeight), material);
        if (work.packedAlphaVideo) usePackedVideoAlpha(mesh);
        if (work.dropletPaper) useDropletPaper(material);
        // Works on the water float high like the lake work (7), clear of their number label.
        foot = work.foot != null ? work.foot : afloat ? 3.05 : 0.45;
        mesh.position.y = plateHeight * 0.5 + foot;
        // The panel keeps its mount's fixed direction in the exhibition.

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
                depthWrite: true,
                alphaTest: 0.02,
                toneMapped: false,
                side: T.DoubleSide
              })
            );
            overlay.name = 'preview-overlay-' + work.id;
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
      if (work.darkFog) {
        const {width, height} = mesh.geometry.parameters;
        group.add(darkFog(group, width, height, mesh.position.y, work.darkFog));
      }
      opts.scene.add(group);
      const item = {
        work, group, mesh, material, foot, mob,
        plate: !!material && work.kind !== 'solid',
        fitted: !!work.aspect,
        dist: Infinity, pixels: 0, tier: null, bound: null, showingVideo: false,
        live: null, piece: null, visible: false, lastVisible: 0, lastLiveFrame: 0
      };
      items.push(item);
      if (work.piece) addPiece(item);
    }

    // The piece's animation runs on the exhibition clock.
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
          item.piece = {holder, mixer, actions, baseY: scene.position.y, bob: Math.random() * 6, moving: false};
        });
      }).catch(error => console.warn(error));
    }

    // Freeze the last pose when the piece leaves view and hide it at a distance.
    const PIECE_FAR = 45;
    function freezePiece(model, frozen) {
      // Settle the pose before suspending local transform updates.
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
        model.position.y = piece.baseY + Math.sin(now * 0.0011 + piece.bob) * 0.06;
      } else if (piece.moving) {
        piece.moving = false;
        freezePiece(model, true);
      }
    }

    // Live works supply either an object in the field or a canvas for a plate.
    function startLive(item) {
      const work = item.work;
      item.live = {instance: null, texture: null};
      return import('./' + work.live).then(module => {
        const instance = module.create(T);
        return Promise.resolve(instance.whenReady).then(() => instance.warm?.()).then(() => {
          if (instance.failed) { item.liveFailed = true; instance.dispose?.(); return; }
          item.live.instance = instance;
          if (instance.object) {
            item.mesh.add(instance.object);
            return;
          }
          const texture = new T.CanvasTexture(instance.canvas);
          texture.colorSpace = T.SRGBColorSpace;
          texture.minFilter = T.LinearFilter;
          texture.generateMipmaps = false;
          item.live.texture = texture;
        });
      }).catch(error => { item.liveFailed = true; console.warn(work.live, error); });
    }

    function driveLive(item, play, now) {
      const work = item.work;
      if (!item.live) {
        const prepareSpatial = work.spatial && item.dist < PREPARE;
        if (!started || (!play && !prepareSpatial) || item.liveFailed) return;
        startLive(item);
        return;
      }
      const {instance, texture} = item.live;
      // Failed (or too heavy here): back to the poster, and the work's video takes over if it has one.
      // Walked away: works that can be torn down (박동원's frame) are, and come back fresh.
      const failedNow = instance && instance.failed;
      if (failedNow || (instance?.canvas && instance.dispose && item.dist > RELEASE && !play)) {
        if (texture && item.material.map === texture) {
          item.showingVideo = false;
          const asset = item.bound && cache.get(item.bound);
          if (asset && asset.texture) item.material.map = asset.texture;
          else resetPlate(item);
        }
        instance.pause();
        instance.dispose?.();
        if (instance.object) item.mesh.remove(instance.object);
        texture?.dispose();
        item.live = failedNow ? {instance: null, texture: null} : null;
        if (failedNow) item.liveFailed = true;
        return;
      }
      if (!instance || instance.failed) return;
      if (play || item.dist < PREPARE) instance.prepare?.();
      const show = play && instance.ready;
      if (show) {
        instance.play();
        const [far, near] = work.hear || [14, 5];
        const gain = 1 - T.MathUtils.smoothstep(item.dist, near, far);
        const fps = item.dist < PLAY ? 30 : 12;
        if (now - item.lastLiveFrame >= 1000 / fps) {
          item.lastLiveFrame = now;
          if (instance.frame(now, gain) && texture) texture.needsUpdate = true;
        }
        if (texture && item.material.map !== texture) {
          item.showingVideo = true;
          texture.needsUpdate = true;
          item.material.map = texture;
          item.material.color.set(0xffffff);
          item.material.opacity = 1;
        }
      } else {
        instance.pause();
        if (texture && item.material.map === texture) {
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
        retryAt:0, failed:false, clips, clipIndex:(item.clipIndex || 0) % clips.length};
      video.addEventListener('loadedmetadata', () => {
        if (item.clipTime && Number.isFinite(video.duration)) video.currentTime = Math.min(item.clipTime, Math.max(0, video.duration - 0.05));
      });
      const firstFrame = () => { state.ready = state.framed = true; };
      video.addEventListener('loadeddata', firstFrame);
      video.addEventListener('playing', firstFrame);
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
      if (Number.isFinite(video.duration)) item.clipTime = video.currentTime;
      item.clipIndex = state.clipIndex;
      video.pause(); video.removeAttribute('src'); video.load();
      if (item.material.map === texture) {
        item.showingVideo = false;
        const asset = item.bound && cache.get(item.bound);
        if (asset?.texture) item.material.map = asset.texture; else resetPlate(item);
        if (item.work.packedAlphaVideo || item.work.dropletPaper) item.material.needsUpdate = true;
      }
      texture.dispose(); players.delete(item.work.id);
    }
    function drivePlayer(item, play, high) {
      let state = players.get(item.work.id);
      if (state?.failed) {
        if (state.high) item.fullVideoFailed = true;
        else item.previewVideoFailed = true;
        closePlayer(state); state = null;
      }
      const hasPreview = !!item.work.previewVideo;
      const useHigh = !item.fullVideoFailed && (high || !hasPreview || item.previewVideoFailed);
      if (!useHigh && (!hasPreview || item.previewVideoFailed)) return;
      if (state && useHigh !== state.high && play) { closePlayer(state); state = null; }
      if (!state && play && started) state = openPlayer(item, useHigh);
      if (!state) return;
      const video = state.video;
      // Safari may wait for play() before producing loadeddata. Keep the poster until a frame arrives.
      if (!play) {
        state.wanted = false;
        if (!video.paused) video.pause();
      } else if ((state.ready || item.work.packedAlphaVideo) && !state.wanted && performance.now() >= state.retryAt) {
        state.wanted = true;
        video.play().catch(() => { state.wanted = false; state.retryAt = performance.now() + 2000; });
      }
      if (state.ready && item.work.hear) {
        const [far, near] = item.work.hear;
        const allowed = play && high && state.high && window.STUDIO_AUDIBLE !== false && navigator.userActivation?.hasBeenActive !== false;
        const gain = allowed ? 1 - T.MathUtils.smoothstep(item.dist, near, far) : 0;
        video.muted = gain <= 0.001; video.volume = Math.min(1, gain);
      }
      if (play && state.framed && item.material.map !== state.texture) {
        item.showingVideo = true;
        item.material.map = state.texture;
        if (item.work.packedAlphaVideo || item.work.dropletPaper) item.material.needsUpdate = true;
        item.material.color.set(0xffffff); item.material.opacity = 1;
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

    const views = new Map();
    function artworkCorners(item) {
      const {work, mesh, foot} = item;
      let width, depth, bottom, top;
      if (work.bounds) {
        ({width, depth} = work.bounds);
        if (work.kind === 'model') {
          const x = width, z = depth;
          width = x * Math.cos(.4) + z * Math.sin(.4);
          depth = z * Math.cos(.4) + x * Math.sin(.4);
        }
        bottom = 0;
        top = work.bounds.height;
      } else if (work.spatial) {
        width = work.width; depth = work.spatial.depth;
        bottom = 0.6; top = work.spatial.height + 0.6;
      } else if (work.piece) {
        width = depth = work.piece.size * Math.sqrt(3);
        bottom = work.piece.at[1] + foot - width / 2;
        top = bottom + width;
      } else {
        width = mesh.geometry.parameters.width;
        const height = mesh.geometry.parameters.height * mesh.scale.y;
        depth = 0;
        bottom = foot; top = foot + height;
        if (work.overlay) {
          const overlaySize = work.overlay.scale * (work.overlay.square ? Math.min(width, height) : height);
          top += work.overlay.lift + overlaySize / 2;
        }
      }
      const corners = [];
      for (const x of [-width/2, width/2]) for (const y of [bottom, top]) for (const z of [-depth/2, depth/2]) {
        corners.push(item.group.localToWorld(new T.Vector3(x,y,z)));
      }
      return corners;
    }

    function viewFor(id, aspect = 1.5, fov = 45) {
      id = Number(id);
      const cached = views.get(id);
      if (cached?.aspect === aspect && cached.fov === fov) return cached.frame;
      const label = opts.labels.find(node => node.userData.preview === id);
      const item = items.find(entry => entry.work.id === id);
      if (!label || !item) return null;

      const {width, height} = label.userData;
      const center = label.localToWorld(new T.Vector3(width/2, -height/2, 0));
      const inward = label.getWorldDirection(new T.Vector3());
      const text = [new T.Vector3(0,0,0), new T.Vector3(width,0,0),
        new T.Vector3(0,-height,0), new T.Vector3(width,-height,0)].map(point => label.localToWorld(point));
      const art = item.work.readingBeside ? artworkCorners(item) : null;
      const cameraAspect = Math.max(.2, aspect);
      const probe = new T.PerspectiveCamera(fov, cameraAspect, .05, 240);
      const projected = new T.Vector3();
      const half = Math.tan(T.MathUtils.degToRad(fov / 2));
      const fit = Math.max(1.7, width / (2 * half * cameraAspect * .93), height / (2 * half * .84));

      function screenBounds(points) {
        let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
        for (const p of points) {
          projected.copy(p).applyMatrix4(probe.matrixWorldInverse);
          if (projected.z >= -probe.near) continue;
          projected.applyMatrix4(probe.projectionMatrix);
          left = Math.min(left, projected.x); right = Math.max(right, projected.x);
          bottom = Math.min(bottom, projected.y); top = Math.max(top, projected.y);
        }
        return {left, right, bottom, top};
      }

      const approaches = [];
      const distances = [.96,1,1.04,1.12,1.24,1.38,1.6].map(factor => fit * factor);
      distances.push(3,4.5,6,8,10,13,17,21,27);
      for (const distance of distances) {
        const point = center.clone().addScaledVector(inward, distance);
        const floor = opts.groundAt(point.x, point.z);
        if (!Number.isFinite(floor)) continue;
        const water = opts.waterAt?.(point.x, point.z, floor);
        approaches.push({distance, point, floor, water});
      }
      const dryApproaches = approaches.filter(approach => !approach.water);
      let frame = null, best = Infinity;
      for (const {distance, point, floor, water} of approaches) {
        if (!dryApproaches.length) break;
        // The camera can frame the text from above water while the visitor lands on the bank.
        const preferred = Math.min(distance, 12);
        const site = dryApproaches.reduce((a,b) =>
          Math.abs(a.distance-preferred) <= Math.abs(b.distance-preferred) ? a : b);
        const landing = {x:site.point.x, z:site.point.z, y:site.floor};
        const eyeFloor = water ? Math.max(floor, center.y - 1.5) : floor;
        for (const lift of [0, .5, 1.15, 2]) {
          const eye = new T.Vector3(point.x, Math.max(eyeFloor + 1.1, center.y) + lift, point.z);
          probe.position.copy(eye);
          probe.lookAt(center);
          probe.updateMatrixWorld();
          const {left, right, bottom, top} = screenBounds(text);
          const fill = Math.max((right-left)/1.86, (top-bottom)/1.68);
          const overflow = Math.max(0, -left-.95, right-.95, -bottom-.88, top-.88);
          let blocked = 0;
          for (let i = 1; i < 8; i++) {
            projected.copy(eye).lerp(center, i/8);
            if (opts.groundAt(projected.x, projected.z) > projected.y - .14) blocked++;
          }
          let overlap = 0;
          if (art) {
            const behind = screenBounds(art);
            const w = Math.max(0, Math.min(right, behind.right) - Math.max(left, behind.left));
            const h = Math.max(0, Math.min(top, behind.top) - Math.max(bottom, behind.bottom));
            overlap = w*h / ((right-left)*(top-bottom));
          }
          const score = 960*overflow**2 + blocked*15 + overlap*90 + Math.abs(1-fill)*9 + lift*.15;
          if (score < best) {
            best = score;
            frame = {id, landing, eye, target:center, inward};
          }
        }
      }
      views.set(id, {aspect, fov, frame});
      return frame;
    }
    return {
      viewFor,
      travelRoute(start,end){
        const tower=items.find(item=>item.work.kind==='model');
        if(!tower||!root.STUDIO_ROUTE)return [end];
        tower.group.updateWorldMatrix(true,true);
        const b=new T.Box3().setFromObject(tower.group);
        return root.STUDIO_ROUTE(start,end,b.isEmpty()?null:{minX:b.min.x,maxX:b.max.x,minZ:b.min.z,maxZ:b.max.z});
      },
      cache,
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
        const player = [...players.values()].find(state => state.wanted && state.item.work.sky);
        if (!player) return null;
        return {work:player.item.work, time:player.video.currentTime, duration:player.video.duration, dist:player.item.dist};
      },
      press(clientX, clientY, linkRadius = 0) {
        const rect = opts.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, opts.camera);
        const works = items.filter(item => item.work.kind !== 'piece' || item.mesh.visible).map(item => item.group);
        const labels = (opts.labels || []).filter(label => label.visible);
        const hits = raycaster.intersectObjects([...works, ...labels], true);
        engaged = null;
        if (hits.length) {
          let obj = hits[0].object;
          while (obj) {
            if(obj.userData?.artistLink)return {artistLink:obj.userData.artistLink};
            if (obj.userData && obj.userData.preview) {
              engaged = items.find(item => item.work.id === obj.userData.preview) || null;
              break;
            }
            obj = obj.parent;
          }
        }
        if (linkRadius > 0) {
          let nearest = linkRadius, link;
          for (const label of labels) {
            const id = label.userData.preview;
            if (!root.STUDIO_ARTIST_LINKS?.[id]) continue;
            const mark = label.getObjectByName('artist-link-' + id);
            if (!mark) continue;
            mark.getWorldPosition(linkProjection).project(opts.camera);
            if (Math.abs(linkProjection.z) > 1) continue;
            const distance = Math.hypot((linkProjection.x-pointer.x)*rect.width/2,
              (linkProjection.y-pointer.y)*rect.height/2);
            if (distance < nearest) { nearest = distance; link = id; }
          }
          if (link) return {artistLink: link};
        }
        if (!engaged) return null;
        return {
          id: engaged.work.id,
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
      update(now, dt, location, velocity, camera, hidden, actor, inspecting) {
        if (hidden) {
          for (const state of players.values()) { state.video.pause(); state.wanted = false; }
          for (const item of items) item.live?.instance?.pause();
          return;
        }
        const viewHeight = opts.canvas.clientHeight || 1;
        camera.updateMatrixWorld();
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(viewProjection);
        for (const item of items) {
          item.dist = Math.hypot(item.work.x - location.x, item.work.z - location.z);
          item.pixels = projectedPixels(item, camera, viewHeight);
          item.group.updateMatrixWorld(true);
          let inView = false;
          if (item.pixels >= 8 && item.plate) {
            inView = frustum.intersectsObject(item.mesh);
          } else if (item.pixels >= 8 && item.work.spatial) {
            item.mesh.getWorldPosition(workBounds.center);
            workBounds.center.y += item.work.spatial.height / 2;
            workBounds.radius = item.work.spatial.radius;
            inView = frustum.intersectsSphere(workBounds);
          } else if (item.pixels >= 8 && item.work.kind === 'piece') {
            item.mesh.getWorldPosition(workBounds.center);
            workBounds.radius = item.work.piece.size * Math.sqrt(3) / 2 + 0.1;
            inView = frustum.intersectsSphere(workBounds);
          }
          if (inView) item.lastVisible = now;
          item.visible = inView || now - item.lastVisible < 350;
        }
        if (engaged && engaged.dist > RELEASE) engaged = null;
        if (inspecting) {
          if (mediaFocus?.work.id !== inspecting) mediaFocus = items.find(item => item.work.id === inspecting);
        } else if (mediaFocus) {
          // Looking around at the viewing spot should keep the selected work at full quality.
          const landing = views.get(mediaFocus.work.id)?.frame?.landing;
          if (!landing || Math.hypot(landing.x - location.x, landing.z - location.z) > 7) mediaFocus = null;
        }
        const focus = mediaFocus || engaged || nearestItem();
        const sharp = !!(focus && (focus === mediaFocus || focus === engaged || focus.dist < PREPARE ||
          (focus.pixels >= SHARP_PIXELS && !focus.work.media?.detailPoster)));

        for (const state of players.values()) {
          if (!state.item.visible && now - state.item.lastVisible > 15000) closePlayer(state);
        }

        const clipDue = now - lastClipDraw >= 1000 / CLIP_FPS;
        if (clipDue) lastClipDraw = now;
        for (const item of items) {
          const playing = item.visible;
          if (item.mob) {item.mob.update(now, dt, actor, hidden);continue;}
          if (item.piece) drivePiece(item, playing, now);
          if (!item.plate) {
            if (item.work.spatial) driveLive(item, playing, now);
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
          if (playing && item.work.dropletPaper) {
            item.mesh.position.y = item.foot + item.mesh.geometry.parameters.height / 2 + Math.sin(now * .0007) * .16;
            item.mesh.rotation.y = Math.sin(now * .00025) * .12;
          }
          if (item.work.media?.video) {
            const existing = players.get(item.work.id);
            const high = item === mediaFocus || item.dist < (existing?.high ? PLAY + 4 : PLAY);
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
