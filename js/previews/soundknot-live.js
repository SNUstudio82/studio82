// 박동원 〈소리 매듭〉 drawn live on its plate at exhibition 10.
//
// The artist's preview page (assets/박동원/preview_code/index.html) runs as it
// is, inside a small same-origin frame tucked behind the field's canvas. It
// brings its own three.js (r128, a global THREE that must not meet ours), so it
// gets its own window. A few lines put in ahead of the page only:
//   - keep the picture readable between frames and at one device pixel,
//   - let the field pause and resume its frames (the A → B → C loop waits too),
//   - turn its sound on (CONFIG.sound) and route it through a gain the field
//     sets by distance and by the site's sound button,
//   - run it at 30 frames a second (the plate is copied at 30 anyway; the
//     page moves by elapsed time, so nothing slows down).
// And, in the copy the field loads (the file on disk is untouched), it skips
// work whose result never reaches the screen; see HIDDEN_WORK below.
// Loaded on demand by stage.js (import()), and torn down when you walk away.
const PAGE = new URL('../../assets/박동원/preview_code/index.html', import.meta.url);
// 16:9 like the artist's reference (960 x 540) and the plate; the page fits
// itself to whatever size it is given.
const WIDTH = 768, HEIGHT = 432;
const FPS = 30;
// Main-thread time per page frame (ms) above which it counts as too heavy here, and for how long (ms).
const HEAVY_MS = 16, HEAVY_FOR = 3000;

// Work the artist's page does every frame that never shows. Measured: about 28 ms a
// frame, nearly all of it here. Each entry is [found as written, replaced by]; a group
// is applied only if every piece of it is found, so a changed page simply runs as it is.
const HIDDEN_WORK = [
  // The 43 000-point sphere (meshA/meshB): reshaped, re-lit and repainted every frame,
  // then hidden (update() sets meshA.visible = meshB.visible = false every time).
  [[`  const beat=S.two>0.01?Math.cos(TAU*S.beatHz*t):0,ka=1+0.04*S.two*beat*(1-WW),kb=1-0.04*S.two*beat*(1-WW);`,
    `  if(!window.fieldSkipHidden){const beat=S.two>0.01?Math.cos(TAU*S.beatHz*t):0,ka=1+0.04*S.two*beat*(1-WW),kb=1-0.04*S.two*beat*(1-WW);`],
   [`  if(S.two>0.01){geoB.attributes.position.needsUpdate=true;geoB.computeVertexNormals();}`,
    `  if(S.two>0.01){geoB.attributes.position.needsUpdate=true;geoB.computeVertexNormals();}}`]],
  // 9 000 sand grains placed every frame while every one of them is fully transparent
  // (outside sound C they are all set to alpha 0); placed once, then left.
  [[`  const n=S.noise;for(let i=0,j=0;i<G;i++,j+=3){`,
    `  const n=S.noise;if(!(window.fieldSkipHidden&&WC<=0.5&&window.fieldGrainsZero))for(let i=0,j=0;i<G;i++,j+=3){`],
   [`  gGeo.attributes.position.needsUpdate=true;gGeo.attributes.a.needsUpdate=true;}`,
    `  window.fieldGrainsZero=WC<=0.5;gGeo.attributes.position.needsUpdate=true;gGeo.attributes.a.needsUpdate=true;}`]],
  // The measuring panel (wave, spectrum, readout) the page itself hides with CSS:
  // drawn every frame, with a 4096-point FFT, and never seen.
  [[`R.render(scene,cam);drawScope();drawSpec();drawRead(s);requestAnimationFrame(loop);}`,
    `R.render(scene,cam);if(!window.fieldSkipHidden){drawScope();drawSpec();drawRead(s);}requestAnimationFrame(loop);}`]]
];

function skipHiddenWork(html) {
  let applied = 0;
  for (const group of HIDDEN_WORK) {
    if (!group.every(([find]) => html.split(find).length === 2)) continue;
    for (const [find, replace] of group) html = html.replace(find, () => replace);
    applied++;
  }
  if (applied < HIDDEN_WORK.length) console.info(`soundknot: ${applied}/${HIDDEN_WORK.length} hidden-work skips apply to this page`);
  return html;
}

