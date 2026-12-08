// Adapt the artist's seven rhythm curves to the exhibition's world coordinates.
import {generate, meters, clamp, curveColor, curveAt, gapPhase, progress, rippleOpacity, timeAt} from '../../assets/조한진/rhythm_visualiser_lite/js/model.js';
import {AudioEngine} from '../../assets/조한진/rhythm_visualiser_lite/js/audio.js';
import {meter, rhythms, state, spacing, colorHold, colorGlide} from '../../assets/조한진/rhythm_visualiser_lite/js/config.js';

const JING = new URL('../../assets/조한진/rhythm_visualiser_lite/sounds/jing.wav', import.meta.url);
const UNIT = 0.46;
const STROKE_RADIUS = 0.027;
const TUBE_SIDES = 8;

const vertexShader = `
  attribute float birth;
  attribute float spread;
  varying float vBirth;
  varying float vSpread;
  #include <fog_pars_vertex>
  void main() {
    vBirth = birth;
    vSpread = spread;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const revealShader = `
  uniform float phase;
  uniform float period;
  uniform bool repeating;
  varying float vBirth;
  #include <fog_pars_fragment>
  float revealed(float time) {
    float edge = min(fwidth(time), 0.022) + 0.0001;
    if (!repeating) return 1.0 - smoothstep(-edge, edge, time - phase);
    float d = abs(time - phase);
    d = min(d, period - d);
    return smoothstep(0.05 - edge, 0.05 + edge, d);
  }
