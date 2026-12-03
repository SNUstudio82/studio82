// 조한진 〈RhythmicVisual v12-lite〉 drawn live on its plate at exhibition 12.
//
// The artist's own code runs unchanged from assets/조한진/rhythm_visualiser_lite
// (model, renderer, shaders, jing, settings). This file only does what its
// main.js did for a browser window, for a fixed offscreen canvas instead:
// the canvas the field shows as the plate's picture.
// Loaded on demand by stage.js (import()), so its own three.js (r187, mapped as
// "three" in index.html) is fetched only when someone walks up to the work.
import {generate, meters, clamp, curveColor} from '../../assets/조한진/rhythm_visualiser_lite/js/model.js';
import {View} from '../../assets/조한진/rhythm_visualiser_lite/js/renderer.js';
import {AudioEngine} from '../../assets/조한진/rhythm_visualiser_lite/js/audio.js';
import {meter, rhythms, state, spacing, maxPoints, colorHold, colorGlide} from '../../assets/조한진/rhythm_visualiser_lite/js/config.js';
import {Occlusion} from '../../assets/조한진/rhythm_visualiser_lite/js/occlusion.js';

// The collision answers come precomputed from rhythm-occlusion-worker.js (1.7 s of
// arithmetic that would otherwise stall the field). Each answer is used only when
// the question matches exactly, in order; anything else is computed as before.
let tables = null;
const tableFor = new Map(); // each curve of a piece's geometry -> that piece's table
const originalHits = Occlusion.prototype.hits;
Occlusion.prototype.hits = function (start, end, id, sourceArc, launchArc) {
  if (this.fieldTable === undefined && tables) this.fieldTable = tableFor.get(this.segments[0]?.c) || null;
  const t = this.fieldTable;
  if (t) {
    const k = this.fieldCursor || 0, a = k * 5;
    if (k < t.ids.length && t.ids[k] === id && t.arcs[a] === sourceArc &&
        t.arcs[a + 1] === start[0] && t.arcs[a + 2] === start[1] && t.arcs[a + 3] === end[0] && t.arcs[a + 4] === end[1]) {
      this.fieldCursor = k + 1;
      const out = [];
      for (let j = t.starts[k]; j < t.starts[k + 1]; j += 2) out.push([t.hits[j], t.hits[j + 1]]);
      return out;
    }
    this.fieldTable = null; // out of step: from here on, the original way
  }
  return originalHits.call(this, start, end, id, sourceArc, launchArc);
};

function precompute(views) {
  return new Promise(resolve => {
    let worker;
    try { worker = new Worker(new URL('./rhythm-occlusion-worker.js', import.meta.url), {type: 'module'}); }
    catch (error) { console.warn('rhythm visualiser: no worker', error); return resolve(); }
    const done = () => { worker.terminate(); resolve(); };
    worker.onmessage = event => {
      tables = event.data;
      // Any of a piece's curves finds its table (Occlusion sorts its segment list in place).
      views.forEach((v, i) => { if (tables[i]) for (const c of v.g.curves) tableFor.set(c, tables[i]); });
      done();
    };
    worker.onerror = event => { console.warn('rhythm visualiser: worker', event.message); done(); };
    worker.postMessage(null);
  });
}

const BASE = new URL('../../assets/조한진/rhythm_visualiser_lite/', import.meta.url);
// The view the piece is framed in: the original's front view at this window shape.
const FRAME_W = 540, FRAME_H = 656;
// On a transparent plate the edge of the picture shows, so the plate is a square
// window (same pixels per unit as the frame above) round the jing's big circle at
// its widest (1.3 × the front curve's radius, renderer.js), plus this margin in px.
// The frame alone cut that circle off at the top and sides.
const RING_MARGIN = 18;
let WIDTH = FRAME_W, HEIGHT = FRAME_H;
const FPS = 30;
// renderer.js render() builds every curve with this budget; building ahead must match it.
const BUDGET = 1200;

