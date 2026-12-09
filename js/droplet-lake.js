// 김은진 〈물방울: The Captured Moment〉 under the south lake.
// Step into that water and her pencil drawings float around you: the paper keys out to
// transparent and only the graphite stays, so each sheet drifts like a drawn droplet.
// All sheets share one video element, which exists only while you are at this lake.
(function (root) {
  'use strict';

  const COUNT = 9;
  const ASPECT = 3 / 4;
  const PREPARE = 8;   // beyond the shore, start buffering the video
  const RELEASE = 22;  // beyond the shore, tear it down again

  // The artist's paper key is shared by the lake sheets and the above-water work.
  const paperAlpha = `float dropletPaperAlpha(vec3 color, vec2 uv, float paper, float lo, float hi) {
    float luminance = pow(max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 0.0), 1.0 / 2.2);
    float graphite = clamp((paper - luminance) / paper, 0.0, 1.0);
    vec2 edge = min(uv, 1.0 - uv);
    return smoothstep(lo, hi, graphite) * smoothstep(0.0, 0.035, min(edge.x, edge.y));
  }`;

  function createDropletLake(T, options) {
    const group = options.group;
    const lakeZ = options.lakeZ;
    const lakeR = options.lakeR;
    const waterLevel = options.waterLevel;
    const depthScale = options.depthScale || 1;
    const anchorX = options.anchorX;
    const anchorZ = options.anchorZ;
    const bed = options.bed;
    const src = options.src;

    const rig = new T.Group();
    rig.name = 'droplet-lake';
    rig.visible = false;
    group.add(rig);

    const ready = {value: 0};
    const texture = {value: null};
    const shared = {
      map: texture, ready,
      paper: {value: 0.925}, lo: {value: 0.06}, hi: {value: 0.42},
      ink: {value: new T.Color(0x14283a)}
    };

    function sheetMaterial(flip) {
      return new T.ShaderMaterial({
        transparent: true, depthWrite: true, side: T.DoubleSide, fog: true,
        uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, {fade: {value: 0}, flip: {value: flip ? 1 : 0}}]),
        vertexShader: `
          varying vec2 vUv;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          varying vec2 vUv;
          uniform sampler2D map; uniform float ready, paper, lo, hi, fade, flip; uniform vec3 ink;
          #include <fog_pars_fragment>
          ${paperAlpha}
          void main() {
            if (ready < 0.5 || fade < 0.003) discard;
            vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, flip), vUv.y);
            vec3 c = texture2D(map, uv).rgb;
            float a = dropletPaperAlpha(c, uv, paper, lo, hi) * fade;
            if (a < 0.004) discard;
            gl_FragColor = vec4(mix(c * 0.45, ink, 0.8), min(1.0, a * 1.2));
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`
      });
    }

    // Shared uniforms are linked by reference after merge() cloned the rest.
    const geometry = new T.PlaneGeometry(ASPECT, 1);
    const sheets = [];
    for (let i = 0; i < COUNT; i++) {
      const material = sheetMaterial(i % 3 === 1);
      Object.assign(material.uniforms, shared);
      const mesh = new T.Mesh(geometry, material);
      // Drawn before the water (2) so the surface washes over whatever is submerged;
      // the keyed paper discards, so only graphite writes depth.
      mesh.renderOrder = 1;
      mesh.frustumCulled = false;
      const height = 1.7 + (i * 0.37) % 1.0;
      mesh.scale.set(height, height, 1);
      const angle = i / COUNT * Math.PI * 2 + (i % 2 ? 0.31 : -0.18);
      const radius = lakeR * (0.16 + ((i * 0.53) % 1) * 0.42);
      const home = new T.Vector3(Math.cos(angle) * radius, 0, lakeZ + Math.sin(angle) * radius);
      const floor = bed(home.x, home.z) + height * 0.5 + 0.12;
      home.y = Math.max(floor, waterLevel - (0.25 + ((i * 0.29) % 1) * 0.55) * depthScale);
      sheets.push({
        mesh, material, height, home,
        pos: home.clone(),
        push: new T.Vector3(),
        orbit: (i % 2 ? 1 : -1) * (0.018 + (i % 4) * 0.006),
        phase: i * 1.71,
        yaw: angle + Math.PI * 0.5,
        roll: ((i * 0.41) % 1 - 0.5) * 0.35
      });
      rig.add(mesh);
    }

    let video = null;
    let videoTexture = null;
    let reveal = 0;
    let lastTime = -1;

    function prepare() {
      if (video) return;
      video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.crossOrigin = 'anonymous';
      video.preload = 'auto';
      video.addEventListener('loadeddata', () => { ready.value = 1; });
      video.src = src;
      videoTexture = new T.VideoTexture(video);
      videoTexture.colorSpace = T.SRGBColorSpace;
      videoTexture.minFilter = videoTexture.magFilter = T.LinearFilter;
      videoTexture.generateMipmaps = false;
      texture.value = videoTexture;
    }

    function release() {
      if (!video) return;
      ready.value = 0;
      texture.value = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      videoTexture.dispose();
      video = null;
      videoTexture = null;
    }

    function update(time, worldX, worldZ, bodyY, camera) {
      const dt = lastTime < 0 ? 0 : Math.min(0.05, Math.max(0, time - lastTime));
      lastTime = time;
      const lx = worldX - anchorX;
      const lz = worldZ - anchorZ;
      const dist = Math.hypot(lx, lz - lakeZ);

      if (dist < lakeR + PREPARE) prepare();
      else if (dist > lakeR + RELEASE) release();

      // In the water means the body has gone under the surface inside the shore.
      const inside = 1 - T.MathUtils.smoothstep(dist, lakeR * 0.82, lakeR * 0.98);
      const depth = 1 - T.MathUtils.smoothstep(bodyY, waterLevel - 0.55, waterLevel + 0.02);
      const target = inside * depth;
      reveal += (target - reveal) * (1 - Math.exp(-dt * (target > reveal ? 1.4 : 2.2)));
      rig.visible = reveal > 0.01 && ready.value > 0.5;

      if (video) {
        if (reveal > 0.01 && video.paused) video.play().catch(() => {});
        else if (reveal <= 0.01 && !video.paused) video.pause();
      }
      if (!rig.visible) return;

      for (let i = 0; i < sheets.length; i++) {
        const s = sheets[i];
        // A slow current carries every sheet round the lake, each on its own lane.
        const a = time * s.orbit;
        const ca = Math.cos(a), sa = Math.sin(a);
        const hx = s.home.x, hz = s.home.z - lakeZ;
        let x = hx * ca - hz * sa;
        let z = lakeZ + hx * sa + hz * ca;
        x += Math.sin(time * 0.21 + s.phase) * 0.6;
        z += Math.cos(time * 0.17 + s.phase * 1.3) * 0.6;
        // Sheets give way to the visitor, then drift back once they have passed.
        const awayX = s.pos.x - lx, awayZ = s.pos.z - lz;
        const away = Math.hypot(awayX, awayZ);
        if (away < 2.4 && away > 0.0001) {
          const shove = (2.4 - away) * 1.6 * dt;
          s.push.x += awayX / away * shove;
          s.push.z += awayZ / away * shove;
        }
        s.push.multiplyScalar(Math.exp(-dt * 0.45));
        s.pos.set(x + s.push.x, s.home.y + Math.sin(time * 0.55 + s.phase) * 0.12, z + s.push.z);
        s.mesh.position.copy(s.pos);

        // Drift and turn with the current, independent of the viewing direction.
        const yaw = s.yaw + a + Math.sin(time * 0.3 + s.phase) * 0.35;
        s.mesh.rotation.set(Math.sin(time * 0.4 + s.phase) * 0.08, yaw, s.roll + Math.sin(time * 0.25 + s.phase) * 0.06, 'YXZ');

        // Sheets near the shore fade so they never poke through the bank.
        const fromCentre = Math.hypot(s.pos.x, s.pos.z - lakeZ);
        const shore = 1 - T.MathUtils.smoothstep(fromCentre, lakeR * 0.72, lakeR * 0.86);
        s.material.uniforms.fade.value = reveal * shore;
      }
    }

    return {update, release, pause() { if (video) video.pause(); lastTime = -1; }};
  }

  root.createDropletLake = createDropletLake;
  root.StudioDropletPaperAlpha = paperAlpha;
})(window);