const PRELUDE = `<script>
(function(){
  // Readable from the field at any time, and never at more than one pixel per pixel.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    if (type === 'webgl' || type === 'webgl2') options = Object.assign({}, options, {preserveDrawingBuffer: true});
    return getContext.call(this, type, options);
  };
  Object.defineProperty(window, 'devicePixelRatio', {get: () => 1});
  window.fieldSkipHidden = true;
  // Catch the page's renderer, scene and camera as three.js (r128) fills window.THREE,
  // so the field can compile every shader the A → B → C loop will need, ahead of time.
  let three;
  Object.defineProperty(window, 'THREE', {configurable: true, get: () => three, set: exports => {
    three = exports;
    let Renderer;
    Object.defineProperty(exports, 'WebGLRenderer', {configurable: true, enumerable: true, get: () => Renderer, set: Original => {
      Renderer = function (...args) {
        const renderer = new Original(...args);
        const render = renderer.render;
        renderer.render = function (scene, camera) { window.fieldScene = scene; window.fieldCamera = camera; return render.call(this, scene, camera); };
        window.fieldRenderer = renderer;
        return renderer;
      };
      Renderer.prototype = Original.prototype;
    }});
  }});
  // Sound on, whatever the page's own setting says; the field decides how loud.
  let config;
  Object.defineProperty(window, 'CONFIG', {configurable: true,
    get: () => config, set: value => { config = Object.assign({}, value, {sound: true, volume: 1}); }});
  const Base = window.AudioContext;
  const destination = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get;
  window.AudioContext = class extends Base {
    constructor(options) {
      super(options);
      this.fieldGain = super.createGain();
      this.fieldGain.gain.value = 0;
      this.fieldGain.connect(destination.call(this));
      window.fieldAudio = this;
    }
    get destination() { return this.fieldGain; }
  };
  // Frames: every animation frame passes through here so the field can hold them.
  const native = window.requestAnimationFrame.bind(window);
  const waiting = [];
  window.fieldFrames = 0;
  window.fieldPaused = false;
  window.fieldResume = () => { window.fieldPaused = false; waiting.splice(0).forEach(f => native(f)); };
  let lastRun = 0;
  window.requestAnimationFrame = f => {
    // fieldCost: how long the page's frame takes on the shared main thread (ms, smoothed).
    const run = now => {
      // 30 frames a second: a display frame that comes too soon is passed over.
      if (now - lastRun < 1000 / 31) { native(run); return; }
      lastRun = now;
      window.fieldFrames++;
      const t = performance.now();
      f(now);
      const cost = performance.now() - t;
      window.fieldCost = (window.fieldCost || 0) * 0.9 + cost * 0.1;
      (window.fieldCosts ||= []).push(cost);
      if (window.fieldCosts.length > 45) window.fieldCosts.shift();
    };
    if (window.fieldPaused) waiting.push(run); else native(run);
    return 1;
  };
})();
</script>`;