// The window-sized resize of the original, held at the plate's fixed size.
class FieldView extends View {
  frame(views) {
    // Frame exactly as the original does in a FRAME_W × FRAME_H window…
    this.width = FRAME_W; this.height = FRAME_H;
    this.perspective.aspect = FRAME_W / FRAME_H;
    this.perspective.clearViewOffset();
    super.frame(views);
    // …then widen the window (not the camera) to hold the whole ring.
    const front = views.at(-1), r = 1.3 * front.g.radius;
    const px = p => { const c = this.world(p, front).project(this.camera); return [(c.x + 1) * FRAME_W / 2, (1 - c.y) * FRAME_H / 2]; };
    const [cx, cy] = px([0, 0, 0]);
    const reach = Math.max(...[[r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0]].map(p => { const [x, y] = px(p); return Math.hypot(x - cx, y - cy); }));
    const half = Math.ceil(reach + RING_MARGIN);
    WIDTH = HEIGHT = half * 2;
    this.perspective.setViewOffset(FRAME_W, FRAME_H, cx - half, cy - half, WIDTH, HEIGHT);
    this.camera.updateMatrixWorld();
    this.width = this.height = 0; // resize() sets the real plate size
  }
  resize() {
    if (this.width === WIDTH && this.height === HEIGHT) return false;
    this.width = WIDTH; this.height = HEIGHT;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(WIDTH, HEIGHT, false);
    for (const t of [this.sceneTarget, this.specTarget]) t?.dispose();
    this.sceneTarget = this.target(WIDTH, HEIGHT, this.samples);
    this.specTarget = null;
    // The frame's aspect: the view offset above cuts the plate's window out of it.
    this.perspective.aspect = FRAME_W / FRAME_H;
    this.perspective.updateProjectionMatrix();
    this.updateOrtho();
    this.historyKey = '';
    return true;
  }
  // Stroke widths follow the frame's scale, as in the original.
  project(p) {
    const out = super.project(p);
    if (out && this.camera.view?.enabled) out.scale *= FRAME_H / this.height;
    return out;
  }
}

// The original reads its jing relative to its own page; here it lives in the artist folder.
// Opened only once the jing may actually sound (site sound on, page touched):
// starting an audio device is not free, and a silent visit never needs one.
class FieldAudio extends AudioEngine {
  async init() {
    if (this.ctx) return;
    this.ctx = new AudioContext({latencyHint: 'interactive'});
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(this.ctx.destination);
    this.ctx.onstatechange = () => this.sync(true);
    this.timer = setInterval(() => this.tick(), 25);
    try {
      const r = await fetch(new URL('sounds/jing.wav', BASE));
      if (!r.ok) throw Error('Missing sound: jing');
      this.buffer = await this.ctx.decodeAudioData(await r.arrayBuffer());
    } catch (e) { this.onError(e.message); }
  }
}

async function loadShaders() {
  const names = ['source.vert', 'source.frag', 'beam.vert', 'beam.frag', 'composite.vert', 'composite.frag'];
  const shader = {};
  await Promise.all(names.map(async name => {
    const r = await fetch(new URL('shaders/' + name, BASE));
    if (!r.ok) throw Error('Cannot load ' + name);
    shader[name] = await r.text();
  }));
  return shader;
}