`;

const strokeShader = revealShader + `
  uniform vec3 ink;
  void main() {
    float alpha = revealed(vBirth);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(ink, alpha);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const spectrumShader = revealShader + `
  varying float vSpread;
  void main() {
    float d = vSpread;
    vec3 band = (d - vec3(0.57, 0.34, 0.16)) / vec3(0.22, 0.18, 0.13);
    vec3 spectrum = exp(-0.5 * band * band);
    vec3 ink = vec3(0.94) - spectrum * 0.75;
    float alpha = revealed(vBirth) * 0.22 * exp(-2.4 * d);
    alpha *= smoothstep(0.0, 0.025, d) * (1.0 - smoothstep(0.63, 1.0, d));
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(ink, alpha);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function makeStroke(T, path) {
  const positions = [], births = [], indices = [];
  for (const [i, sample] of path.entries()) {
    const [x, y] = sample.p;
    const [tx, ty] = sample.tangent;
    for (let side = 0; side < TUBE_SIDES; side++) {
      const angle = 2 * Math.PI * side / TUBE_SIDES;
      const radius = STROKE_RADIUS * Math.cos(angle);
      positions.push(x * UNIT - ty * radius, y * UNIT + tx * radius, STROKE_RADIUS * Math.sin(angle));
      births.push(sample.birth);
      if (i === 0) continue;
      const previous = (i - 1) * TUBE_SIDES;
      const a = previous + side;
      const b = previous + (side + 1) % TUBE_SIDES;
      indices.push(a, b, a + TUBE_SIDES, b, b + TUBE_SIDES, a + TUBE_SIDES);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('birth', new T.Float32BufferAttribute(births, 1));
  geometry.setIndex(indices);
  return geometry;
}

function makeSpectrum(T, curves) {
  const positions = [], births = [], spreads = [], indices = [];
  const reach = state.spread / 40 * UNIT;
  for (const [index, curve] of curves.entries()) {
    const sign = index % 2 ? -1 : 1;
    const start = positions.length / 3;
    for (const [i, sample] of curve.samples.entries()) {
      const [x, y] = sample.p.map(value => value * UNIT);
      const [nx, ny] = sample.n;
      positions.push(x, y, 0, x + nx * reach * sign, y + ny * reach * sign, 0);
      const birth = timeAt(curve, curve.arc[i] / curve.length);
      births.push(birth, birth);
      spreads.push(0, 1);
      if (i === 0) continue;
      const a = start + (i - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('birth', new T.Float32BufferAttribute(births, 1));
  geometry.setAttribute('spread', new T.Float32BufferAttribute(spreads, 1));
  geometry.setIndex(indices);
  return geometry;
}

function makeMeter(T, beats, division) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  const font = '500 40px "Noto Serif KR Meter"';
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const label = new T.Sprite(new T.SpriteMaterial({map, transparent: true, depthWrite: false, toneMapped: false}));
  label.scale.set(0.42, 0.56, 1);
  label.position.y = 0.42;
  label.raycast = () => {};
  label.visible = false;
  function drawMeter() {
    context.fillStyle = '#17191d';
    context.font = font + ', serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(beats), 48, 34);
    context.fillRect(20, 61, 56, 2);
    context.fillText(String(division), 48, 91);
    map.needsUpdate = true;
    label.visible = true;
  }
  document.fonts.load(font, String(beats) + String(division)).then(drawMeter, error => {
    console.warn('rhythm visualiser meter font', error);
    drawMeter();
  });
  return label;
}

class FieldAudio extends AudioEngine {
  async init() {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    this.ctx = new Context({latencyHint: 'interactive'});
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(this.ctx.destination);
    this.ctx.onstatechange = () => this.sync(true);
    this.timer = setInterval(() => this.tick(), 25);
    const response = await fetch(JING);
    if (!response.ok) throw new Error('Cannot load jing.wav');
    this.buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
  }
}

export function create(T) {
  const {duration, total, division} = meters[meter];
  const clock = {duration, epoch: Infinity};
  const audio = new FieldAudio(clock);
  const object = new T.Group();
  object.name = 'rhythm-installation';
  // The artist's front faces the inland approach, with room to circle the work.
  object.rotation.y = Math.PI;
  const headGeometry = new T.SphereGeometry(STROKE_RADIUS * 1.6, 8, 6);
  const fogUniforms = T.UniformsUtils.clone(T.UniformsLib.fog);

  const layers = rhythms.map((rhythm, index) => {
    const geometry = generate({meter, rhythm, startRight: index % 2 === 1, spacing});
    const layer = new T.Group();
    layer.name = 'rhythm-curve-' + (index + 1);
    layer.position.set(0, total * UNIT + 0.65, ((rhythms.length - 1) / 2 - index) * state.pz * UNIT);
    const phase = {value: duration + 0.1};
    const period = {value: duration};
    const repeating = {value: false};
    const ink = new T.Color();
    const stroke = new T.Mesh(makeStroke(T, geometry.path), new T.ShaderMaterial({
      uniforms: {...fogUniforms, phase, period, repeating, ink: {value: ink}},
      vertexShader, fragmentShader: strokeShader, transparent: true, extensions: {derivatives: true},
      toneMapped: false, fog: true
    }));
    const spectrum = new T.Mesh(makeSpectrum(T, geometry.curves), new T.ShaderMaterial({
      uniforms: {...fogUniforms, phase, period, repeating}, vertexShader, fragmentShader: spectrumShader,
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
      toneMapped: false, fog: true, extensions: {derivatives: true}
    }));
    spectrum.raycast = () => {};
    const head = new T.Mesh(headGeometry, new T.MeshBasicMaterial({toneMapped: false}));
    head.visible = false;
    head.raycast = () => {};
    layer.add(stroke, spectrum, head);
    object.add(layer);
    return {layer, geometry, phase, repeating, ink, head};
  });
  layers[0].layer.add(makeMeter(T, total, division));
  const lastLayer = layers.at(-1);
  const ring = new T.Mesh(new T.TorusGeometry(1, 0.004, 6, 128), new T.MeshBasicMaterial({
    color: 0x17191d, transparent: true, depthWrite: false, toneMapped: false
  }));
  ring.visible = false;
  ring.raycast = () => {};
  lastLayer.layer.add(ring);

  let colorBase = (Math.random() * 2 ** 32) >>> 0;
  let audioStarted = false;
  let lastResume = 0;
  const seed = k => (colorBase + k * 0x9e3779b9) >>> 0;

  function setColors(cycles) {
    const period = colorHold + colorGlide;
    const cycle = Math.floor(cycles / period);
    const t = clamp((cycles - cycle * period - colorHold) / colorGlide);
    for (const [i, layer] of layers.entries()) {
      const a = curveColor(1, i + 1, seed(cycle));
      const b = curveColor(1, i + 1, seed(cycle + 1));
      layer.ink.setRGB(...a.map((value, channel) => (value + (b[channel] - value) * t) * state.colorScale), T.SRGBColorSpace);
      layer.head.material.color.copy(layer.ink);
    }
  }

  function renderPhase(elapsed) {
    const cyclePhase = elapsed % duration;
    const looping = elapsed >= duration;
    for (const {geometry, phase, repeating, head} of layers) {
      phase.value = looping ? gapPhase(geometry, cyclePhase) : cyclePhase;
      repeating.value = looping;
      const headTime = looping ? (phase.value - 0.05 + duration) % duration : cyclePhase;
      const curve = geometry.curves.find(c => headTime < c.start + c.duration) || geometry.curves.at(-1);
      const {p} = curveAt(curve, progress(curve, headTime));
      head.position.set(p[0] * UNIT, p[1] * UNIT, 0);
      head.visible = true;
    }
    const ringAlpha = rippleOpacity(cyclePhase, duration);
    ring.visible = cyclePhase > 0 && ringAlpha > 0;
    ring.scale.setScalar(1.3 * lastLayer.geometry.radius * UNIT * cyclePhase / duration);
    ring.material.opacity = ringAlpha * 0.75;
    setColors(elapsed / duration);
  }

  setColors(0);
  return {
    object,
    ready: true,
    play() {
      if (Number.isFinite(clock.epoch)) return;
      colorBase = (Math.random() * 2 ** 32) >>> 0;
      const now = performance.now() / 1000;
      clock.epoch = now + 0.12;
      audio.arm(now);
    },
    pause() {
      if (!Number.isFinite(clock.epoch)) return;
      clock.epoch = Infinity;
      audio.tick();
      if (audio.gain) audio.gain.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.05);
    },
    frame(ms, gain) {
      if (!Number.isFinite(clock.epoch)) return;
      const audible = gain > 0.001 && window.STUDIO_AUDIBLE !== false;
      if (!audioStarted && audible && navigator.userActivation?.hasBeenActive !== false) {
        audioStarted = true;
        audio.init().catch(error => console.warn('rhythm visualiser audio', error));
      }
      if (audio.ctx && audible && !audio.running && ms - lastResume > 1000) {
        lastResume = ms;
        audio.resume(0.05);
      }
      if (audio.gain) audio.gain.gain.setTargetAtTime(audible ? gain : 0, audio.ctx.currentTime, 0.08);
      renderPhase(Math.max(0, performance.now() / 1000 - clock.epoch));
    }
  };
}