export function create() {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = '';
  // Behind the field's canvas, full size and in view, so the browser keeps drawing it,
  // but fully transparent: never seen itself, e.g. through the loading screen before
  // the field has drawn anything. Its picture reaches the plate by copying only.
  Object.assign(frame.style, {
    position: 'fixed', left: '0', top: '0', width: WIDTH + 'px', height: HEIGHT + 'px',
    border: '0', zIndex: '-1', pointerEvents: 'none', opacity: '0'
  });
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const ink = canvas.getContext('2d');
  ink.fillStyle = '#000';
  ink.fillRect(0, 0, WIDTH, HEIGHT);

  let failed = false, playing = false, lastDraw = 0, lastUnlock = 0, disposed = false, heavySince = 0, playingSince = 0;
  // The page's typical frame cost: the middle of its last frames, so a one-off spike
  // (a shader the first time a sound appears, a hiccup) never counts as "heavy".
  const typicalCost = w => {
    const costs = (w.fieldCosts || []).slice().sort((a, b) => a - b);
    return costs.length < 15 ? 0 : costs[costs.length >> 1];
  };
  const win = () => frame.contentWindow;

  const whenReady = fetch(PAGE).then(response => {
    if (!response.ok) throw Error('soundknot ' + response.status);
    return response.text();
  }).then(html => new Promise((resolve, reject) => {
    if (disposed) return resolve();
    const base = `<base href="${PAGE.href.replace(/[^/]*$/, '')}">`;
    frame.srcdoc = skipHiddenWork(html).replace(/<head>/i, '<head>' + base + PRELUDE);
    frame.addEventListener('load', () => {
      const w = win();
      if (!w || !w.THREE) return reject(Error('soundknot: page did not start'));
      w.fieldPaused = true;
      resolve();
    }, {once: true});
    document.body.appendChild(frame);
  })).catch(error => { failed = true; console.warn('soundknot', error); });

  function sourceCanvas() {
    try { return win()?.document.getElementById('gl') || null; } catch { return null; }
  }

  return {
    canvas,
    whenReady,
    get failed() { return failed; },
    get ready() { const w = win(); return !failed && !!w && w.fieldFrames > 2 && !!sourceCanvas(); },
    // Before anyone sees it: let the page draw once, then compile every shader that can
    // appear, hidden parts included (C's frosted tube), so no sound change ever stalls.
    async warm() {
      const w = win();
      if (!w || failed || !w.fieldResume) return;
      w.fieldResume();
      for (let i = 0; i < 80 && !(w.fieldFrames > 2 && w.fieldScene); i++) await new Promise(r => setTimeout(r, 50));
      w.fieldPaused = true;
      const renderer = w.fieldRenderer, scene = w.fieldScene, camera = w.fieldCamera;
      if (!renderer || !scene || !camera) return;
      const shown = [];
      // Only what can ever appear: the glass tubes (A, B, C), the grains, the filter plate.
      // The page's solid physical bodies (the sphere, the prism) are always hidden by its
      // update(); compiling them would only lengthen the loading note (about 3 s).
      const canShow = object => {
        const m = object.material;
        if (!m || m.type !== 'MeshPhysicalMaterial') return true;
        return m.transparent && !m.depthWrite;
      };
      scene.traverse(object => { if (!object.visible && canShow(object)) { shown.push(object); object.visible = true; } });
      try { renderer.compile(scene, camera); }
      catch (error) { console.warn('soundknot: compile ahead', error); }
      finally { for (const object of shown) object.visible = false; }
    },
    prepare() {
      // Let it draw a few frames while you walk up, so the plate never shows an empty frame.
      const w = win();
      if (!w || playing || failed || !w.fieldResume) return;
      if (w.fieldFrames <= 2) w.fieldResume();
      else w.fieldPaused = true;
    },
    play() {
      if (playing || failed) return;
      playing = true;
      playingSince = performance.now();
      heavySince = 0;
      win()?.fieldResume?.();
      win()?.fieldAudio?.resume().catch(() => {});
    },
    pause() {
      const w = win();
      if (!w || !playing) return;
      playing = false;
      w.fieldPaused = true;
      // Holding the sound in place with the picture keeps the two together on return.
      w.fieldAudio?.suspend().catch(() => {});
    },
    frame(ms, gain) {
      if (!playing || failed) return false;
      const w = win();
      const audible = window.STUDIO_AUDIBLE !== false;
      const audio = w?.fieldAudio;
      // The page starts its sound on a touch or key press inside it; ours count once the visitor has touched the page.
      if (audible && (!audio || audio.state !== 'running') && ms - lastUnlock > 1000) {
        lastUnlock = ms;
        if (navigator.userActivation?.hasBeenActive !== false) w?.dispatchEvent(new w.Event('pointerdown'));
        audio?.resume().catch(() => {});
      }
      if (audio) audio.fieldGain.gain.setTargetAtTime(audible ? gain : 0, audio.currentTime, 0.08);
      // The artist's second choice: if the code is too heavy on this machine, the video stands in.
      if (w && ms - playingSince > 2000) {
        if (!(typicalCost(w) > HEAVY_MS)) heavySince = 0;
        else if (!heavySince) heavySince = ms;
        else if (ms - heavySince > HEAVY_FOR) { failed = true; console.info('soundknot: heavy here, playing the video instead'); return false; }
      }
      if (ms - lastDraw < 1000 / FPS - 2) return false;
      const source = sourceCanvas();
      if (!source || !source.width) return false;
      lastDraw = ms;
      ink.drawImage(source, 0, 0, WIDTH, HEIGHT);
      return true;
    },
    dispose() {
      disposed = true;
      playing = false;
      try { win()?.fieldAudio?.close(); } catch { /* already closed */ }
      frame.remove();
    }
  };
}