export function create() {
  const now = () => performance.now() / 1000;
  // Same seven curves as the original main.js: front to back, alternating sides, P.z = 0.8 apart.
  const views = rhythms.map((rhythm, i) => {
    const g = generate({meter, rhythm, startRight: i % 2 === 1, spacing});
    if (g.path.length > maxPoints) throw Error(`${rhythm}: ${g.path.length} points`);
    return {g, offset: [0, 0, -i * state.pz], figure: 1, id: i + 1, live: true, key: `curve:${i}`};
  });
  const clock = {
    duration: meters[meter].duration, epoch: Infinity, revealEpoch: Infinity,
    start(t) { this.epoch = this.revealEpoch = t; },
    cycle(t) { return Math.floor(Math.max(0, t - this.epoch) / this.duration); },
    cyclePhase(t) { return Math.max(0, t - this.epoch) % this.duration; },
    repeating(t) { return t - this.revealEpoch >= this.duration; },
    phase(t) { return this.repeating(t) ? this.cyclePhase(t) : clamp(t - this.revealEpoch, 0, this.duration); }
  };
  let colorBase = (Math.random() * 2 ** 32) >>> 0;
  const colorSeed = k => (colorBase + k * 0x9e3779b9) >>> 0;
  function curveColors(t) {
    const cycles = Math.max(0, t - clock.epoch) / clock.duration, period = colorHold + colorGlide;
    const k = Math.floor(cycles / period), f = clamp((cycles - k * period - colorHold) / colorGlide);
    state.colorSeed = colorSeed(k);
    return views.map(v => {
      const a = curveColor(v.figure, v.id, colorSeed(k)), b = curveColor(v.figure, v.id, colorSeed(k + 1));
      return a.map((x, i) => (x + (b[i] - x) * f) * state.colorScale);
    });
  }

  const glCanvas = document.createElement('canvas');
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const ink = canvas.getContext('2d');
  const audio = new FieldAudio(clock, message => console.warn(message));
  let view = null, built = 0, playing = false, lastDraw = 0, lastResume = 0, failed = false, preparing = false;

  // Building ahead, one curve at a time, in the browser's idle moments: the same
  // record render() would build on the spot, put where render() looks for it.
  const idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, {timeout: 700}) : setTimeout(fn, 60));
  const beamKey = () => JSON.stringify([state.spread, state.softness]);
  const strokeKey = () => JSON.stringify([view.width, view.height, view.camera.projectionMatrix.elements, view.camera.matrixWorld.elements]);
  // Shaders compile in the background (KHR_parallel_shader_compile) instead of
  // stopping the page at the first draw. Every curve shares these programs.
  async function compile(record) {
    const r = view.renderer;
    for (const scene of [record.scene, record.beamScene, record.dynamicScene, record.rippleScene]) await r.compileAsync(scene, view.camera);
    await r.compileAsync(view.fullScene, view.fullCamera);
  }
  async function buildNext() {
    const v = views[built];
    if (!view.cache.has(v.key)) {
      view.camera.updateMatrixWorld();
      const record = view.build(v, state, BUDGET);
      view.cache.set(v.key, {beamKey: beamKey(), strokeKey: strokeKey(), record});
      if (built === 0) await compile(record);
    }
    built++;
    if (built === views.length) { view.render(views, clock, state, now()); copy(); }
  }

  // The meter, 12 over 3, above the start of the curves, as the original's HTML label.
  function drawMeter() {
    const p = view.project(view.world([0, 0, 0], views[0]));
    if (!p) return;
    const x = Math.round(p.p[0]), top = Math.round(p.p[1]) - 76;
    ink.fillStyle = '#17191d';
    ink.font = '400 25px Pretendard, sans-serif';
    ink.textAlign = 'center';
    ink.textBaseline = 'middle';
    const n = String(meters[meter].total), d = String(meters[meter].division);
    const width = Math.max(ink.measureText(n).width, ink.measureText(d).width) + 10;
    ink.fillText(n, x, top + 12.5);
    ink.fillRect(x - width / 2, top + 27, width, 1.3);
    ink.fillText(d, x, top + 27 + 1.3 + 6.7 + 12.5);
  }

  function copy() {
    ink.clearRect(0, 0, WIDTH, HEIGHT);
    ink.drawImage(glCanvas, 0, 0);
    drawMeter();
  }

  const ready = (async () => {
    const [shader] = await Promise.all([loadShaders(), precompute(views)]);
    view = new FieldView(glCanvas, shader);
    view.controls.enabled = false;
    view.frame(views);
    // Size everything to the plate now, so the curves built ahead match the first render.
    view.resize();
    canvas.width = WIDTH; canvas.height = HEIGHT;
  })().catch(error => { failed = true; console.warn('rhythm visualiser', error); });

  return {
    canvas,
    get ready() { return !!view && built >= views.length; },
    get failed() { return failed; },
    // Build the seven spectra one at a time while you walk up, never two in a row.
    prepare() {
      if (!view || failed || preparing || built >= views.length) return;
      preparing = true;
      idle(() => buildNext()
        .catch(error => { failed = true; console.warn('rhythm visualiser', error); })
        .finally(() => { preparing = false; }));
    },
    // Starts a fresh drawing from the top each time someone arrives, jing with it.
    play() {
      if (playing || !this.ready) return;
      playing = true;
      colorBase = (Math.random() * 2 ** 32) >>> 0;
      const t = now();
      clock.start(t + 0.12);
      audio.arm(t);
    },
    pause() {
      if (!playing) return;
      playing = false;
      clock.epoch = clock.revealEpoch = Infinity;
      audio.tick();
      if (audio.gain) audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.05);
    },
    // Draws a frame (at most FPS a second). Returns true when the canvas changed.
    // gain: how loud the jing is where the visitor stands (0..1).
    frame(ms, gain) {
      if (!playing || failed) return false;
      const audible = window.STUDIO_AUDIBLE !== false;
      if (!audio.ctx && audible && navigator.userActivation?.hasBeenActive !== false) audio.init();
      if (audio.ctx && audible && !audio.running && ms - lastResume > 1000) { lastResume = ms; audio.resume(0.05); }
      if (audio.gain) audio.gain.gain.setTargetAtTime(audible ? gain : 0, audio.ctx.currentTime, 0.08);
      if (ms - lastDraw < 1000 / FPS - 2) return false;
      lastDraw = ms;
      try {
        const t = now();
        state.curveColors = curveColors(t);
        view.render(views, clock, state, t);
        audio.tick();
        copy();
        return true;
      } catch (error) {
        failed = true;
        console.warn('rhythm visualiser', error);
        return false;
      }
    },
    whenReady: ready
  };
}
