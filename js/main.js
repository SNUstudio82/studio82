(() => {
  'use strict';
  const canvas = document.querySelector('#scene');
  const status = document.querySelector('#status');
  const audioButton = document.querySelector('#audio');
  const audioLabel = audioButton.querySelector('.audio-label');
  const fullButton = document.querySelector('#full');
  const asset = name => window.studioAssets?.[name] || './assets/' + name;
  const T = window.THREE;
  let renderer;
  try {
    renderer = new T.WebGLRenderer({canvas, antialias:true, alpha:false, powerPreference:'high-performance'});
  } catch (error) {
    status.textContent = '이 들판은 WebGL을 사용해요. 하드웨어 가속을 켠 브라우저에서 열어주세요.';
    return;
  }
  const touchControls = window.matchMedia('(pointer: coarse)');
  const mobileQuality = touchControls.matches;
  // Touch screens keep at least one rendered pixel per CSS pixel at normal device density.
  const pixelCeiling = Math.min(window.devicePixelRatio || 1, mobileQuality ? 1.75 : 1.5);
  const pixelFloor = Math.min(pixelCeiling, mobileQuality ? 1 : 0.7);
  let pixelRatio = Math.min(pixelCeiling, mobileQuality ? 1.35 : 1.25);
  renderer.setPixelRatio(pixelRatio);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene();
  scene.background = new T.Color(0xd3dee5);
  scene.fog = new T.FogExp2(scene.background, .016);
  const camera = new T.PerspectiveCamera(43, 1, .06, 520);
  const manager = new T.LoadingManager();
  let missingMaterial = false;
  manager.onError = () => { missingMaterial = true; };
  let sceneReady = false;
  let previews = null, livePreload = null;
  function reveal() {
    if (sceneReady) return;
    sceneReady = true;
    previews?.arm();
    if (!missingMaterial) status.hidden = true;
    else status.textContent = '일부 재질을 불러오지 못했어요. 새로고침해 주세요.';
  }
  // Compile every shader in the background while the loading note is up.
  // Drawing first would compile them on the spot and freeze the page.
  manager.onLoad = () => {
    const warm = previews?.warmGroup?.();
    if (warm) scene.add(warm);
    const done = () => {
      if (warm) { scene.remove(warm); warm.userData.dispose?.(); }
      reveal();
    };
    let compiling;
    try {
      compiling = renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera));
    } catch (error) {
      compiling = Promise.resolve();
    }
    // Live works near the starting point (박동원's, exhibition 6) set themselves up behind
    // the loading note too (started below, as soon as the previews exist), instead of
    // freezing the first steps.
    const live = livePreload || Promise.resolve();
    const ready = Promise.all([compiling.catch(() => {}), live.catch(() => {})]);
    Promise.race([ready, new Promise(resolve => setTimeout(resolve, 15000))]).then(done, done);
  };
  const loader = new T.TextureLoader(manager);

  const skyMap = loader.load(asset('sky.jpg'), tex => {
    const envCanvas = document.createElement('canvas');
    envCanvas.width = 1024; envCanvas.height = 512;
    const ctx = envCanvas.getContext('2d');
    ctx.drawImage(tex.image, 0, 0, 1024, 256);
    ctx.fillStyle = '#a7a7a0'; ctx.fillRect(0, 256, 1024, 256);
    const env = new T.CanvasTexture(envCanvas);
    env.colorSpace = T.SRGBColorSpace; env.mapping = T.EquirectangularReflectionMapping;
    scene.environment = env;
  });
  skyMap.wrapS = T.RepeatWrapping;
  // The angular UV wraps at north. Skip mip levels across that discontinuity.
  skyMap.generateMipmaps = false;
  skyMap.minFilter = T.LinearFilter;
  // This shader samples display-encoded sky colors directly.
  const sky = new T.Mesh(new T.SphereGeometry(400, 64, 36), new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms:{skyMap:{value:skyMap},
      hazeColor:{value:scene.fog.color.clone().convertLinearToSRGB()},
      // A work's light box can take over the sky: bottom = horizon, top = zenith.
      duskLow:{value:new T.Vector3()}, duskMid:{value:new T.Vector3()}, duskHigh:{value:new T.Vector3()},
      duskAmount:{value:0}},
    vertexShader:`varying vec3 ray; void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`uniform sampler2D skyMap; uniform vec3 hazeColor; varying vec3 ray;
      uniform vec3 duskLow; uniform vec3 duskMid; uniform vec3 duskHigh; uniform float duskAmount;
      void main(){vec3 d=normalize(ray);float u=atan(d.x,-d.z)/6.2831853+0.5;
      float v=asin(clamp(d.y,-1.0,1.0))/1.5707963;
      vec3 skyColor=texture2D(skyMap,vec2(u,clamp(v,0.001,0.999))).rgb;
      if(duskAmount>0.0){
        float h=max(d.y,0.0);
        vec3 dusk=mix(mix(duskLow,duskMid,smoothstep(0.0,0.3,h)),duskHigh,smoothstep(0.3,0.85,h));
        float cloud=dot(skyColor,vec3(0.299,0.587,0.114));
        skyColor=mix(skyColor,dusk*(0.9+0.2*cloud),duskAmount*0.92);
      }
      float haze=0.94*(1.0-smoothstep(0.015,0.245,d.y));
      gl_FragColor=vec4(mix(skyColor,hazeColor,haze),1.0);}`
  }));
  sky.renderOrder = -2; scene.add(sky);

  const granite = loader.load(asset('granite.jpg'));
  granite.wrapS = granite.wrapT = T.RepeatWrapping;
  granite.colorSpace = T.SRGBColorSpace;
  granite.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const carveUniforms = {
    carveMask:{value:new T.DataTexture(new Uint8Array([0,0,0,255, 0,0,0,255, 0,0,0,255, 0,0,0,255]), 2, 2, T.RGBAFormat)},
    carveMin:{value:new T.Vector2(-1,-1)},
    carveSize:{value:new T.Vector2(2,2)}
  };
  carveUniforms.carveMask.value.colorSpace = T.NoColorSpace;
  carveUniforms.carveMask.value.magFilter = T.LinearFilter;
  carveUniforms.carveMask.value.minFilter = T.LinearFilter;
  carveUniforms.carveMask.value.wrapS = carveUniforms.carveMask.value.wrapT = T.ClampToEdgeWrapping;
  carveUniforms.carveMask.value.generateMipmaps = false;
  carveUniforms.carveMask.value.needsUpdate = true;
  const stoneMat = new T.MeshStandardMaterial({map:granite, roughness:.94, metalness:0, envMapIntensity:.13});
  function compileGranite(shader, carve){
    shader.vertexShader = 'varying vec3 stonePos;\nvarying vec3 stoneNormal;\nvarying vec2 groundXZ;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      stonePos = worldPosition.xyz;
      stoneNormal = normalize(mat3(modelMatrix) * objectNormal);
      groundXZ = stonePos.xz;`);
    // WebGL2 has textureGrad; on WebGL1 the ground keeps blending all three projections.
    let fragment = (renderer.capabilities.isWebGL2 ? '#define STONE_GRAD\n' : '') + `varying vec3 stonePos;
varying vec3 stoneNormal;
varying vec2 groundXZ;
#ifdef STONE_GRAD
// Sampled with explicit gradients so it can sit inside a branch: a projection whose
// weight is nil is skipped outright (on open ground two of the three).
#define STONE_TEX(uv, s) textureGrad(map, uv, dx*(s), dy*(s))
#else
#define STONE_TEX(uv, s) texture2D(map, uv)
#endif
vec4 stoneCoat(vec2 p, vec2 dx, vec2 dy){
  vec2 grid = p / vec2(2.4,1.24);
  float row = floor(grid.y);
  grid.x += mod(row,2.)*.5;
  vec2 stone = floor(grid);
  float seed = fract(sin(dot(stone,vec2(41.31,27.17)))*1837.853);
  vec2 uv = p*.94 + seed*10.;
  vec3 grains = STONE_TEX(uv, .94).rgb;
  float pockets = STONE_TEX(p*.034+vec2(2.12,4.78), .034).g;
  float chips = STONE_TEX(p*.18+vec2(.37,1.16), .18).g;
  float relief = .042*pockets + .018*chips + .004*grains.g;
  grains *= .70 + seed*.16 + pockets*.46 + chips*.19;
  grains *= mix(vec3(.96,.99,1.02),vec3(1.035,1.,.955),seed);
  vec2 edge = .5 - abs(fract(grid)-.5);
  vec2 metres = edge * vec2(2.4,1.24);
  float seam = min(metres.x,metres.y);
  // fwidth(seam), from the gradients passed in: the seam runs along whichever axis is nearer.
  vec2 footprint = abs(dx) + abs(dy);
  float aa = clamp(metres.x < metres.y ? footprint.x : footprint.y,.0006,.065);
  float cut = 1.-smoothstep(.0015-aa,.0045+aa,seam);
  float bevel = 1.-smoothstep(.004-aa,.011+aa,seam);
  float fade = 1.-smoothstep(.012,.08,aa);
  grains *= 1.-(.43*cut+.095*bevel)*fade;
  return vec4(grains, relief);
}
` + shader.fragmentShader;
    let grain = `
      vec3 axis = abs(normalize(stoneNormal));
      axis = pow(axis, vec3(4.0));
      axis /= max(axis.x + axis.y + axis.z, 0.0001);
      vec3 stoneDx = dFdx(stonePos), stoneDy = dFdy(stonePos);
    #ifdef STONE_GRAD
      // Only the projections that show: on open ground just the top one, 3 lookups instead of 9.
      vec4 coat = vec4(0.0); float used = 0.0;
      if(axis.x > .015){ coat += stoneCoat(stonePos.yz, stoneDx.yz, stoneDy.yz) * axis.x; used += axis.x; }
      if(axis.y > .015){ coat += stoneCoat(stonePos.xz, stoneDx.xz, stoneDy.xz) * axis.y; used += axis.y; }
      if(axis.z > .015){ coat += stoneCoat(stonePos.xy, stoneDx.xy, stoneDy.xy) * axis.z; used += axis.z; }
      coat /= max(used, .0001);
    #else
      vec4 coat = stoneCoat(stonePos.yz, stoneDx.yz, stoneDy.yz) * axis.x + stoneCoat(stonePos.xz, stoneDx.xz, stoneDy.xz) * axis.y + stoneCoat(stonePos.xy, stoneDx.xy, stoneDy.xy) * axis.z;
    #endif
      vec3 grains = coat.rgb;
      float relief = coat.a;
      diffuseColor.rgb *= grains;
    `;
    if(carve){
      fragment = 'uniform sampler2D carveMask;\nuniform vec2 carveMin;\nuniform vec2 carveSize;\n' + fragment;
      shader.uniforms.carveMask = carveUniforms.carveMask;
      shader.uniforms.carveMin = carveUniforms.carveMin;
      shader.uniforms.carveSize = carveUniforms.carveSize;
      grain = `
      vec2 carveUv = (groundXZ - carveMin) / carveSize;
      if(carveUv.x>0.0 && carveUv.y>0.0 && carveUv.x<1.0 && carveUv.y<1.0 && texture2D(carveMask, carveUv).r>0.018) discard;
      ` + grain;
    }
    shader.fragmentShader = fragment.replace('#include <map_fragment>', grain).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      // A height gradient in world units keeps grain relief stable with zoom.
      vec3 dxView = dFdx(-vViewPosition), dyView = dFdy(-vViewPosition);
      vec3 acrossY = cross(dyView,normal), acrossX = cross(normal,dxView);
      float reliefDet = dot(dxView,acrossY);
      vec3 reliefSlope = (acrossY*dFdx(relief) + acrossX*dFdy(relief))
                        * sign(reliefDet)/max(abs(reliefDet),1.e-8);
      normal = normalize(normal - reliefSlope/max(1.,length(reliefSlope)/.68));
    `);
  }
  const compilePit = shader => compileGranite(shader, false);
  stoneMat.onBeforeCompile = compilePit;
  const pitMat = stoneMat.clone();
  pitMat.onBeforeCompile = compilePit;
  pitMat.vertexColors = true;
  pitMat.polygonOffset = true;
  pitMat.polygonOffsetFactor = -1;
  pitMat.polygonOffsetUnits = -1;
  stoneMat.onBeforeCompile = shader => compileGranite(shader, true);
  // Adjacent patches use the same elevation and normal at their shared edge.
  const fieldWidth = 96, divisions = 192, stride = divisions+1;
  const groundStep = fieldWidth/divisions;
  const fieldGeometry = new T.PlaneGeometry(fieldWidth,fieldWidth,divisions,divisions);
  fieldGeometry.rotateX(-Math.PI/2);
  const points = fieldGeometry.attributes.position, normals = fieldGeometry.attributes.normal;
  const elevations = new Float32Array(stride*stride);
  function periodicNoise(cells,seed){
    const samples=new Float32Array(cells*cells);
    for(let i=0;i<samples.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      samples[i]=seed/2147483648-1;
    }
    return (x,z)=>{
      const gx=(x/fieldWidth+.537)*cells, gz=(z/fieldWidth+.683)*cells;
      const ix=Math.floor(gx), iz=Math.floor(gz);
      const x0=T.MathUtils.euclideanModulo(ix,cells), z0=T.MathUtils.euclideanModulo(iz,cells);
      const x1=(x0+1)%cells, z1=(z0+1)%cells;
      let tx=gx-ix,tz=gz-iz;
      tx=tx*tx*(3-2*tx);tz=tz*tz*(3-2*tz);
      return T.MathUtils.lerp(
        T.MathUtils.lerp(samples[z0*cells+x0],samples[z0*cells+x1],tx),
        T.MathUtils.lerp(samples[z1*cells+x0],samples[z1*cells+x1],tx),tz);
    };
  }
  const outcrops=periodicNoise(11,823), ruts=periodicNoise(27,1979), bumps=periodicNoise(53,1091);
  function fieldHeight(x,z) {
    const u=x*2*Math.PI/fieldWidth, v=z*2*Math.PI/fieldWidth;
    return 2.85*Math.sin(u+.70*Math.sin(v+.2)-.70)
      - 2.70*Math.sin(2*v+.85*Math.sin(u-.4)+.42)
      + 1.25*Math.cos(2*u+v+.55*Math.cos(v))
      + .65*Math.sin(3*u-2*v+.4) + .36*Math.cos(u+4*v+1.25)
      + .83*outcrops(x,z) + .30*ruts(x,z) + .095*bumps(x,z);
  }
  const slope = new T.Vector3();
  for(let i=0;i<points.count;i++){
    const x=points.getX(i), z=points.getZ(i);
    elevations[i]=fieldHeight(x,z);
    points.setY(i,elevations[i]);
  }
  for(let row=0;row<stride;row++) for(let col=0;col<stride;col++){
    const left=(col+divisions-1)%divisions, right=(col+1)%divisions;
    const back=(row+divisions-1)%divisions, front=(row+1)%divisions;
    slope.set(elevations[row*stride+left]-elevations[row*stride+right],2*groundStep,
      elevations[back*stride+col]-elevations[front*stride+col]).normalize();
    normals.setXYZ(row*stride+col,slope.x,slope.y,slope.z);
  }
  fieldGeometry.computeBoundingSphere();
  const fields = new T.Group();
  for(let iz=-1;iz<=1;iz++) for(let ix=-1;ix<=1;ix++){
    const tile=new T.Mesh(fieldGeometry,stoneMat);
    tile.position.set(ix*fieldWidth,0,iz*fieldWidth);
    tile.receiveShadow=true; fields.add(tile);
  }
  scene.add(fields);
  fields.visible=false;
  // Interpolate the exact triangle under the player and camera.
  function baseGround(x,z,normal){
    const gx=T.MathUtils.euclideanModulo(x+fieldWidth/2,fieldWidth)/groundStep;
    const gz=T.MathUtils.euclideanModulo(z+fieldWidth/2,fieldWidth)/groundStep;
    const ix=Math.min(divisions-1,Math.floor(gx)), iz=Math.min(divisions-1,Math.floor(gz));
    const fx=gx-ix, fz=gz-iz, a=iz*stride+ix;
    const b=a+stride, d=a+1, c=b+1;
    const lower=fx+fz<=1;
    const dx=lower ? elevations[d]-elevations[a] : elevations[c]-elevations[b];
    const dz=lower ? elevations[b]-elevations[a] : elevations[c]-elevations[d];
    if(normal) normal.set(-dx,groundStep,-dz).normalize();
    return lower ? elevations[a]+fx*dx+fz*dz : elevations[c]+(fx-1)*dx+(fz-1)*dz;
  }
  let sampleGround = baseGround;
  function groundAt(x,z,normal){ return sampleGround(x,z,normal); }
  const exhibition = createExhibition(T, baseGround, pitMat, carveUniforms, granite, loader, asset, renderer);
  sampleGround = exhibition.sample;
  scene.add(exhibition.group);
  previews = window.StudioPreview.create({T, scene, camera, canvas, renderer, mounts: exhibition.mounts, labels: exhibition.labels, groundAt, waterAt: exhibition.waterAt});
  // Begin now, alongside the textures, so it overlaps the rest of the loading.
  livePreload = previews.preloadNear?.(exhibition.spawn.x, exhibition.spawn.z) || null;
  if (sceneReady) previews.arm();
  const sun = new T.DirectionalLight(0xfff0d9, 1.6);
  scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-2,right:2,top:2,bottom:-2,near:1,far:30});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -.00012; sun.shadow.normalBias = .002;
  const hemi = new T.HemisphereLight(0xe1f0ff,0xb3a79d,1.05);
  scene.add(hemi);

  // 권지영 〈그날의 일몰〉: in front of the light box the field's own sky follows
  // the video, second by second, and starts over each time the video loops.
  // The timeline lives with the work in previews/catalog.js (sky, skyBlack).
  const dusk = {
    amount: 0,
    haze: sky.material.uniforms.hazeColor.value.clone(),
    background: scene.background.clone(),
    // Display-encoded (sRGB) values, as the sky shader reads them.
    tones: [new T.Color(), new T.Color(), new T.Color()],
    a: new T.Color(), b: new T.Color(), linear: new T.Color()
  };
  function readHex(hex, out){
    const n = parseInt(hex.slice(1), 16);
    return out.setRGB((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
  }
  function sampleDusk(work, time, duration){
    const keys = work.sky, last = keys[keys.length - 1], first = keys[0];
    const end = Number.isFinite(duration) && duration > 0 ? duration : last[0];
    const [dark, bright] = work.skyBlack || [end, 0];
    let from, to, u;
    if (time >= dark || time < bright){
      // The video is black here: carry the last colour back round to the first.
      const span = (end - dark) + bright;
      u = span > 0 ? (time >= dark ? time - dark : end - dark + time) / span : 1;
      from = last; to = first;
    }else{
      let i = 0;
      while (i < keys.length - 1 && keys[i + 1][0] <= time) i++;
      from = keys[i]; to = keys[Math.min(i + 1, keys.length - 1)];
      const start = i === 0 ? Math.max(from[0], bright) : from[0];
      u = to[0] > start ? (time - start) / (to[0] - start) : 0;
    }
    u = Math.min(1, Math.max(0, u)); u = u * u * (3 - 2 * u);
    for (let k = 0; k < 3; k++) dusk.tones[k].lerpColors(readHex(from[k + 1], dusk.a), readHex(to[k + 1], dusk.b), u);
  }
  // Runs after the exhibition has set this frame's fog and lights (the ending
  // lake rewrites them every frame), so the sunset is laid over whatever is there.
  function updateDusk(dt){
    const play = previews.playback();
    const live = !!(play && Number.isFinite(play.time));
    const target = live ? 1 - T.MathUtils.smoothstep(play.dist, 7, 12) : 0;
    dusk.amount += (target - dusk.amount) * (1 - Math.exp(-dt * (target > dusk.amount ? 1.6 : 1.0)));
    if (live) sampleDusk(play.work, play.time, play.duration);
    const uniforms = sky.material.uniforms;
    if (!live && dusk.amount < .002){
      if (uniforms.duskAmount.value !== 0){
        dusk.amount = 0; uniforms.duskAmount.value = 0;
        uniforms.hazeColor.value.copy(dusk.haze); scene.background.copy(dusk.background);
      }
      return;
    }
    const a = dusk.amount, [low, mid, high] = dusk.tones;
    uniforms.duskAmount.value = a;
    uniforms.duskLow.value.set(low.r, low.g, low.b);
    uniforms.duskMid.value.set(mid.r, mid.g, mid.b);
    uniforms.duskHigh.value.set(high.r, high.g, high.b);
    uniforms.hazeColor.value.copy(dusk.haze).lerp(low, a * .9);
    const horizon = dusk.linear.copy(low).convertSRGBToLinear();
    scene.background.copy(dusk.background).lerp(horizon, a * .9);
    scene.fog.color.lerp(horizon, a * .85);
    // Light falls with the sky, but never so far that the field goes out.
    const glow = .299 * mid.r + .587 * mid.g + .114 * mid.b;
    const dim = 1 + (Math.min(1.05, Math.max(.5, .42 + glow * .95)) - 1) * a;
    sun.color.lerp(horizon, a * .55); sun.intensity *= dim;
    hemi.color.lerp(dusk.linear.copy(high).convertSRGBToLinear(), a * .6); hemi.intensity *= dim;
  }

  // A drawn numeral, extruded as a single body with two open counters.
  const glyph = new T.Shape();
  glyph.moveTo(-.419,.075);
  glyph.bezierCurveTo(-.641,.186,-.713,.379,-.701,.617);
  glyph.bezierCurveTo(-.682,.990,-.396,1.191,-.013,1.197);
  glyph.bezierCurveTo(.410,1.205,.695,.995,.718,.645);
  glyph.bezierCurveTo(.735,.40,.620,.198,.416,.081);
  glyph.bezierCurveTo(.704,-.045,.837,-.264,.833,-.546);
  glyph.bezierCurveTo(.827,-.991,.528,-1.245,.015,-1.249);
  glyph.bezierCurveTo(-.505,-1.253,-.840,-1.006,-.842,-.565);
  glyph.bezierCurveTo(-.846,-.270,-.697,-.046,-.419,.075);
  for (const [cy,rx,ry] of [[.62,.257,.251],[-.537,.334,.301]]) {
    const hole = new T.Path(); hole.absellipse(0,cy,rx,ry,0,Math.PI*2,false,0); glyph.holes.push(hole);
  }
  const bevel = .045, thickness = .46;
  const geometry = new T.ExtrudeGeometry(glyph,{depth:thickness,bevelEnabled:true,bevelSegments:4,
    steps:1,bevelSize:bevel,bevelThickness:bevel,curveSegments:24});
  geometry.translate(0,0,-thickness/2);
  const glyphScale = .25;
  const face = new T.MeshPhysicalMaterial({color:0x141414,metalness:.06,roughness:.48,clearcoat:.14,clearcoatRoughness:.35,envMapIntensity:.36});
  const edge = new T.MeshPhysicalMaterial({color:0x101010,metalness:.08,roughness:.39,clearcoat:.24,clearcoatRoughness:.32,envMapIntensity:.45});
  const eight = new T.Mesh(geometry,[face,edge]); eight.castShadow = true; eight.receiveShadow = true; scene.add(eight);
  eight.scale.setScalar(glyphScale);
  const outline = glyph.getSpacedPoints(112);
  // For a rigid profile rolling without slip, ds = supportHeight(angle) dAngle.
  // The cumulative table also bridges the waist where contact changes lobes.
  const samples=1024, fullTurn=Math.PI*2, angleStep=fullTurn/samples;
  const rollingArc=new Float64Array(samples+1);
  let previousRadius=0;
  for(let i=0;i<=samples;i++){
    const angle=i*angleStep, nx=-Math.sin(angle), ny=-Math.cos(angle);
    let support=-Infinity;
    for(const point of outline)support=Math.max(support,point.x*nx+point.y*ny);
    const radius=(support+bevel)*glyphScale;
    if(i)rollingArc[i]=rollingArc[i-1]+.5*(previousRadius+radius)*angleStep;
    previousRadius=radius;
  }
  function rollByDistance(angle,distance){
    const n=T.MathUtils.euclideanModulo(angle,fullTurn)/angleStep;
    const i=Math.min(samples-1,Math.floor(n));
    const from=T.MathUtils.lerp(rollingArc[i],rollingArc[i+1],n-i);
    const target=T.MathUtils.euclideanModulo(from-distance,rollingArc[samples]);
    let lo=0,hi=samples;
    while(hi-lo>1){const mid=(lo+hi)>>1;if(rollingArc[mid]<=target)lo=mid;else hi=mid;}
    return wrap((lo+(target-rollingArc[lo])/(rollingArc[hi]-rollingArc[lo]))*angleStep);
  }

  const printWidth=2.10*2545/2460;

  const stamp = document.createElement('canvas'); stamp.width = stamp.height = 128;
  const ink = stamp.getContext('2d'), gradient = ink.createRadialGradient(64,64,0,64,64,64);
  gradient.addColorStop(0,'rgba(39,34,35,.63)'); gradient.addColorStop(.34,'rgba(39,34,35,.34)');
  gradient.addColorStop(1,'rgba(39,34,35,0)'); ink.fillStyle = gradient; ink.fillRect(0,0,128,128);
  const shadowMat = new T.MeshBasicMaterial({map:new T.CanvasTexture(stamp),transparent:true,depthWrite:false});
  const contact = new T.Mesh(new T.PlaneGeometry(2.05*glyphScale,1.28*glyphScale).rotateX(-Math.PI/2),shadowMat);
  scene.add(contact);

  const up = new T.Vector3(0,1,0);
  const location = new T.Vector3(), velocity = new T.Vector3(), desired = new T.Vector3(), follow = new T.Vector3();
  const cameraGoal = new T.Vector3(), gaze = new T.Vector3(), downLocal = new T.Vector3(), inverse = new T.Quaternion();
  const orientation = new T.Euler(0,0,0,'YXZ');
  const rimOffset=new T.Vector3();
  const groundNormal=new T.Vector3(), terrainTilt=new T.Quaternion(), shadowHeading=new T.Quaternion();
  const clingNormal=new T.Vector3(), clingUp=new T.Vector3(), shellTravel=new T.Vector3(), shellAxle=new T.Vector3(), strafeAxis=new T.Vector3();
  const clingBasis=new T.Matrix4(), shellTarget=new T.Quaternion(), shellSpin=new T.Quaternion();
  const shellZ=new T.Vector3(0,0,1);
  let cling=false, clingFace=0, clingLock=0, clingShove=null, roofDrop=false, onRoof=false, roofFloor=0, highFall=false;
  const orbit = {yaw:.20,pitch:.075};
  let pitBlend = 0;
  let heading=.52, roll=-.13, hop=0, jumpSpeed=0, wobble=0, wobbleSpeed=0, lastLobe=0, impactDelay=0;
  let settleTime=0, tumbleRate=0, rollRate=0;
  const tangent = new T.Vector3();
  let waterExit = null;
  const waterExitButton = document.querySelector('#water-exit');
  const gravity=12.8;
  const flightGravity=10.2;
  let mode='ground', airY=0, verticalSpeed=0, paused=false, homing=false, homeStage='climb';
  const flight={yaw:0,pitch:0,bank:0,steer:0,speed:0,takeoff:0};
  const previousAttitude=new T.Quaternion(), airAttitude=new T.Quaternion();
  const followPoint=new T.Vector3();
  const jumpButton=document.querySelector('#jump'), flightButton=document.querySelector('#flight');
  const mobileLinkButton=document.querySelector('#mobile-work-link'), touchStick=document.querySelector('#touch-stick');
  const flightLabel=document.querySelector('#flight-label'), steerHint=document.querySelector('#steer-hint');
  const travelStatus=document.querySelector('#travel-status');
  let lastUI=0, wasMoving=false;
  const held = new Set();
  const movement = new T.Vector2();
  let stick = null;
  const keyDir = {ArrowUp:[0,-1],KeyW:[0,-1],ArrowDown:[0,1],KeyS:[0,1],ArrowLeft:[-1,0],KeyA:[-1,0],ArrowRight:[1,0],KeyD:[1,0]};
  const padBridge=new URLSearchParams(window.location.search).get('pad')==='bridge';
  const bridgeMove={Numpad4:[-1,0],Numpad6:[1,0],Numpad8:[0,-1],Numpad2:[0,1]};
  const bridgeLook={Numpad1:[-1,0],Numpad3:[1,0],Numpad7:[0,-1],Numpad9:[0,1]};
  const bridgeActions={Numpad0:'jump',NumpadDecimal:'flight',NumpadSubtract:'map',NumpadAdd:'waterExit'};
  if(padBridge) Object.assign(keyDir,bridgeMove);
  const idlePad=window.StudioGamepad?.idle||{moveX:0,moveZ:0,lookX:0,lookY:0,moving:false,actions:[]};
  const readPad=window.StudioGamepad?.create()||(()=>idlePad);
  let padInput=idlePad;
  function moveInput(){
    movement.set((stick?.x||0)+padInput.moveX,(stick?.z||0)+padInput.moveZ);
    for(const key of held)if(keyDir[key]){
      movement.x+=keyDir[key][0];movement.y+=keyDir[key][1];
    }
    return movement.clampLength(0,1);
  }
  const wrap = n => Math.atan2(Math.sin(n),Math.cos(n));
  const ease = (rate,dt) => 1-Math.exp(-rate*dt);
  let ac = null, audible = true;
  window.STUDIO_AUDIBLE = true;
  let travelBus=null, launchBuffer=null, windBuffer=null, windVoice=null, nextTravelAudioAt=0;
  function travelOutput(){
    if(!travelBus){travelBus=ac.createGain();travelBus.gain.value=audible&&!paused&&!document.hidden?1:0;travelBus.connect(ac.destination);}
    return travelBus;
  }
  // A light, high "piyong": a quick rise, then a soft descending tail.
  function makeWaterLaunch(){
    const rate=32000, duration=.82, buffer=ac.createBuffer(1,Math.ceil(rate*duration),rate);
    const data=buffer.getChannelData(0);
    let phase=0;
    for(let i=0;i<data.length;i++){
      const t=i/rate;
      const frequency=t<.085?760*Math.pow(1920/760,t/.085):1920*Math.pow(430/1920,(t-.085)/(duration-.085));
      phase+=2*Math.PI*frequency/rate;
      const envelope=(1-Math.exp(-t/.008))*Math.exp(-t/.24)*Math.min(1,(duration-t)/.12);
      data[i]=(Math.sin(phase)+.12*Math.sin(phase*2))*envelope*.48;
    }
    return buffer;
  }
  function playWaterLaunch(){
    if(!audible||!ac||ac.state!=='running'||paused||document.hidden) return;
    syncTravelAudio(true);
    if(!launchBuffer) launchBuffer=makeWaterLaunch();
    const source=ac.createBufferSource();
    source.buffer=launchBuffer;
    source.connect(travelOutput());
    source.onended=()=>source.disconnect();
    source.start();
  }
  // Cache a small seamless noise loop; only one wind voice runs during a flight.
  function makeFlightWind(){
    const rate=24000, duration=6, buffer=ac.createBuffer(1,rate*duration,rate);
    const data=buffer.getChannelData(0);
    let smooth=0;
    for(let i=0;i<data.length;i++){
      smooth+=.12*(Math.random()*2-1-smooth);
      data[i]=smooth;
    }
    const seam=data[data.length-1]-data[0];
    for(let i=0;i<data.length;i++){
      const u=i/(data.length-1);
      data[i]=(data[i]-seam*u)*(.72+.20*Math.sin(u*Math.PI*2)+.08*Math.sin(u*Math.PI*4));
    }
    return buffer;
  }
  function syncTravelAudio(force=false){
    if(!ac||ac.state!=='running') return;
    const now=ac.currentTime;
    if(!force&&now<nextTravelAudioAt) return;
    nextTravelAudioAt=now+.05;
    const enabled=audible&&!paused&&!document.hidden;
    if(travelBus) travelBus.gain.setTargetAtTime(enabled?1:0,now,.025);
    const flying=enabled&&(mode==='flying'||mode==='landing');
    if(!flying){
      if(windVoice){
        const voice=windVoice; windVoice=null;
        voice.gain.gain.setTargetAtTime(0,now,.07);
        voice.source.stop(now+.4);
      }
      return;
    }
    if(!windVoice){
      if(!windBuffer) windBuffer=makeFlightWind();
      const source=ac.createBufferSource(), filter=ac.createBiquadFilter(), gain=ac.createGain();
      source.buffer=windBuffer; source.loop=true;
      filter.type='lowpass'; filter.Q.value=.3;
      gain.gain.value=0;
      const bus=travelOutput(); bus.gain.setTargetAtTime(1,now,.025);
      source.connect(filter).connect(gain).connect(bus);
      source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();};
      source.start(); windVoice={source,filter,gain};
    }
    const speed=T.MathUtils.clamp(Math.hypot(flight.speed,verticalSpeed)/12,0,1);
    windVoice.gain.gain.setTargetAtTime(.045+speed*.065,now,.4);
    windVoice.filter.frequency.setTargetAtTime(350+speed*650,now,.5);
  }
  const stoneSounds=[[],[]];
  const towerSounds={wood:[],steel:[],dull:[]};
  let clingLobe=0, clingIdle=0, clingSoundWait=0;
  // A short visual hand-off between the tower pose and the ground pose (mantling over the
  // top, stepping off at the bottom) so the eight never snaps from one to the other.
  const handoff={until:0,span:1,lift:0,quat:new T.Quaternion(),pos:new T.Vector3()};
  const handoffQuat=new T.Quaternion(), handoffPos=new T.Vector3();
  function startHandoff(seconds,lift){
    handoff.quat.copy(eight.quaternion);
    handoff.pos.copy(eight.position);
    handoff.span=seconds*1000;
    handoff.until=performance.now()+handoff.span;
    handoff.lift=lift;
  }
  function blendHandoff(){
    if(!handoff.until) return;
    const k=1-(handoff.until-performance.now())/handoff.span;
    if(k>=1){handoff.until=0;return;}
    const s=Math.max(0,k)*Math.max(0,k)*(3-2*Math.max(0,k));
    handoffQuat.copy(eight.quaternion);
    eight.quaternion.copy(handoff.quat).slerp(handoffQuat,s);
    handoffPos.copy(eight.position);
    eight.position.lerpVectors(handoff.pos,handoffPos,s);
    eight.position.y+=Math.sin(Math.PI*s)*handoff.lift;
  }
  async function armAudio(){
    try{
      if(!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if(ac.state !== 'running') await ac.resume();
      fillTowerBanks();
      syncTravelAudio(true);
    }catch{}
  }
  function makeStoneSound(smallerEnd){
    const rate=32000;
    const buffer=ac.createBuffer(1,Math.ceil(rate*.17),rate);
    const data=buffer.getChannelData(0);
    const pitch=(smallerEnd?1.08:.94)*(.96+.08*Math.random());
    let phase=0,grain=0,muffled=0,peak=.001;
    for(let i=0;i<data.length;i++){
      const t=i/rate;
      phase+=2*Math.PI*pitch*(69+64*Math.exp(-t/.014))/rate;
      grain+=.081*(2*Math.random()-1-grain);
      muffled+=.081*(grain-muffled);
      const body=(Math.sin(phase)+.27*Math.sin(phase*2.07))*Math.exp(-t/.028);
      const attack=1-Math.exp(-t/.002);
      data[i]=attack*(body*.80+3.6*muffled*Math.exp(-t/.018));
      peak=Math.max(peak,Math.abs(data[i]));
    }
    for(let i=0;i<data.length;i++) data[i]*=.86/peak;
    return buffer;
  }
  // Footfalls on the tower. A step is not a note: the foot hits with a burst of noise and
  // the material colours it through many short, scattered resonances. A few clean modes
  // ring as a pitch (the old "음"); a crowd of them, struck by noise, reads as a surface.
  const STEP_RATE=32000;
  const logRand=(lo,hi)=>lo*Math.pow(hi/lo,Math.random());
  // One impact at `at` seconds: a noise burst (soft for a sole on timber, sharp on steel)
  // heard directly as the scuff/clank, and driving every mode as a two-pole resonator.
  function impact(data,at,gain,{burst,soft,direct,modes}){
    const start=Math.floor(at*STEP_RATE), n=Math.ceil(burst*STEP_RATE*6);
    const excite=new Float32Array(n);
    let lp=0;
    for(let i=0;i<n;i++){
      lp+=soft*((Math.random()*2-1)-lp);
      excite[i]=lp*Math.exp(-i/(burst*STEP_RATE));
    }
    for(let i=0;i<n&&start+i<data.length;i++) data[start+i]+=excite[i]*direct*gain;
    for(const [freq,decay,amp] of modes){
      const w=2*Math.PI*freq/STEP_RATE, r=Math.exp(-1/(decay*STEP_RATE));
      const c=2*r*Math.cos(w), r2=r*r, norm=(1-r)*2*Math.sin(w)*amp*gain;
      const end=Math.min(data.length,start+Math.ceil(decay*STEP_RATE*7));
      let y1=0,y2=0;
      for(let i=start;i<end;i++){
        const k=i-start, y=c*y1-r2*y2+(k<n?excite[k]:0);
        y2=y1; y1=y;
        data[i]+=y*norm;
      }
    }
  }
  function stepBuffer(seconds,level,fill){
    const buffer=ac.createBuffer(1,Math.ceil(STEP_RATE*seconds),STEP_RATE);
    const data=buffer.getChannelData(0);
    fill(data);
    let peak=.001;
    for(let i=0;i<data.length;i++) peak=Math.max(peak,Math.abs(data[i]));
    // A short fade at the tail so a long buffer never ends on a click.
    const fade=Math.floor(STEP_RATE*.02);
    for(let i=0;i<data.length;i++) data[i]*=level/peak*Math.min(1,(data.length-i)/fade);
    return buffer;
  }
  // Timber: a heavy heel on thick boards, then the toe. A dull body thump, the boards'
  // dry knock spread over many quick modes, and a little grit under the sole.
  function makeTowerWood(){
    const body=logRand(85,135);
    const modes=[[body,.034,1],[body*logRand(1.9,2.4),.022,.45]];
    for(let i=0;i<9;i++){const f=logRand(240,1900);modes.push([f,logRand(.007,.02)*(500/f)**.25,logRand(.18,.55)]);}
    const spec={burst:.0045,soft:.3,direct:.9,modes};
    return stepBuffer(.28,.82,data=>{
      impact(data,0,1,spec);
      impact(data,logRand(.045,.075),logRand(.35,.55),spec);
      for(let i=0;i<STEP_RATE*.05;i++) if(Math.random()<.004) data[i]+=(Math.random()*2-1)*.05*Math.exp(-i/(STEP_RATE*.02));
    });
  }
  // Steel: a boot coming down on plate. A sharp clank into a dense, inharmonic shimmer
  // that dies in a fraction of a second, the structure's thud under it, the toe, and
  // the loose plate rattling once or twice in its seat.
  function makeTowerSteel(){
    const modes=[[logRand(70,110),.05,.9]];
    for(let i=0;i<16;i++){const f=logRand(320,5200);modes.push([f,logRand(.05,.16)*(900/f)**.35,logRand(.12,.5)]);}
    const spec={burst:.0012,soft:.75,direct:.55,modes};
    return stepBuffer(.5,.76,data=>{
      impact(data,0,1,spec);
      let t=logRand(.04,.065);
      impact(data,t,logRand(.4,.6),spec);
      const rattles=1+Math.floor(Math.random()*3);
      for(let k=1;k<=rattles;k++){ t+=logRand(.018,.032); impact(data,t,.22*Math.pow(.55,k),spec); }
    });
  }
  // Dull thud — low muffled bump for mixed timber/steel contact.
  function makeTowerDull(){
    const rate=32000;
    const buffer=ac.createBuffer(1,Math.ceil(rate*.18),rate);
    const data=buffer.getChannelData(0);
    const pitch=.85+.25*Math.random();
    let mud=0, peak=.001;
    let phase=Math.random()*Math.PI*2;
    for(let i=0;i<data.length;i++){
      const t=i/rate;
      mud+=.12*(Math.random()*2-1-mud);
      phase+=2*Math.PI*pitch*(52+40*Math.exp(-t/.04))/rate;
      const body=Math.sin(phase)*Math.exp(-t/.07);
      const cushion=mud*Math.exp(-t/.09);
      const attack=1-Math.exp(-t/.0035);
      data[i]=attack*(body*.85+cushion*.4);
      peak=Math.max(peak,Math.abs(data[i]));
    }
    for(let i=0;i<data.length;i++) data[i]*=.76/peak;
    return buffer;
  }
  function playBank(bank, make, amount, rateMin, rateSpan, gainBase, gainScale, gainCap){
    if (!audible || !ac || ac.state !== 'running') return;
    if(!bank.length) for(let i=0;i<4;i++) bank.push(make());
    const source=ac.createBufferSource(), gain=ac.createGain();
    source.buffer=bank[Math.floor(Math.random()*bank.length)];
    source.playbackRate.value=rateMin+rateSpan*Math.random();
    gain.gain.value=Math.min(gainCap,gainBase+amount*gainScale);
    source.connect(gain).connect(ac.destination);
    source.onended=()=>{source.disconnect();gain.disconnect();};
    source.start();
  }
  function knock(amount,lobe) {
    const bank=stoneSounds[lobe>0?1:0];
    playBank(bank, ()=>makeStoneSound(lobe>0), amount, .94, .12, .13, .16, .65);
  }
  // Tower voices: [maker, rate, rate spread, gain base, gain per amount, gain cap].
  const TOWER_VOICES={
    wood:[()=>makeTowerWood(),.92,.14,.05,.06,.22],
    steel:[()=>makeTowerSteel(),.94,.1,.045,.05,.19],
    dull:[()=>makeTowerDull(),.84,.18,.05,.06,.22]
  };
  const TOWER_BANK=6;
  let towerBus=null, towerFilling=false;
  // Make the tower buffers a few at a time once audio is armed, so the first knock never hitches.
  function fillTowerBanks(){
    if(towerFilling||!ac) return;
    towerFilling=true;
    const order=[];
    for(let i=0;i<TOWER_BANK;i++) for(const kind of ['wood','steel','dull']) order.push(kind);
    // One buffer per idle moment, so making them never lands inside a busy frame.
    const later=window.requestIdleCallback?fn=>window.requestIdleCallback(fn,{timeout:3000}):fn=>setTimeout(fn,60);
    const step=()=>{
      const kind=order.shift();
      if(!kind) return;
      if(towerSounds[kind].length<TOWER_BANK) towerSounds[kind].push(TOWER_VOICES[kind][0]());
      later(step);
    };
    setTimeout(()=>later(step),400);
  }
  // A short shared room: a little air around each knock instead of a dry click.
  function towerOut(){
    if(towerBus) return towerBus;
    const rate=ac.sampleRate, length=Math.ceil(rate*1.1);
    const room=ac.createBuffer(2,length,rate);
    for(let ch=0;ch<2;ch++){
      const data=room.getChannelData(ch);
      let smooth=0;
      for(let i=0;i<length;i++){
        const t=i/rate;
        smooth+=.4*(Math.random()*2-1-smooth);
        data[i]=smooth*Math.exp(-t/.32)*(1-Math.exp(-t/.006));
      }
    }
    const dry=ac.createGain(), wet=ac.createGain(), verb=ac.createConvolver();
    verb.buffer=room;
    wet.gain.value=.2;
    dry.connect(ac.destination);
    verb.connect(wet).connect(ac.destination);
    towerBus={dry,verb};
    return towerBus;
  }
  const towerEar=new T.Vector3();
  function playTower(kind,amount){
    if (!audible || !ac || ac.state !== 'running') return;
    const [make,rate,span,base,scale,cap]=TOWER_VOICES[kind];
    const bank=towerSounds[kind];
    if(!bank.length) bank.push(make());
    fillTowerBanks();
    let pick=Math.floor(Math.random()*bank.length);
    if(bank.length>1&&pick===bank.last) pick=(pick+1)%bank.length;
    bank.last=pick;
    // Higher on the tower the knocks get a little thinner and higher; moving up nudges them
    // up a touch more, coming down a touch lower — you can hear which way you are going.
    const rig=window.STUDIO_CLING;
    const height=rig&&rig.maxY>rig.minY?T.MathUtils.clamp((location.y-rig.minY)/(rig.maxY-rig.minY),0,1):0;
    const heading=cling?T.MathUtils.clamp(velocity.dot(clingUp)/2.45,-1,1):0;
    const source=ac.createBufferSource(), gain=ac.createGain();
    source.buffer=bank[pick];
    source.playbackRate.value=(rate+span*Math.random())*(1+height*.16+heading*.03);
    gain.gain.value=Math.min(cap,base+amount*scale);
    const bus=towerOut();
    let pan=null;
    source.connect(gain);
    if(ac.createStereoPanner){
      pan=ac.createStereoPanner();
      camera.updateMatrixWorld();
      towerEar.setFromMatrixColumn(camera.matrixWorld,0);
      const dx=location.x-camera.position.x, dz=location.z-camera.position.z;
      pan.pan.value=T.MathUtils.clamp((dx*towerEar.x+dz*towerEar.z)/3,-.7,.7);
      gain.connect(pan);
      pan.connect(bus.dry);
      pan.connect(bus.verb);
    }else{
      gain.connect(bus.dry);
      gain.connect(bus.verb);
    }
    source.onended=()=>{source.disconnect();gain.disconnect();if(pan)pan.disconnect();};
    source.start();
  }
  // Mounting or landing on the tower: a dull timber thud.
  function knockWood(amount){
    playTower('dull',amount);
  }
  // Rolling contact: the eight's two lobes land in turn, one foot on steel and the next
  // on timber, so climbing walks steel, wood, steel, wood.
  function towerContact(amount,lobe){
    playTower(lobe>0?'steel':'wood',amount);
  }
  audioButton.addEventListener('click',async () => {
    try {
      await armAudio();
      audible=!audible; window.STUDIO_AUDIBLE = audible;
      syncTravelAudio(true);
      audioButton.setAttribute('aria-pressed',String(audible));
      audioButton.title=audible?'소리 끄기':'소리 켜기'; audioButton.setAttribute('aria-label',audioButton.title);
      audioLabel.textContent=audioButton.title;
      if(audible) knock(1,-1);
    } catch { audioButton.title='이 브라우저에서는 소리를 재생할 수 없어요'; }
  });
  const unlockAudio=()=>{ armAudio(); window.removeEventListener('pointerdown',unlockAudio); window.removeEventListener('keydown',unlockAudio); };
  window.addEventListener('pointerdown',unlockAudio,{passive:true});
  window.addEventListener('keydown',unlockAudio);
  if (!document.fullscreenEnabled) fullButton.hidden=true;
  if (fullButton.hidden) fullButton.style.display='none';
  fullButton.addEventListener('click',async () => {
    try { if(document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { fullButton.title='전체 화면을 열 수 없어요'; }
  });
  document.addEventListener('fullscreenchange',()=>{
    fullButton.title=document.fullscreenElement?'전체 화면 종료':'전체 화면';
    fullButton.setAttribute('aria-label',fullButton.title);
  });
  function setMode(next){
    mode=next;
    const inFlight=mode==='flying'||mode==='landing';
    if(!inFlight) flight.steer=0;
    jumpButton.disabled=mode!=='ground';
    flightLabel.textContent=mode==='flying'?'착륙':mode==='landing'?'다시 이륙':'이륙';
    flightButton.toggleAttribute('data-landing-action',mode==='flying');
    steerHint.textContent=inFlight?'↑↓ 고도 · ←→ 선회':'이동';
    travelStatus.textContent=mode==='flying'?'비행 중. 위아래로 고도를 조절하고, 마우스를 움직이거나 화면을 끌어 둘러봅니다.':
      mode==='landing'?'착륙 중':mode==='falling'?'절벽에서 떨어져 곧 돌아옵니다.':mode==='jumping'?'점프':'지상';
    contact.visible=mode==='ground'||mode==='jumping';
    if(next==='ground'){lookFree=false;lookOffset=0;}
    for(const button of document.querySelectorAll('[data-key]')){
      const labels=inFlight?['상승','좌선회','하강','우선회']:['앞으로','왼쪽으로','뒤로','오른쪽으로'];
      const index=['ArrowUp','ArrowLeft','ArrowDown','ArrowRight'].indexOf(button.dataset.key);
      button.setAttribute('aria-label',labels[index]);
    }
  }
  function releaseCling(){
    if(!cling) return;
    cling=false;
    clingLobe=0; clingIdle=0; clingSoundWait=0;
    if(mode==='ground') travelStatus.textContent='지상';
  }
  function orientRoll(dt){
    const n=clingNormal;
    if(velocity.lengthSq()>1e-4) shellTravel.copy(velocity);
    shellTravel.addScaledVector(n,-shellTravel.dot(n));
    if(shellTravel.lengthSq()<1e-6){
      shellTravel.set(Math.cos(heading),0,-Math.sin(heading));
      shellTravel.addScaledVector(n,-shellTravel.dot(n));
    }
    if(shellTravel.lengthSq()<1e-6) shellTravel.set(1,0,0).addScaledVector(n,-n.x);
    shellTravel.normalize();
    shellAxle.crossVectors(shellTravel,n);
    if(shellAxle.lengthSq()<1e-6) return;
    shellAxle.normalize();
    clingBasis.makeBasis(shellTravel,n,shellAxle);
    shellSpin.setFromAxisAngle(shellZ,roll);
    shellTarget.setFromRotationMatrix(clingBasis).multiply(shellSpin);
    eight.quaternion.slerp(shellTarget,dt>0?ease(8,dt):1);
    eight.position.copy(location);
    contact.position.copy(location);
    shadowMat.opacity=.12;
  }
  function mountShell(blocked){
    const fromFlight=mode==='flying'||mode==='landing';
    clingFace=blocked.face;
    clingNormal.set(blocked.nx,blocked.ny,blocked.nz);
    location.set(blocked.x,blocked.y,blocked.z);
    cling=true;
    clingLobe=0; clingIdle=0; clingSoundWait=0;
    knockWood(.55);
    if(fromFlight){
      const nx=clingNormal.x, nz=clingNormal.z;
      const dot=velocity.x*nx+velocity.z*nz;
      const tx=velocity.x-nx*dot, tz=velocity.z-nz*dot;
      const tlen=Math.hypot(tx,tz);
      const keep=Math.min(2.45, tlen);
      if(tlen>1e-4) velocity.set(tx/tlen*keep,0,tz/tlen*keep);
      else velocity.set(0,0,0);
      airY=location.y;
    }
    if(mode==='jumping'||mode==='landing'||mode==='flying'){
      verticalSpeed=0; flight.speed=0; hop=0; jumpSpeed=0; settleTime=0; tumbleRate=0;
      setMode('ground');
    }
    orientRoll(0);
    travelStatus.textContent='탑의 겉면을 따라 굴러갑니다. 위 키로 위로 구르고, Space로 떨어집니다.';
  }
  function roofUnder(x,z){
    const rig=window.STUDIO_CLING;
    if(!rig) return null;
    const over=rig.project(3,x,roofFloor+4,z);
    return over&&over.inside?over.y:null;
  }
  function standOnRoof(placed){
    const rig=window.STUDIO_CLING;
    if(!rig) return false;
    const dx=placed.x-rig.center.x, dz=placed.z-rig.center.z, len=Math.hypot(dx,dz)||1;
    const x=placed.x-dx/len*0.55, z=placed.z-dz/len*0.55;
    const face=rig.project(3,x,placed.y+2,z);
    if(!face||!face.inside) return false;
    roofFloor=face.y;
    onRoof=true;
    highFall=false;
    if(cling) releaseCling();
    location.set(x,roofFloor,z);
    groundNormal.set(0,1,0);
    velocity.y=0;
    airY=roofFloor;
    if(mode==='flying'||mode==='landing'){
      const spd=Math.hypot(velocity.x,velocity.z);
      if(spd>2.6){velocity.x*=2.6/spd;velocity.z*=2.6/spd;}
    }
    if(mode==='jumping'||mode==='landing'||mode==='flying'){
      verticalSpeed=0; flight.speed=0; hop=0; jumpSpeed=0; settleTime=0; tumbleRate=0;
      setMode('ground');
    }
    return true;
  }
  function resolveShell(sampleY){
    const rig=window.STUDIO_CLING;
    if(!rig||cling||clingLock>0) return false;
    const blocked=rig.pushOut(location.x,sampleY,location.z,.34);
    if(!blocked) return false;
    const outward=desired.x*blocked.nx+desired.z*blocked.nz;
    if(blocked.ny>.5){
      if(onRoof) return false;
      if(standOnRoof(blocked)) return true;
    }
    if(blocked.depth<.06&&outward>0) return false;
    const nDot=velocity.x*blocked.nx+velocity.z*blocked.nz;
    if(nDot<0){velocity.x-=blocked.nx*nDot;velocity.z-=blocked.nz*nDot;}
    if(mode==='ground'&&outward<-.35){mountShell(blocked);return true;}
    location.x=blocked.x;
    location.z=blocked.z;
    return false;
  }
  function shaveShell(){
    const rig=window.STUDIO_CLING;
    if(!rig||cling) return;
    const blocked=rig.pushOut(location.x,airY,location.z,.4);
    if(!blocked) return;
    if(roofDrop) return;
    const into=velocity.x*blocked.nx+velocity.z*blocked.nz+verticalSpeed*blocked.ny;
    if(!homing && (mode==='flying'||mode==='landing') && into<-0.8){
      if(blocked.ny>.5?standOnRoof(blocked):false) return;
      if(blocked.ny<=.5){mountShell(blocked);return;}
    }
    if(blocked.ny>.5){
      if(!homing&&airY<=blocked.y+.2&&standOnRoof(blocked)) return;
      airY=Math.max(airY,blocked.y);
    }else{
      location.x=blocked.x;
      location.z=blocked.z;
    }
  }
  function holdRoofDrop(){
    const rig=window.STUDIO_CLING;
    const over=rig&&rig.project(3,location.x,airY,location.z);
    if(over&&over.inside){
      const roofY=over.y+.32;
      if(airY<roofY) airY=roofY;
      verticalSpeed=0;
      return;
    }
    roofDrop=false;
    if(verticalSpeed>-1.5) verticalSpeed=-2.2;
  }
  function crawlSculpture(dt){
    const rig=window.STUDIO_CLING;
    if(!rig){ releaseCling(); return; }
    const {x:kx,y:kz}=moveInput();
    clingUp.set(0,1,0).addScaledVector(clingNormal,-clingNormal.y);
    if(clingUp.lengthSq()<0.04){
      clingUp.set(-Math.sin(orbit.yaw),0,-Math.cos(orbit.yaw));
      clingUp.addScaledVector(clingNormal,-clingUp.dot(clingNormal));
    }
    if(clingUp.lengthSq()>1e-6) clingUp.normalize();
    shellAxle.crossVectors(clingUp,clingNormal);
    if(shellAxle.lengthSq()<1e-6) shellAxle.set(Math.cos(orbit.yaw),0,-Math.sin(orbit.yaw));
    if(shellAxle.lengthSq()>1e-6){
      shellAxle.normalize();
      if(strafeAxis.lengthSq()>1e-6 && shellAxle.dot(strafeAxis)<0) shellAxle.negate();
      strafeAxis.copy(shellAxle);
    }
    desired.set(0,0,0).addScaledVector(clingUp,-kz).addScaledVector(shellAxle,kx);
    if(desired.lengthSq()>1e-6){
      desired.normalize();
      clingIdle=0;
      // Climbing costs effort; coming down carries a little weight.
      const upward=desired.dot(clingUp);
      const grade=upward>0?1-.3*upward:1-.15*upward;
      // The eight heaves over each lobe: slower while its centre is being lifted off the
      // wall, quicker as it tips over onto the next lobe. Strongest when climbing.
      const reachNow=.91+.19*Math.cos(2*roll)+.09*Math.cos(roll);
      const lift=(.38*Math.sin(2*roll)+.09*Math.sin(roll))/reachNow;
      const heave=1-(.2+.14*Math.max(0,upward))*T.MathUtils.clamp(lift*2,-1,1);
      desired.multiplyScalar(2.45*grade*heave*Math.min(1,Math.hypot(kx,kz)));
    }else{
      // Let go and it sags a hand's width down the wall before its grip holds.
      clingIdle+=dt;
      const wall=1-Math.abs(clingNormal.y);
      const sag=location.y>rig.minY+.6?.32*Math.exp(-clingIdle*2.2)*wall:0;
      desired.copy(clingUp).multiplyScalar(-sag);
    }
    velocity.lerp(desired,ease(kx||kz?6:8,dt));
    velocity.addScaledVector(clingNormal,-velocity.dot(clingNormal));
    if(velocity.lengthSq()<0.0001) velocity.set(0,0,0);
    location.addScaledVector(velocity,dt);
    const placed=rig.wrap?rig.wrap(location.x,location.y,location.z,.32):rig.project(clingFace,location.x,location.y,location.z);
    if(placed && !placed.drop && placed.ny>.55){
      // Mantle over the top edge in a short arc instead of snapping onto the roof.
      startHandoff(.34,.14);
      const wallNormal=clingNormal.clone();
      if(standOnRoof(placed)){
        if(wallNormal.y<.4){
          velocity.x+=-wallNormal.x*1.1;
          velocity.z+=-wallNormal.z*1.1;
        }
        knockWood(.32);
        pose();
        return;
      }
      handoff.until=0;
    }
    const steppingOff=placed && !placed.drop && placed.y<rig.minY+0.15 && kz>0;
    if(steppingOff && settleOnGround()) return;
    if(!placed || placed.drop || steppingOff){
      airY=Math.max(location.y,rig.minY);
      verticalSpeed=Math.min(-0.6,velocity.y);
      releaseCling();
      setMode('jumping');
      return;
    }
    clingFace=placed.face;
    clingNormal.set(placed.nx,placed.ny,placed.nz);
    location.set(placed.x,placed.y,placed.z);
    velocity.addScaledVector(clingNormal,-velocity.dot(clingNormal));
    const radius=glyphScale*(.91+.19*Math.cos(2*roll)+.09*Math.cos(roll));
    const crawlSpeed=velocity.length();
    if(crawlSpeed>0.0004) roll=wrap(roll-crawlSpeed*dt/radius);
    orientRoll(dt);
    if(crawlSpeed>0.02) heading=Math.atan2(-velocity.z,velocity.x);
    // A knock each time the eight tips over and a lobe lands on the wall. The landing lobe
    // alternates — big end, small end — and towerContact turns that into timber and steel.
    clingSoundWait=Math.max(0,clingSoundWait-dt);
    const lobeSide=Math.sign(Math.cos(roll));
    if(clingLobe!==0 && lobeSide!==0 && lobeSide!==clingLobe && crawlSpeed>0.12 && clingSoundWait<=0){
      clingSoundWait=.12;
      towerContact(Math.min(.95,.22+crawlSpeed*.28),clingLobe>0?1:-1);
    }
    if(lobeSide!==0) clingLobe=lobeSide;
  }
  // Rolling off the foot of the tower: hand the eight straight to the ground, rolling a
  // little away from the wall, instead of dropping it into a jump.
  function settleOnGround(){
    const floor=groundAt(location.x,location.z);
    if(!Number.isFinite(floor)||location.y-floor>.7) return false;
    startHandoff(.32,.05);
    const out=Math.hypot(clingNormal.x,clingNormal.z)||1;
    const awayX=clingNormal.x/out, awayZ=clingNormal.z/out;
    releaseCling();
    velocity.set(awayX*1.1,0,awayZ*1.1);
    heading=Math.atan2(-velocity.z,velocity.x);
    location.y=floor; airY=floor; verticalSpeed=0;
    clingLock=.5; settleTime=.8; hop=0; jumpSpeed=0;
    setMode('ground');
    pose();
    return true;
  }
  function rebound(impact,lobe,first){
    const along=velocity.x*Math.cos(heading)-velocity.z*Math.sin(heading);
    const side=Math.abs(along)>.14?Math.sign(along):Math.sign(Math.sin(roll)+.3*lobe)||1;
    const lift=impact*(lobe>0?.53:.57);
    jumpSpeed=lift>.48?Math.min(3.9,lift):0;
    hop=0;
    wobbleSpeed+=lobe*Math.min(4.3,impact*.76);
    tumbleRate-=side*impact*(first?.63:.19);
    if(first){
      const kick=side*impact*.15/(1+velocity.length());
      velocity.x+=Math.cos(heading)*kick+groundNormal.x*impact*.24;
      velocity.z+=-Math.sin(heading)*kick+groundNormal.z*impact*.24;
      verticalSpeed=0; settleTime=1.6;
      setMode('ground');
    }
    if(impact>.7) knock(Math.min(2.8,impact*.41),lobe);
    lastLobe=lobe; impactDelay=.14;
  }
  function touchDown(lobe){
    const impact=Math.max(0,-groundNormal.y*verticalSpeed-groundNormal.dot(velocity));
    rebound(impact,lobe,true);
  }
  function jump(){
    if(homing||waterExit||(mode!=='ground'&&!cling)) return;
    if(cling){
      if(clingNormal.y>.55){
        startHandoff(.26,.08);
        if(standOnRoof({x:location.x,y:location.y,z:location.z})) pose();
        else handoff.until=0;
      }else{
        clingShove=clingNormal.clone().multiplyScalar(2.8);
        airY=location.y;
        verticalSpeed=Math.max(3.1,clingNormal.y*3.2+3.4);
        clingLock=.45;
        releaseCling();
        hop=0; jumpSpeed=0; settleTime=0;
        setMode('jumping');
        return;
      }
    }
    if(onRoof) highFall=true;
    airY=eight.position.y; verticalSpeed=5.8;
    hop=0; jumpSpeed=0; settleTime=0;
    setMode('jumping');
  }
  function toggleFlight(){
    if(homing || waterExit) return;
    roofDrop=false;
    onRoof=false;
    highFall=false;
    if(mode==='flying'){
      setMode('landing');
      return;
    }
    if(mode!=='landing'){
      flight.yaw=orbit.yaw; flight.bank=0; flight.pitch=.16;
      flight.speed=Math.max(7.2,velocity.length());
      verticalSpeed=mode==='jumping'?Math.max(verticalSpeed,2.2):1.6;
    }else{
      verticalSpeed=Math.max(verticalSpeed,1.6);
      flight.speed=Math.max(flight.speed,7.2);
    }
    airY=eight.position.y; flight.takeoff=.68;
    hop=0; jumpSpeed=0; settleTime=0; tumbleRate=0;
    setMode('flying');
  }
  const helpButton=document.querySelector('#help'), helpPanel=document.querySelector('#help-panel');
  const audioToolbar=audioButton.parentElement;
  function placeAudioButton(){
    if(touchControls.matches) helpPanel.append(audioButton);
    else audioToolbar.prepend(audioButton);
  }
  placeAudioButton();
  touchControls.addEventListener('change',placeAudioButton);
  function setHelpOpen(open){
    helpPanel.hidden=!open;
    helpButton.setAttribute('aria-expanded',String(open));
  }
  helpButton.addEventListener('click',()=>setHelpOpen(helpPanel.hidden));
  document.addEventListener('pointerdown',e=>{
    if(helpPanel.hidden||e.target.closest('#help')||e.target.closest('#help-panel')) return;
    setHelpOpen(false);
  });
  jumpButton.addEventListener('click',jump);
  flightButton.addEventListener('click',toggleFlight);
  mobileLinkButton.addEventListener('click',()=>{if(inspecting)openArtistLink(inspecting);});
  document.addEventListener('click',e=>{
    if(e.target?.closest?.('#atlas,#help,#help-panel')) return;
    if(e.detail>0&&e.target?.closest?.('button')) canvas.focus({preventScroll:true});
  });
  function releaseStick(){stick=null;touchStick.classList.remove('is-active');}
  function clearInput(){held.clear();releaseStick();drag=null;mousePoint=null;}
  let drag=null, mousePoint=null, lookFree=false, lookOffset=0;
  const mouseEdgeWidth=16, mouseEdgeSpeed=1.85;
  function performPadAction(action){
    if(action==='map'){exhibition.showMap();return;}
    if(cliffFade||homing) return;
    if(action==='jump') jump();
    else if(action==='flight') toggleFlight();
    else if(action==='waterExit') jumpOutOfWater();
  }
  function turnView(yaw,pitch){
    orbit.yaw-=yaw;
    orbit.pitch=T.MathUtils.clamp(orbit.pitch+pitch,-1.2,.83);
    if((mode==='flying'||mode==='landing')&&!homing&&!roofDrop){
      flight.yaw=orbit.yaw; lookFree=false; lookOffset=0;
    }
  }
  // Keep the framing steady for automatic travel, reading and link selection.
  function canLookWithMouse(){
    return mousePoint&&!mousePoint.buttons&&!drag&&sceneReady&&!paused&&!document.hidden&&!cliffFade&&!homing&&!arrival&&!inspecting;
  }
  function updateMouseEdgeLook(dt){
    if(!canLookWithMouse()) return;
    const {x,y}=mousePoint, width=window.innerWidth;
    if(x<0||x>=width||y<0||y>=window.innerHeight) return;
    const distance=Math.max(0,Math.min(x,width-1-x));
    if(distance>=mouseEdgeWidth) return;
    const direction=x<width/2?-1:1;
    turnView(direction*mouseEdgeSpeed*(1-distance/mouseEdgeWidth)*dt,0);
  }
  function updatePadLook(dt){
    let x=padInput.lookX,y=padInput.lookY;
    if(padBridge) for(const key of held) if(bridgeLook[key]){
      x+=bridgeLook[key][0];y+=bridgeLook[key][1];
    }
    if((!x&&!y)||drag||cliffFade) return;
    turnView(x*1.85*dt,y*1.25*dt);
    if((mode==='flying'||mode==='landing')&&(homing||roofDrop)){
      lookFree=true; lookOffset=wrap(orbit.yaw-flight.yaw);
    }
  }
  function dismissWorkReading(){
    inspecting=0;
    exhibition.focusLabels(0);
    updateHUD();
    canvas.focus({preventScroll:true});
  }
  window.addEventListener('keydown',e=>{
    if(e.isComposing||e.key==='Process') return;
    if(e.key==='Escape'&&!helpPanel.hidden){setHelpOpen(false);helpButton.focus({preventScroll:true});return;}
    if(e.key==='Escape'&&inspecting){dismissWorkReading();return;}
    if(e.code==='F5'||((e.ctrlKey||e.metaKey)&&e.code==='KeyR')){
      e.preventDefault();
      returnHome();
      return;
    }
    if(e.code==='KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target?.closest?.('input,textarea,select,[contenteditable="true"]')){
      e.preventDefault();
      exhibition.showMap();
      return;
    }
    if(e.metaKey||e.ctrlKey||e.altKey||e.target?.closest?.('input,textarea,select,[contenteditable="true"]')) return;
    if(padBridge && (bridgeActions[e.code]||bridgeLook[e.code]||bridgeMove[e.code])){
      e.preventDefault();
      if(bridgeLook[e.code]) held.add(e.code);
      else if(bridgeMove[e.code]){
        if(!homing) held.add(e.code);
      }else if(!e.repeat&&!held.has(e.code)){
        held.add(e.code);
        performPadAction(bridgeActions[e.code]);
      }
      return;
    }
    if(e.target?.closest?.('#atlas')) return;
    if(homing){
      if(e.code==='Space'||keyDir[e.code]||e.code==='ShiftLeft'||e.code==='ShiftRight'||e.code==='KeyF') e.preventDefault();
      return;
    }
    if(e.code==='Space'||e.code==='ShiftLeft'||e.code==='ShiftRight'||e.code==='KeyF'){
      if(e.code==='Space'&&e.target?.closest?.('button')) return;
      if(e.code.startsWith('Shift')&&e.target?.closest?.('button')) return;
      e.preventDefault();
      if(e.repeat||held.has(e.code)) return;
      held.add(e.code);
      if(e.code==='Space') jump(); else toggleFlight();
      return;
    }
    if(!keyDir[e.code]) return;
    e.preventDefault(); held.add(e.code);
  });
  window.addEventListener('keyup',e=>held.delete(e.code));
  window.addEventListener('blur',()=>{paused=true;clearInput();padInput=readPad(false);syncTravelAudio(true);});
  window.addEventListener('focus',()=>{paused=false;syncTravelAudio(true);});
  document.addEventListener('visibilitychange',()=>{if (document.hidden) { clearInput(); padInput=readPad(false); previews.pause(); exhibition.pause(); } syncTravelAudio(true);});
  const stickRadius=39;
  function positionStick(x,y,thumbX,thumbY){
    touchStick.style.setProperty('--stick-x',x+'px');
    touchStick.style.setProperty('--stick-y',y+'px');
    touchStick.style.setProperty('--thumb-x',thumbX+'px');
    touchStick.style.setProperty('--thumb-y',thumbY+'px');
  }
  const world=canvas.closest('#world');
  function blockTouchSelection(e){
    if(touchControls.matches||e.pointerType==='touch') e.preventDefault();
  }
  world.addEventListener('selectstart',blockTouchSelection);
  world.addEventListener('contextmenu',blockTouchSelection);
  function trackMouse(e){
    if(e.pointerType==='mouse') mousePoint={x:e.clientX,y:e.clientY,buttons:e.buttons};
  }
  canvas.addEventListener('pointerenter',trackMouse);
  canvas.addEventListener('pointerleave',e=>{
    if(e.pointerType==='mouse') mousePoint=null;
  });
  canvas.addEventListener('pointerdown',e=>{
    trackMouse(e);
    if(e.button!==0||cliffFade) return;
    const rect=canvas.getBoundingClientRect();
    const isStick=e.pointerType==='touch' && e.clientX<rect.left+rect.width/2;
    if(isStick?stick:drag) return;
    if(e.pointerType==='touch') e.preventDefault();
    canvas.focus({preventScroll:true}); canvas.setPointerCapture(e.pointerId);
    if(isStick){
      const base=touchStick.getBoundingClientRect();
      const onBase=Math.hypot(e.clientX-base.x-base.width/2,e.clientY-base.y-base.height/2)<base.width/2;
      stick={id:e.pointerId,ox:e.clientX,oy:e.clientY,x:0,z:0,moved:false,onBase};
      positionStick(e.clientX-rect.left,e.clientY-rect.top,0,0);
      touchStick.classList.add('is-active');
      return;
    }
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,ox:e.clientX,oy:e.clientY,moved:false};
  });
  canvas.addEventListener('pointermove',e=>{
    const previousMousePoint=mousePoint;
    const isMouse=e.pointerType==='mouse';
    trackMouse(e);
    if(stick?.id===e.pointerId){
      const dx=e.clientX-stick.ox,dy=e.clientY-stick.oy,length=Math.hypot(dx,dy);
      const scale=length>stickRadius?stickRadius/length:1;
      stick.moved||=length>5;
      const strength=length>5?scale/stickRadius:0;
      stick.x=dx*strength;stick.z=dy*strength;
      const rect=canvas.getBoundingClientRect();
      positionStick(stick.ox-rect.left,stick.oy-rect.top,dx*scale,dy*scale);
      return;
    }
    if(drag?.id!==e.pointerId){
      if(isMouse&&previousMousePoint&&canLookWithMouse())
        turnView((e.clientX-previousMousePoint.x)*.0035,(e.clientY-previousMousePoint.y)*.0026);
      return;
    }
    if(Math.hypot(e.clientX-drag.ox, e.clientY-drag.oy)>5){
      drag.moved=true;
      if((mode==='flying'||mode==='landing') && (homing||roofDrop)){
        lookFree=true;
        lookOffset=wrap(orbit.yaw-flight.yaw);
      }
    }
    turnView((e.clientX-drag.x)*.006,(e.clientY-drag.y)*.0045);
    drag.x=e.clientX; drag.y=e.clientY;
  });
  function openArtistLink(id){
    const raw=window.STUDIO_ARTIST_LINKS?.[id];
    let url=null;try{const parsed=new URL(raw);if(['https:','http:'].includes(parsed.protocol))url=parsed.href;}catch{}
    if(url)window.open(url,'_blank','noopener,noreferrer');
    else{const note=document.querySelector('#artist-link-note');note.textContent='이 작가의 링크는 준비 중입니다.';note.hidden=false;clearTimeout(note.hideTimer);note.hideTimer=setTimeout(()=>note.hidden=true,2500);}
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name,e=>{
    if(name==='pointerup') trackMouse(e);
    if(name==='pointercancel'&&e.pointerType==='mouse') mousePoint=null;
    const isStick=stick?.id===e.pointerId;
    const gesture=isStick?stick:drag;
    if(gesture?.id!==e.pointerId) return;
    if(isStick)releaseStick();
    else drag=null;
    if(name!=='pointerup'||gesture.moved||gesture.onBase||cliffFade) return;
    const work=previews.press(e.clientX,e.clientY,!isStick&&e.pointerType==='touch'?28:0);
    if(work?.artistLink)openArtistLink(work.artistLink);
    else if(work&&!waterExit&&mode!=='falling')travelToWork(work.id);
  });

  function pose() {
    terrainTilt.setFromUnitVectors(up,groundNormal);
    orientation.set(wobble,heading,roll,'YXZ');
    eight.quaternion.setFromEuler(orientation).premultiply(terrainTilt);
    downLocal.copy(groundNormal).negate().applyQuaternion(inverse.copy(eight.quaternion).invert());
    let reach=-Infinity, foot=outline[0];
    for(const p of outline){
      const distance=p.x*downLocal.x+p.y*downLocal.y;
      if(distance>reach){reach=distance;foot=p;}
    }
    // The two rims can touch different terrain triangles on a rough patch.
    let bodyY=-Infinity;
    for(const p of outline){
      if(p.x*downLocal.x+p.y*downLocal.y<reach-.36) continue;
      for(let side=-1;side<=1;side+=2){
        rimOffset.set(p.x,p.y,side*thickness*.5).multiplyScalar(glyphScale).applyQuaternion(eight.quaternion);
        const ground=onRoof?roofFloor:groundAt(location.x+rimOffset.x,location.z+rimOffset.z);
        if(Number.isFinite(ground)) bodyY=Math.max(bodyY,ground-rimOffset.y);
      }
    }
    if(!Number.isFinite(bodyY)) bodyY=location.y+reach*glyphScale;
    eight.position.set(location.x,bodyY+bevel*glyphScale/groundNormal.y+hop,location.z);
    contact.position.copy(location).addScaledVector(groundNormal,.004);
    contact.quaternion.copy(terrainTilt).multiply(shadowHeading.setFromAxisAngle(up,heading));
    shadowMat.opacity=.88*Math.exp(-hop*2.2/glyphScale);
    blendHandoff();
    return foot.y;
  }
  function fly(dt,turn,climb,guide){
    const landing=mode==='landing';
    const guided=!!guide;
    const arcLanding=(landing && !guided) || !!(guided && guide.arc);
    flight.takeoff=Math.max(0,flight.takeoff-dt);
    const analogSteering=stick||padInput.moveX||padInput.moveZ;
    const keyboardSteering=!guided&&!analogSteering;
    flight.steer=keyboardSteering?T.MathUtils.lerp(flight.steer,turn,ease(5.5,dt)):turn;
    flight.bank+=(-flight.steer*(keyboardSteering?.82:1.2)-flight.bank)*ease(guided?5:keyboardSteering?6:11,dt);
    if(!guided){
      const yawSpeed=flight.steer*(keyboardSteering?1.75:2.6)-Math.sin(flight.bank)*(keyboardSteering?.42:.85);
      flight.yaw=wrap(flight.yaw-yawSpeed*dt);
    }
    if(arcLanding){
      const glide=guide&&guide.glide!=null?guide.glide:2.2;
      flight.speed+=(glide-flight.speed)*ease(guided?4.5:.8,dt);
      if(roofDrop) verticalSpeed+=(0-verticalSpeed)*ease(8,dt);
      else verticalSpeed=Math.max(-12,verticalSpeed-flightGravity*dt);
    }else if(!guided) flight.speed+=((9.4-.4*Math.sin(flight.pitch))-flight.speed)*ease(3.1,dt);
    const forwardSpeed=flight.speed*Math.cos(Math.max(0,flight.pitch));
    velocity.set(-Math.sin(flight.yaw)*forwardSpeed,0,-Math.cos(flight.yaw)*forwardSpeed);
    if(!(guided&&guide.drop)) location.addScaledVector(velocity,dt);
    const surface=groundAt(location.x,location.z,groundNormal);
    const supported=Number.isFinite(surface);
    if(supported && airY<surface+1.55) exhibition.constrain(location, airY);
    if(supported) location.y=surface;
    if(!supported && (landing||(guided&&guide.drop)) && !homing){
      startFall();
      return;
    }
    if(!arcLanding){
      const targetVertical=guided&&guide.drop?-guide.sink:guided&&guide.hold!=null?guide.hold:flight.speed*Math.sin(flight.pitch);
      verticalSpeed+=(targetVertical-verticalSpeed)*ease(guided?5.4:5.6,dt);
    }
    airY+=verticalSpeed*dt;
    if(roofDrop) holdRoofDrop();
    else shaveShell();
    if(mode==='ground') return;
    const targetPitch=roofDrop?-.42:guided&&!arcLanding?(guide.drop?-.04:climb*.55+.12):arcLanding?T.MathUtils.clamp(Math.atan2(verticalSpeed,Math.max(2.4,flight.speed)),-.72,.32):climb*.24+.14*flight.takeoff/.68;
    flight.pitch+=(targetPitch-flight.pitch)*ease(arcLanding?5.8:guided?5.2:4.6,dt);

    previousAttitude.copy(eight.quaternion);
    const lobe=supported&&pose()>.08?1:-1;
    const restingY=supported?eight.position.y:airY-2;
    if(!supported) eight.position.set(location.x,airY,location.z);
    if(supported && (landing||(guided&&(guide.drop||guide.arc))) && airY<=restingY){
      roofDrop=false;
      flight.speed=0;
      // Guided flights retain the impact too: sound and rebound use the actual descent speed.
      wasMoving=true;
      touchDown(lobe);
      return;
    }
    if(supported && !landing && !(guided&&(guide.drop||guide.arc))){
      const launchBlend=1-flight.takeoff/.68;
      const clearance=location.y+.68/groundNormal.y;
      const floor=T.MathUtils.lerp(restingY,Math.max(restingY,clearance),launchBlend);
      if(airY<floor){airY=floor;verticalSpeed=Math.max(0,verticalSpeed);}
      if(airY>42){airY=42;verticalSpeed=Math.min(0,verticalSpeed);}
    }
    const gap=Math.max(0,airY-restingY);
    orientation.set(-.85+flight.pitch,flight.yaw,flight.bank,'YZX');
    airAttitude.setFromEuler(orientation);
    airAttitude.slerp(eight.quaternion,1-T.MathUtils.smoothstep(gap,0,1.25));
    eight.quaternion.copy(previousAttitude).slerp(airAttitude,ease(12,dt));
    eight.position.y=airY;
    shadowMat.opacity=.88*Math.exp(-gap*5);
  }
  const veil=document.querySelector('#veil');
  const veilMist=veil.querySelector('.mist'), veilFill=veil.querySelector('.fill');
  let fogStart=0, fogPlaced=false;
  let homeTarget={x:0,z:0,settle:true}, hoverTime=0, arrival=null, inspecting=0;
  function travelToWork(id){
    const frame=previews.viewFor(id,camera.aspect,camera.fov);if(!frame)return;
    if(!homing&&mode==='ground'&&Math.hypot(location.x-frame.landing.x,location.z-frame.landing.z)<1.5){inspecting=Number(id);return;}
    flyTo(frame.landing.x,frame.landing.z,false,false,Number(id));
  }
  function flyTo(x,z,settleHome,rush,viewId=0){
    if(waterExit || cliffFade || !Number.isFinite(groundAt(x,z))) return;
    releaseCling(); onRoof=roofDrop=highFall=false;
    const route=previews.travelRoute(location,{x,z});
    const next=route.shift()||{x,z};x=next.x;z=next.z;
    const dx=location.x-x, dz=location.z-z;
    const distance=Math.hypot(dx,dz);
    homeTarget={x,z,route,settle:!!settleHome,rush:!!rush,viewId};inspecting=0;
    arrival=null; homeStage='climb';
    if(!homing){
      if(distance<.45&&!settleHome) return;
      clearInput(); velocity.set(0,0,0);
      homing=true; homeStage='climb'; lookFree=false; lookOffset=0;
      flight.yaw=distance<.25?orbit.yaw:Math.atan2(dx,dz);
      flight.bank=0; flight.pitch=.55; flight.speed=5.1; flight.takeoff=.68;
      airY=eight.position.y; verticalSpeed=6.2;
      hop=jumpSpeed=0; settleTime=0; tumbleRate=0;
      setMode('flying');
    }
    travelStatus.textContent=settleHome?'이륙해서 처음 위치로 돌아갑니다':'이륙해서 그 위치로 이동합니다';
  }
  const spawn = exhibition.spawn;
  function returnHome(){ flyTo(spawn.x, spawn.z, true, false); }
  function finishTravel(){
    homing=false; hoverTime=0;
    velocity.set(0,0,0); verticalSpeed=0; flight.speed=0;
    location.y=groundAt(location.x,location.z,groundNormal);
    arrival={
      x:homeTarget.x, z:homeTarget.z, pose:homeTarget.settle,
      heading:homeTarget.settle?.52:flight.yaw,
      roll:homeTarget.settle?-.13:roll,
      yaw:homeTarget.settle?.20:orbit.yaw,
      pitch:homeTarget.settle?.075:orbit.pitch
    };
    setMode('ground'); pose(); updateHUD();
    if(homeTarget.viewId){inspecting=homeTarget.viewId;orbit.yaw=0;orbit.pitch=.08;}
    travelStatus.textContent=homeTarget.settle?'처음 위치에 내려왔습니다':'그 위치에 내려왔습니다';
  }
  function stepHome(dt){
    if(mode==='ground'){ finishTravel(); return; }
    if(homeTarget.route?.length&&Math.hypot(location.x-homeTarget.x,location.z-homeTarget.z)<1.3){
      const next=homeTarget.route.shift();homeTarget.x=next.x;homeTarget.z=next.z;
      homeStage='cruise';
    }
    const dx=location.x-homeTarget.x, dz=location.z-homeTarget.z;
    const distance=Math.hypot(dx,dz);
    const floor=groundAt(location.x,location.z);
    const altitude=Number.isFinite(floor)?airY-floor:8;
    if(homeStage==='down' && !Number.isFinite(floor)){
      homing=false;
      startFall();
      return;
    }
    if(homeStage==='hover') hoverTime+=dt; else hoverTime=0;
    const rush=!!homeTarget.rush;
    if(homeStage==='climb'){
      if(flight.takeoff<=.05&&altitude>(rush?2.2:4.4)) homeStage=distance<6.2&&!homeTarget.route?.length?'down':'cruise';
    }else if(homeStage==='cruise'&&distance<6.2&&!homeTarget.route?.length) homeStage='down';
    else if(homeStage==='hover'&&(hoverTime>(rush?.1:.22)||distance<.4)) homeStage='down';
    if(homeStage!=='hover'&&distance>.4){
      const desired=Math.atan2(dx,dz);
      flight.yaw+=wrap(desired-flight.yaw)*Math.min(1,dt*(distance<8?4.2:5));
    }
    flight.bank*=Math.max(0,1-dt*5);
    let speedGoal=0, climb=0, guide=null;
    if(homeStage==='climb'){
      speedGoal=rush?Math.min(9,Math.max(distance,3.6)):Math.min(6.8,Math.max(distance,4.2)); climb=1; guide={};
    }else if(homeStage==='cruise'){
      speedGoal=rush?(distance>18?13:distance>8?9:4.5):(distance>16?9.5:distance>7?7.2:5);
      if(homeTarget.route?.length)speedGoal=Math.min(speedGoal,Math.max(1.7,distance*1.3));
      climb=altitude<(rush?3.2:4)?.5:altitude>(rush?5.2:6.2)?-.3:0; guide={};
    }else if(homeStage==='hover'){
      speedGoal=0; guide={hold:altitude<3.2?.8:altitude>5?-.6:0};
    }else{
      // Aim with the remaining fall time, including the current downward velocity.
      const dropHeight=Math.max(altitude-.45,.1);
      const dropTime=(verticalSpeed+Math.sqrt(verticalSpeed*verticalSpeed+2*flightGravity*dropHeight))/flightGravity;
      speedGoal=Math.min(rush?9:7.4, distance/Math.max(.35,dropTime));
      guide={arc:true, glide:speedGoal};
    }
    flight.speed+=(speedGoal-flight.speed)*Math.min(1,dt*(homeStage==='climb'?6.5:4.2));
    if(homeStage==='hover') flight.speed*=Math.max(0,1-dt*4);
    fly(dt,0,climb,guide);
    if(homeStage==='hover'){
      const pull=Math.min(1,dt*2.4);
      location.x+=(homeTarget.x-location.x)*pull;
      location.z+=(homeTarget.z-location.z)*pull;
      velocity.set(0,0,0);
    }else if(mode!=='ground'&&homeStage==='down'&&altitude<1.6){
      const pull=Math.min(1,dt*3,dt*2.2/Math.max(distance,.001));
      location.x+=(homeTarget.x-location.x)*pull;
      location.z+=(homeTarget.z-location.z)*pull;
    }
    if(mode==='ground') finishTravel();
  }
  function updateHomeFog(now){
    if(!homing) return;
    const rise=1100, hold=320, fall=1300, t=now-fogStart;
    if(t>=rise+hold+fall){
      veilMist.style.opacity='0'; veilFill.style.opacity='0';
      veil.hidden=true; homing=false; fogPlaced=false;
      travelStatus.textContent='지상';
      return;
    }
    let mist, fill, shift;
    if(t<rise){
      const u=t/rise, e=u*u*(3-2*u), f=Math.max(0,(u-.42)/.58);
      mist=e; fill=f*f*(3-2*f); shift=34*(1-e);
    }else if(t<rise+hold){
      mist=1; fill=1; shift=0;
      if(!fogPlaced){fogPlaced=true; reset(); travelStatus.textContent='안개가 걷히며 처음 위치가 보입니다';}
    }else{
      const u=(t-rise-hold)/fall, e=u*u*(3-2*u);
      mist=1-e; fill=Math.max(0,1-Math.min(1,u/.75)); shift=-16*e;
    }
    veilMist.style.opacity=mist.toFixed(3);
    veilMist.style.transform=`translate3d(0,${shift.toFixed(2)}%,0) scale(${(1.04+mist*.08).toFixed(3)})`;
    veilFill.style.opacity=fill.toFixed(3);
  }
  let fallStartedAt=0, cliffFade=null;
  function beginCliffFade(now, target){
    if(cliffFade) return;
    if(homing){homing=false; hoverTime=0;}
    cliffFade={start:now, placed:false, x:target?target.x:null, z:target?target.z:null, lookX:target&&target.lookX, lookZ:target&&target.lookZ};
    veil.hidden=false;
    travelStatus.textContent=target?'화면이 걷히며 그 전시로 이동합니다':'화면이 걷히며 처음 위치로 돌아갑니다';
  }
  function placeFadeTarget(){
    releaseCling();
    onRoof=false;
    highFall=false;
    clearInput();
    velocity.set(0,0,0); verticalSpeed=0; hop=0; jumpSpeed=0; settleTime=0; tumbleRate=0;
    flight.speed=0; flight.bank=0;
    location.x=cliffFade.x; location.z=cliffFade.z;
    const floor=groundAt(location.x,location.z,groundNormal);
    if(Number.isFinite(floor)) location.y=floor;
    airY=location.y;
    setMode('ground');
    resolveShell(location.y+.32);
    const dx=(cliffFade.lookX??cliffFade.x)-location.x, dz=(cliffFade.lookZ??cliffFade.z)-location.z;
    if(Math.hypot(dx,dz)>0.8){
      orbit.yaw=Math.atan2(-dx,-dz);
      orbit.pitch=.1;
      heading=Math.atan2(-dz,dx);
    }
    if(cling) orientRoll(0); else pose();
    view(0,true); updateHUD();
  }
  function updateCliffFade(now){
    if(!cliffFade) return;
    const rise=780, hold=160, fall=980, t=now-cliffFade.start;
    const fade=u=>{const x=Math.min(1,Math.max(0,u)); return x*x*(3-2*x);};
    if(t>=rise && !cliffFade.placed){
      cliffFade.placed=true;
      if(cliffFade.x==null){reset(); travelStatus.textContent='처음 위치가 보입니다';}
      else{placeFadeTarget(); travelStatus.textContent='그 전시에 도착했습니다';}
    }
    if(t>=rise+hold+fall){
      veilMist.style.opacity='0'; veilFill.style.opacity='0';
      veil.hidden=true; cliffFade=null;
      travelStatus.textContent='지상';
      return;
    }
    let cover;
    if(t<rise) cover=fade(t/rise);
    else if(t<rise+hold) cover=1;
    else cover=1-fade((t-rise-hold)/fall);
    veilMist.style.opacity=String(cover);
    veilMist.style.transform='none';
    veilFill.style.opacity=String(cover);
  }
  function startFall(){
    if(mode==='falling'||homing) return;
    roofDrop=false;
    onRoof=false;
    highFall=false;
    airY=eight.position.y;
    verticalSpeed=Math.min(0, verticalSpeed, jumpSpeed);
    hop=0; jumpSpeed=0; settleTime=0; tumbleRate=0;
    fallStartedAt=performance.now();
    setMode('falling');
  }
  function fall(dt){
    verticalSpeed=Math.max(-48, verticalSpeed-22*dt);
    airY+=verticalSpeed*dt;
    location.y=airY;
    eight.position.set(location.x, airY, location.z);
    eight.rotateX(dt*.9);
    eight.rotateZ(-dt*1.7);
  }
  function move(dt) {
    if(mode==='falling'){fall(dt);return;}
    if(arrival&&(held.size||stick?.moved||padInput.moving)) arrival=null;
    const {x,y:z}=moveInput();
    if(mode==='flying'||mode==='landing'){
      if(cling) releaseCling();
      const analog=stick||padInput.moveX||padInput.moveZ;
      fly(dt,analog?x:Math.sign(x),analog?-z:-Math.sign(z));return;
    }
    desired.set(x,0,z);
    if(desired.lengthSq()>0){
      const effort=desired.length();
      desired.normalize().applyAxisAngle(up,orbit.yaw);
      if(!cling){
        const uphill=-groundNormal.dot(desired)/groundNormal.y;
        desired.multiplyScalar(2.60*effort*T.MathUtils.clamp(1-.50*uphill,.70,1.30));
      }
    }
    if(clingShove){ velocity.add(clingShove); clingShove=null; }
    clingLock=Math.max(0,clingLock-dt);
    if(!cling && !onRoof && mode==='ground' && z<0){
      const rig=window.STUDIO_CLING;
      const blocked=rig&&rig.pushOut(location.x,location.y+.45,location.z,2.2);
      if(blocked&&blocked.ny<.5) mountShell(blocked);
    }
    if(cling){ crawlSculpture(dt); return; }
    settleTime=Math.max(0,settleTime-dt);
    const brake=mode==='jumping'?.40:T.MathUtils.lerp(6.8,1.5,T.MathUtils.smoothstep(settleTime,0,.85));
    velocity.lerp(desired,ease(x||z?(mode==='jumping'?2.8:4.5):brake,dt));
    if(velocity.lengthSq()<.0001) velocity.set(0,0,0);
    const speed=velocity.length();
    location.addScaledVector(velocity,dt);
    const surface=groundAt(location.x,location.z,groundNormal);
    if(onRoof){
      const deck=roofUnder(location.x,location.z);
      if(deck==null){
        onRoof=false;
        if(mode!=='jumping'){
          airY=roofFloor;
          verticalSpeed=-0.8;
          clingLock=.35;
          highFall=true;
          settleTime=0;
          setMode('jumping');
          return;
        }
      }else{
        roofFloor=deck;
        location.y=deck;
        groundNormal.set(0,1,0);
        if(mode==='jumping' && airY<=deck && verticalSpeed<=0){
          highFall=false;
          airY=deck;
          const lobe=pose()>.08?1:-1;
          touchDown(lobe);
          lastLobe=lobe;
          return;
        }
      }
    }
    if(!onRoof){
      if((mode==='ground'||mode==='jumping') && !Number.isFinite(surface)){
        startFall();
        return;
      }
      if(highFall && mode==='jumping' && Number.isFinite(surface) && airY>surface+1.4) location.y=Math.max(surface, airY);
      else location.y=surface;
      if(highFall && mode==='ground') highFall=false;
    }
    if(mode==='ground'&&!onRoof&&resolveShell(location.y+.32)) return;
    const freeSpin=mode==='jumping'||hop>0||jumpSpeed>0;
    // Reference motion: integrate the actual outline's support radius over distance.
    if(speed>.01){
      tangent.copy(velocity);
      tangent.y=-velocity.dot(groundNormal)/groundNormal.y;
      terrainTilt.setFromUnitVectors(up,groundNormal);
      tangent.applyQuaternion(inverse.copy(terrainTilt).invert());
      let target=Math.atan2(-tangent.z,tangent.x);
      const reverse=Math.abs(wrap(target-heading))>Math.PI/2;
      if(reverse) target+=Math.PI;
      heading=wrap(target);
      if(!freeSpin && dt>0){
        const next=rollByDistance(roll,(reverse?-1:1)*tangent.length()*dt);
        rollRate=wrap(next-roll)/dt; roll=next;
      }
    }else if(!freeSpin) rollRate=0;
    if(freeSpin){
      roll=wrap(roll+(rollRate+tumbleRate)*dt);
      rollRate*=Math.exp(-.18*dt);
    }
    tumbleRate*=Math.exp(-2.8*dt);
    const moving=speed>.1;
    if(moving&&!wasMoving)wobbleSpeed+=.36;
    wasMoving=moving;
    impactDelay-=dt;
    const fallingTilt=mode==='jumping'?.17*(lastLobe||1)*T.MathUtils.smoothstep(-verticalSpeed,0,4):0;
    const rockTarget=.035*Math.sin(roll*2.0)*Math.min(1,speed)+fallingTilt;
    wobbleSpeed+=((rockTarget-wobble)*56-wobbleSpeed*6.0)*dt;wobble+=wobbleSpeed*dt;
    let lobe=pose()>.08?1:-1;
    if(mode==='jumping'){
      verticalSpeed-=gravity*dt; airY+=verticalSpeed*dt;
      if(resolveShell(airY)) return;
      const gap=airY-eight.position.y;
      if(gap<=0 && verticalSpeed<=0){
        highFall=false;
        touchDown(lobe);
      }else{
        eight.position.y+=Math.max(0,gap);
        shadowMat.opacity=.88*Math.exp(-Math.max(0,gap)*5);
      }
      lastLobe=lobe;return;
    }
    if(settleTime===0 && lastLobe && lobe!==lastLobe && speed>.65 && impactDelay<=0){
      wobbleSpeed+=(lobe>0?1:-1)*Math.min(1.55,speed*.31);
      impactDelay=.14;knock(speed,lobe);
    }
    lastLobe=lobe;
    if(hop>0||jumpSpeed>0){
      hop+=jumpSpeed*dt-.5*gravity*dt*dt;
      jumpSpeed-=gravity*dt;
      if(hop<=0){
        if(settleTime>0) rebound(-jumpSpeed,lobe,false);
        else {if(jumpSpeed<-.72)knock(.4,lobe);hop=0;jumpSpeed=0;}
      }
    }
    pose();
  }
  function view(dt,snap=false){
    if(inspecting&&!homing){
      if(held.size||stick?.moved||drag?.moved||padInput.moving||mode!=='ground')inspecting=0;
      else{
        const frame=previews.viewFor(inspecting,camera.aspect,camera.fov);
        if(frame){
          exhibition.focusLabels(inspecting);
          orbit.yaw=Math.atan2(frame.inward.x,frame.inward.z);
          heading=Math.atan2(frame.inward.z,-frame.inward.x);
          camera.position.lerp(frame.eye,snap?1:ease(4.5,dt));gaze.lerp(frame.target,snap?1:ease(4.5,dt));
          camera.lookAt(gaze);sky.position.copy(camera.position);follow.copy(location);
          sun.position.copy(location).add(lightOffset);sun.target.position.copy(location);return;
        }
      }
    }
    exhibition.focusLabels(0);
    followPoint.copy(location);
    if(mode==='falling'){
      followPoint.y=airY-.2;
    }else if(mode==='flying'||mode==='landing'){
      followPoint.y=Math.max(location.y,eight.position.y-.36);
      if(!homing && !roofDrop && drag){
        flight.yaw=orbit.yaw;
        lookFree=false; lookOffset=0;
      }else if(drag||lookFree){
        if(drag) lookOffset=wrap(orbit.yaw-flight.yaw);
        orbit.yaw=wrap(flight.yaw+lookOffset);
      }else orbit.yaw+=wrap(flight.yaw-orbit.yaw)*ease(homing?8:3.2,dt);
    }else if(waterExit){
      followPoint.y=eight.position.y-.36;
    }else if(mode==='jumping'){
      followPoint.y+=Math.max(0,eight.position.y-location.y-.32)*.32;
    }
    follow.lerp(followPoint,snap?1:ease(7.5,dt));
    const aspect=camera.aspect;
    const portraitDistance=1.62+printWidth/(2*Math.tan(T.MathUtils.degToRad(camera.fov/2))*aspect*.86);
    const pitTarget=exhibition.interior(location.x,location.z);
    pitBlend+=(pitTarget-pitBlend)*(snap?1:ease(3.2,dt));
    const pit=(mode==='ground'||mode==='jumping')?pitBlend:pitBlend*.22;
    let radius=Math.max(7.6,portraitDistance);
    radius+=(Math.min(radius,3.65)-radius)*pit;
    if(pit>.3){
      const ux=Math.sin(orbit.yaw), uz=Math.cos(orbit.yaw);
      for(let i=0;i<4;i++){
        const dist=Math.cos(orbit.pitch)*radius;
        if(groundAt(follow.x+ux*dist, follow.z+uz*dist)<location.y+.72) break;
        radius*=.74;
      }
    }
    const horizontal=Math.cos(orbit.pitch)*radius;
    const lookUp=Math.max(0,-orbit.pitch);
    gaze.set(follow.x,follow.y+.87+lookUp*radius*.92,follow.z);
    cameraGoal.set(follow.x+Math.sin(orbit.yaw)*horizontal,gaze.y+Math.sin(orbit.pitch)*radius,follow.z+Math.cos(orbit.yaw)*horizontal);
    camera.position.lerp(cameraGoal,snap?1:ease(17,dt));
    // Raise the eye enough to keep the sight line above any intervening ridge.
    if(mode!=='falling' && orbit.pitch>-0.08) for(let i=1;i<=8;i++){
      const t=i/8;
      const x=T.MathUtils.lerp(eight.position.x,camera.position.x,t);
      const z=T.MathUtils.lerp(eight.position.z,camera.position.z,t);
      const ground=groundAt(x,z);
      if(!Number.isFinite(ground)) continue;
      const minEye=eight.position.y+(ground+.11+.37*t-eight.position.y)/t;
      if(minEye>camera.position.y){
        const below=groundAt(camera.position.x,camera.position.z);
        const mild=Math.max(camera.position.y, (Number.isFinite(below)?below:camera.position.y)+.32);
        camera.position.y=minEye+(mild-minEye)*pit;
      }
    }
    const eyeFloor=groundAt(camera.position.x,camera.position.z);
    if(mode!=='falling' && Number.isFinite(eyeFloor)) camera.position.y=Math.max(camera.position.y, eyeFloor+.22);
    camera.lookAt(gaze); sky.position.copy(camera.position);
    fields.position.set(Math.round(location.x/fieldWidth)*fieldWidth,0,Math.round(location.z/fieldWidth)*fieldWidth);
    sun.position.copy(location).add(lightOffset);sun.target.position.copy(location);
  }
  const lightOffset=new T.Vector3(-5.5,9,-4.8);
  function updateHUD(){
    waterExitButton.hidden=!!waterExit || homing || !exhibition.waterAt(location.x,location.z,eight.position.y);
    mobileLinkButton.hidden=!inspecting || !window.STUDIO_ARTIST_LINKS?.[inspecting];
  }
  function reset(){
    inspecting=0;
    clearInput();location.set(spawn.x,0,spawn.z);velocity.set(0,0,0);orbit.yaw=.20;orbit.pitch=.075;
    location.y=groundAt(spawn.x,spawn.z,groundNormal);
    heading=.52;roll=-.13;hop=jumpSpeed=wobble=wobbleSpeed=impactDelay=0;lastLobe=0;wasMoving=false;
    settleTime=0; tumbleRate=rollRate=0; waterExit=null;
    onRoof=false; highFall=false; roofDrop=false;
    airY=0;verticalSpeed=0;setMode('ground');
    pose();view(0,true);updateHUD();
  }
  function jumpOutOfWater(){
    if(waterExit || homing || cliffFade) return;
    const target=exhibition.waterExitPoint(location.x,location.z,eight.position.y);
    if(!target) return;
    clearInput(); releaseCling(); arrival=null;
    onRoof=roofDrop=highFall=false;
    const distance=Math.hypot(target.x-location.x,target.z-location.z);
    waterExit={start:eight.position.clone(),target,elapsed:0,duration:T.MathUtils.clamp(distance/8,1.6,3.1),
      lift:Math.max(8,target.waterLevel+8-Math.min(eight.position.y,target.y+.4))};
    airY=eight.position.y; hop=jumpSpeed=settleTime=tumbleRate=0;
    velocity.set(0,0,0); verticalSpeed=0;
    setMode('jumping'); updateHUD();
    travelStatus.textContent='높이 점프해서 물 밖으로 나갑니다';
    const jump=waterExit;
    if(audible) armAudio().then(()=>{if(waterExit===jump) playWaterLaunch();});
  }
  function stepWaterExit(dt){
    const jump=waterExit;
    jump.elapsed+=dt;
    const u=Math.min(1,jump.elapsed/jump.duration), slide=u*u*(3-2*u);
    location.x=T.MathUtils.lerp(jump.start.x,jump.target.x,slide);
    location.z=T.MathUtils.lerp(jump.start.z,jump.target.z,slide);
    location.y=groundAt(location.x,location.z,groundNormal);
    airY=T.MathUtils.lerp(jump.start.y,jump.target.y+.4,u)+4*jump.lift*u*(1-u);
    heading=Math.atan2(-(jump.target.z-jump.start.z),jump.target.x-jump.start.x);
    roll=wrap(roll-dt*2.2); wobble=0;
    pose(); eight.position.y=Math.max(eight.position.y,airY);
    shadowMat.opacity=.88*Math.exp(-Math.max(0,airY-location.y-.4)*3);
    if(u>=1){
      // Hand the arc's actual downward speed to the existing landing response.
      // It supplies the impact sound, rebound and smaller settling bounces.
      const landingSpeed=(jump.target.y+.4-jump.start.y-4*jump.lift)/jump.duration;
      waterExit=null; hop=jumpSpeed=rollRate=tumbleRate=0;
      velocity.set(0,0,0); verticalSpeed=Math.min(-1,landingSpeed);
      const lobe=pose()>.08?1:-1;
      touchDown(lobe); pose(); updateHUD();
      travelStatus.textContent='물 밖에 착지했습니다';
    }
  }
  waterExitButton.addEventListener('click',jumpOutOfWater);
  window.STUDIO_TRAVEL=(x,z,id)=>{
    if(id){travelToWork(id);return;}
    if(!waterExit && !cliffFade && Number.isFinite(groundAt(x,z))) flyTo(x,z,false,false);
  };
  document.querySelector('#home-title').addEventListener('click',returnHome);
  function resize(){renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();view(0,true);}
  window.addEventListener('resize',resize);resize();reset();
  // The mob mount follows the catalog rather than a hard-coded exhibition number.
  const mobMount=exhibition.mounts.find(m=>window.StudioPreview.describe(m).kind==='mob');
  if(Number(new URLSearchParams(window.location.search).get('work'))===mobMount.id){
    const mount=mobMount;
    location.set(mount.x,0,mount.z+10);location.y=groundAt(location.x,location.z,groundNormal);
    orbit.yaw=0;orbit.pitch=.08;heading=.52;pose();view(0,true);
  }
  let layoutCheck=null,layoutReported=false,travelCheck=null;
  if(new URLSearchParams(window.location.search).get('review')==='layout'){
    layoutCheck=document.createElement('output');layoutCheck.id='layout-check';
    layoutCheck.style.cssText='position:absolute;left:20px;top:65px;z-index:9;color:#111;background:#fffffff0;padding:8px;font:12px/1.5 monospace;white-space:pre-line';
    document.body.append(layoutCheck);
    travelCheck=document.createElement('output');travelCheck.id='travel-check';
    travelCheck.style.cssText='position:absolute;left:20px;top:270px;z-index:9;background:#fffffff0;color:#111;font:12px monospace';
    document.body.append(travelCheck);
  }
  const mobReview=window.StudioMobReview?.({anchor:mobMount,
    prepare(){clearInput();homing=null;arrival=null;waterExit=null;cliffFade=null;velocity.set(0,0,0);hop=0;},
    manual(){reset();location.set(mobMount.x,0,mobMount.z+10);location.y=groundAt(location.x,location.z,groundNormal);pose();view(0,true);},
    place(p){location.set(p.x,0,p.z);location.y=groundAt(p.x,p.z,groundNormal);if(!Number.isFinite(location.y))location.y=mobMount.y;
      setMode(p.mode);airY=location.y+p.height;heading=.52;roll=p.moving?Math.sin(performance.now()*.004)*.1:0;pose();
      if(p.mode==='flying')eight.position.y=airY;},
    overview(){camera.position.set(mobMount.x+3,mobMount.y+12,mobMount.z+24);camera.lookAt(mobMount.x,mobMount.y+1,mobMount.z);sky.position.copy(camera.position);}
  });
  let last=performance.now(), introArmed=false;
  // Adaptive resolution: once a second look at the median frame time (so a
  // single loading hitch does not count) and step the pixel ratio.
  const frameLog=[];
  let tuneAt=0, settledAt=0, slowRatio=Infinity, slowUntil=0;
  function tunePixels(now, ms){
    if(!sceneReady||document.hidden||paused){frameLog.length=0;return;}
    if(ms>0&&ms<250) frameLog.push(ms);
    if(now<tuneAt||frameLog.length<40) return;
    frameLog.sort((a,b)=>a-b);
    const median=frameLog[frameLog.length>>1];
    frameLog.length=0; tuneAt=now+1000;
    let next=pixelRatio;
    // A steady 30 fps on mobile should leave the screen sharp.
    if(median>(mobileQuality?38:18)){
      next=Math.max(pixelFloor,pixelRatio*(median>(mobileQuality?50:28)?.8:.9));
      slowRatio=pixelRatio; slowUntil=now+30000; settledAt=now;
    }else if(median<(mobileQuality?34.5:17.6)&&now-settledAt>6000&&pixelRatio<pixelCeiling){
      const cap=now<slowUntil?slowRatio-.1:pixelCeiling;
      if(cap>pixelRatio){next=Math.min(pixelRatio+.1,cap); settledAt=now;}
    }
    next=Math.min(pixelCeiling,Math.round(next*20)/20);
    if(next!==pixelRatio){pixelRatio=next; renderer.setPixelRatio(pixelRatio);}
  }
  renderer.setAnimationLoop(now=>{
    tunePixels(now, now-last);
    const elapsed=Math.min(Math.max((now-last)*.001,0),.07);last=now;
    const steps=Math.max(1,Math.ceil(elapsed/(1/90)));
    padInput=readPad(sceneReady&&!padBridge&&!paused&&!document.hidden);
    for(const action of padInput.actions) performPadAction(action);
    if(mode==='falling' && !cliffFade && now-fallStartedAt>=900) beginCliffFade(now);
    if(!paused&&!document.hidden&&!cliffFade&&!homing&&!waterExit&&!mobReview?.active&&mode!=='falling'&&exhibition.beyondBoundary(location.x,location.z,mode==='flying')){
      arrival=null;clearInput();beginCliffFade(now);
    }
    if(!paused&&!document.hidden&&mobReview?.active)mobReview.step(elapsed);
    else if(!paused&&!document.hidden && !cliffFade) for(let i=0;i<steps;i++){
      if(waterExit) stepWaterExit(elapsed/steps); else if(homing) stepHome(elapsed/steps); else move(elapsed/steps);
    }else if(!paused&&!document.hidden && mode==='falling' && cliffFade && !cliffFade.placed && cliffFade.x==null) fall(elapsed);
    syncTravelAudio();
    updateCliffFade(now);
    if(arrival){
      const k=Math.min(1,elapsed*2.2);
      location.x+=(arrival.x-location.x)*k;
      location.z+=(arrival.z-location.z)*k;
      location.y=groundAt(location.x,location.z,groundNormal);
      if(arrival.pose){
        heading+=wrap(arrival.heading-heading)*k;
        roll+=wrap(arrival.roll-roll)*k;
        orbit.yaw+=wrap(arrival.yaw-orbit.yaw)*k;
        orbit.pitch+=(arrival.pitch-orbit.pitch)*k;
      }
      if(Math.hypot(location.x-arrival.x,location.z-arrival.z)<.03&&(!arrival.pose||Math.abs(wrap(arrival.yaw-orbit.yaw))<.02)){
        location.x=arrival.x; location.z=arrival.z;
        if(arrival.pose){heading=arrival.heading;roll=arrival.roll;orbit.yaw=arrival.yaw;orbit.pitch=arrival.pitch;}
        arrival=null;
      }
      pose();
    }
    if(!paused&&!document.hidden) updatePadLook(elapsed);
    updateMouseEdgeLook(elapsed);
    view(elapsed);if(now-lastUI>110){updateHUD();lastUI=now;}
    if(sceneReady && !introArmed){introArmed=true; exhibition.armIntro(now);}
    if(sceneReady&&layoutCheck&&!layoutReported&&exhibition.labels.length===exhibition.mounts.length){
      layoutReported=true;
      layoutCheck.textContent=exhibition.layoutReport().map(r=>{
        const frame=previews.viewFor(r.id,camera.aspect,camera.fov);
        const dry=frame&&exhibition.contains(frame.landing.x,frame.landing.z)&&!exhibition.waterAt(frame.landing.x,frame.landing.z,frame.landing.y);
        return `${r.id}: 글 ${r.inside?'안쪽':'바깥'} · 착지 ${dry?'마른 땅':'오류'} · 구도 ${r.readingClear?'확인':'검토'} · 링크 ${r.link?'등록':'준비 중'}`;
      }).join('\n');
    }
    if(travelCheck)travelCheck.textContent=`${mode} ${homing?homeStage:'도착'}: ${location.x.toFixed(1)}, ${location.z.toFixed(1)} → ${homeTarget.x.toFixed(1)}, ${homeTarget.z.toFixed(1)} / 경유 ${homeTarget.route?.length||0} / 관람 ${inspecting}`;
    exhibition.sync(now, location.x, location.z, eight.position.y, camera, held.size>0 || !!stick || !!drag || padInput.moving, document.hidden);
    previews.update(now, elapsed, location, velocity, camera, document.hidden || paused, {x:location.x,z:location.z,height:Math.max(0,eight.position.y-location.y),mode,present:sceneReady&&!cliffFade,vx:velocity.x,vz:velocity.z}, inspecting);
    updateDusk(elapsed);
    mobReview?.update(now,elapsed);
    if(sceneReady){
      exhibition.updateReadingText(camera,!homing?inspecting:0);
      renderer.render(scene,camera);
      canvas.classList.add('ready');
    }
  });
})();
