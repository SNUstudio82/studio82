// v12-v12-lite 2.0: the jing strikes when the drawing starts, i.e. each time the ripple is born
// (clock.epoch + k * duration), as in v12-lite. No controls: volume 1, jing always on.
// A long frame can delay the scheduling timer, so look further ahead and still play a
// strike found a little late — from its beginning.
const lookahead = .35, late = .15, tolerance = .03;

export class AudioEngine {
  constructor(clock, onError = () => {}) {
    this.clock = clock;
    this.onError = onError;
    this.buffer = null;
    this.ctx = null;
    this.scheduled = [];
    this.strikes = []; // times of the strikes played (performance clock, seconds)
    this.armTime = Infinity;
  }
  // Creates the context and decodes the sound. The context may stay suspended until the
  // browser allows audio (autoplay policy); resume() is then called from a user gesture.
  async init() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
    this.ctx.onstatechange = () => this.sync(true);
    this.wake = () => { if (!document.hidden && this.ctx.state === 'suspended' && this.allowed) this.ctx.resume().catch(() => {}); };
    document.addEventListener('visibilitychange', this.wake);
    this.timer = setInterval(() => this.tick(), 25);
    try {
      const r = await fetch('./sounds/jing.wav');
      if (!r.ok) throw Error('Missing sound: jing');
      this.buffer = await this.ctx.decodeAudioData(await r.arrayBuffer());
    } catch (e) { this.onError(e.message); }
  }
  get running() { return this.ctx?.state === 'running'; }
  // Resolves true once audio runs; false if the browser still blocks it after `wait` seconds.
  async resume(wait = .3) {
    if (!this.ctx) return false;
    if (!this.running) await Promise.race([this.ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, wait * 1000))]);
    if (this.running) { this.allowed = true; this.sync(true); }
    return this.running;
  }
  // Only strikes after this moment are played (never one whose ripple is already growing).
  arm(time) { this.armTime = time; this.tick(); }
  sync(force = false) {
    if (!this.running) return;
    let offset;
    const stamp = this.ctx.getOutputTimestamp?.();
    if (stamp && stamp.performanceTime > 0 && stamp.contextTime > 0) offset = stamp.performanceTime / 1000 - stamp.contextTime;
    else offset = performance.now() / 1000 - this.ctx.currentTime + (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    if (force || this.offset === undefined || Math.abs(offset - this.offset) > .02) this.offset = offset;
    else this.offset += (offset - this.offset) * .05;
  }
  plan(now, horizon) {
    const { epoch, duration } = this.clock;
    if (!(duration > 0) || !Number.isFinite(epoch)) return [];
    const events = [];
    for (let k = Math.max(0, Math.ceil((now - late - epoch) / duration)); ; k++) {
      const at = epoch + k * duration;
      if (at > horizon) break;
      if (at >= now - late && at >= this.armTime) events.push({ at, length: duration });
    }
    return events;
  }
  tick() {
    if (!this.running || !this.buffer) return;
    this.sync();
    const now = performance.now() / 1000, events = this.plan(now, now + lookahead);
    const near = (a, b) => Math.abs(a - b) < tolerance;
    // Cancel strikes the picture no longer calls for (the drawing restarted).
    this.scheduled = this.scheduled.filter(s => {
      if (s.at < now - .5) return false;
      if (s.at > now + .005 && !events.some(e => near(e.at, s.at))) { try { s.source.stop(); } catch { /* already stopped */ } return false; }
      return true;
    });
    for (const e of events) {
      if (this.scheduled.some(s => near(s.at, e.at))) continue;
      const source = this.ctx.createBufferSource(), gain = this.ctx.createGain();
      source.buffer = this.buffer;
      source.connect(gain);
      gain.connect(this.gain);
      // Always play the jing from its very beginning, never from the middle: a strike found late
      // (a slow frame) starts at once, whole, rather than skipping its attack.
      const target = e.at - this.offset, when = Math.max(this.ctx.currentTime, target);
      const duration = Math.min(this.buffer.duration, e.length);
      gain.gain.setValueAtTime(1, when);
      // A long jing fades over the last 5 ms so it never overlaps the next strike.
      if (this.buffer.duration > e.length) {
        gain.gain.setValueAtTime(1, when + Math.max(0, duration - .005));
        gain.gain.linearRampToValueAtTime(0, when + duration);
      }
      source.start(when, 0);
      source.stop(when + duration);
      this.scheduled.push({ at: e.at, source });
      this.strikes.push(e.at); if (this.strikes.length > 32) this.strikes.shift();
    }
  }
  dispose() {
    clearInterval(this.timer);
    if (this.wake) document.removeEventListener('visibilitychange', this.wake);
    this.ctx?.close();
  }
}
