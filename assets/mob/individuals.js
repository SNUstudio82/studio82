/* Stable bodies, changing relationships. No elastic reaction clips. */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, DT = 1 / 60;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const mix = (a, b, t) => a + (b - a) * t;
  // Multiplicative interpolation stays positive even above 100% difference.
  const factor = (value, variation) => Math.pow(value, variation);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function random(seed) {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function identity(id, seed) {
    const r = random((Math.imul(id + 17, 2246822519) ^ Math.imul(seed, 3266489917)) >>> 0);
    return Object.freeze({
      scale: mix(.48, 1.85, r()), width: mix(.22, 2.05, r()),
      torso: mix(.40, 1.90, r()), legs: mix(.38, 2.25, r()),
      arms: mix(.45, 2.10, r()), head: mix(.40, 1.85, r()),
      pace: mix(.25, 3.50, r()), stride: mix(.72, 1.30, r()),
      direction: r() * TAU, space: mix(25, 52, r()),
      patience: mix(1, 5, r()), attention: mix(3.5, 9, r()),
      response: mix(.35, 1.25, r()), phase: r(), bias: r() < .5 ? -1 : 1
    });
  }
  function create(n = 60, seed = 73) {
    const engine = root.createIndividualRelationEngine();
    let layout = 0, related = true, figures = [], variation = 1;
    function reset(count = figures.length || n, newSeed = seed, newLayout = layout) {
      seed = newSeed; layout = newLayout;
      engine.reset(count, (seed + Math.imul(layout, 1013)) >>> 0);
      // The original departures, three-neighbour influence and open-space rules remain.
      // Pair bonding is replaced by directed attention; body proportions stay fixed.
      for (const key of ['size', 'bond', 'doubt', 'remote']) engine.setFlag(key, false);
      const rng = random(seed + layout * 1013);
      const spread = Math.max(.60, Math.sqrt(count / 90));
      figures = engine.agents.map(a => {
        const traits = identity(a.id, seed);
        a.x = 500 + (rng() - .5) * 650 * spread;
        a.y = 310 + (rng() - .5) * 345 * spread;
        a.angle = traits.direction + layout * .73;
        a.pace = traits.pace; a.patience = traits.patience;
        a.baseRadius = 7 * factor(traits.scale, variation) * Math.sqrt(factor(traits.width, variation));
        a.r = a.baseRadius;
        return { id: a.id, traits, target: -1, reconsiderAt: .2 + rng() * 2.5,
          phase: traits.phase, angle: a.angle, speed: 0, run: 0, moving: 0,
          incoming: [], role: '걷기', force: { x: 0, y: 0 }, rng: random(seed * 127 + a.id * 811 + layout * 31) };
      });
    }
    function step() {
      const agents = engine.agents, t = engine.t;
      const snapshot = agents.map(a => ({ x: a.x, y: a.y, vx: a.vx, vy: a.vy }));
      for (const f of figures) {
        const a = agents[f.id]; f.incoming = [];
        if (!related || a.mode !== 'social' || a.signalReady) { f.target = -1; continue; }
        const old = agents[f.target];
        if (t >= f.reconsiderAt || (old && Math.hypot(old.x - a.x, old.y - a.y) > 170)) {
          f.reconsiderAt = t + f.traits.attention * (.8 + f.rng() * .4);
          f.target = -1;
          if (f.rng() > .18) {
            let best = -Infinity;
            for (const b of agents) {
              if (b.id === a.id || b.mode !== 'social') continue;
              const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
              if (d < 10 || d > 130) continue;
              // Relative motion and heading attract attention, not a fixed rank by size.
              const front = (dx * Math.cos(a.angle) + dy * Math.sin(a.angle)) / d;
              const relativeSpeed = Math.hypot(b.vx - a.vx, b.vy - a.vy);
              const score = 1 - d / 160 + front * .25 + relativeSpeed * .012 + f.rng() * .45;
              if (score > best) { best = score; f.target = b.id; }
            }
          }
        }
      }
      for (const f of figures) if (f.target >= 0) figures[f.target].incoming.push(f.id);
      for (const f of figures) {
        const a = agents[f.id], p = snapshot[f.id]; let fx = 0, fy = 0;
        f.role = a.mode === 'leaving' ? '모임 이탈' : a.mode === 'rest' ? '머무름' : '걷기';
        if (related && a.mode === 'social' && !a.signalReady) {
          if (f.target >= 0) {
            const b = snapshot[f.target], dx = b.x - p.x, dy = b.y - p.y, d = Math.max(1, Math.hypot(dx, dy));
            const drive = clamp((d - f.traits.space) * .8, -9, 31);
            fx += dx / d * drive; fy += dy / d * drive;
            // Match a little of the target's motion; keep the individual's own pace.
            fx += b.vx * .25; fy += b.vy * .25;
            f.role = d > f.traits.space + 9 ? '쫓기' : '나란히';
          }
          let fleeing = false;
          for (const id of f.incoming) {
            const b = snapshot[id], dx = p.x - b.x, dy = p.y - b.y, d = Math.max(1, Math.hypot(dx, dy));
            const gap = f.traits.space * 1.45;
            if (d >= gap) continue;
            const urgency = (1 - d / gap) * 46;
            fx += (dx / d - dy / d * f.traits.bias * .3) * urgency;
            fy += (dy / d + dx / d * f.traits.bias * .3) * urgency;
            fleeing = true;
          }
          if (fleeing) f.role = f.target >= 0 ? '쫓으며 피하기' : '쫓겨 피하기';
        }
        // A soft outer return keeps an extended observation in view, without wrapping.
        const spread = Math.max(.60, Math.sqrt(agents.length / 90));
        const dx = a.x - 500, dy = a.y - 310;
        fx -= Math.sign(dx) * Math.max(0, Math.abs(dx) - 375 * spread) * .22;
        fy -= Math.sign(dy) * Math.max(0, Math.abs(dy) - 220 * spread) * .22;
        const blend = 1 - Math.exp(-DT / f.traits.response);
        f.force.x += (fx - f.force.x) * blend; f.force.y += (fy - f.force.y) * blend;
        a.relativeForce = f.force;
      }
      engine.step();
      for (const f of figures) {
        const a = agents[f.id], speed = Math.hypot(a.vx, a.vy) * .035;
        f.speed += (speed - f.speed) * (1 - Math.exp(-DT * 8));
        const leg = factor(f.traits.legs, variation), scale = factor(f.traits.scale, variation);
        const stepLength = .448 * leg * scale * f.traits.stride;
        const normalized = f.speed / (leg * scale);
        const goal = smooth(.47, .78, normalized);
        f.run += (goal - f.run) * (1 - Math.exp(-DT * 5));
        f.moving += (smooth(.015, .08, f.speed) - f.moving) * (1 - Math.exp(-DT * 6));
        f.phase = (f.phase + Math.min(3, f.speed / (stepLength * mix(1, 1.8, f.run))) * DT) % 1;
        const focus=a.attentions.find(q=>q.source==='visitor'&&q.ready);
        const age=focus?engine.t-focus.reactAt:0;
        const looking=focus&&a.mode!=='leaving'&&(speed<.12||(focus.kind==='A'&&age<focus.gazeDuration)||(focus.kind==='B'&&age>focus.watchAfter&&speed<.22));
        if(focus)f.role=!focus.ready?'주목':focus.kind==='A'?(age<focus.gazeDuration?'응시':'모임'):(age<focus.watchAfter?'회피':'관망');
        if(a.mode==='leaving')f.role='모임 이탈';
        if (speed > .02 || looking) {
          const target = looking?Math.atan2(focus.y-a.y,focus.x-a.x):Math.atan2(a.vy, a.vx), turn = Math.atan2(Math.sin(target - f.angle), Math.cos(target - f.angle));
          f.angle += clamp(turn, -2.7 * DT, 2.7 * DT);
        }
      }
    }
    reset(n, seed);
    return { engine, reset, step, get figures() { return figures; }, get seed() { return seed; },
      get layout() { return layout; }, get variation() { return variation; },
      set variation(v) {
        variation = clamp(v, 0, 1.3);
        for (const f of figures) engine.agents[f.id].baseRadius = 7 * factor(f.traits.scale, variation) * Math.sqrt(factor(f.traits.width, variation));
      },
      get related() { return related; }, set related(v) { related = !!v; }, identity };
  }
  function decode(s, Type) {
    const b = Uint8Array.from(atob(s), c => c.charCodeAt(0)); return new Type(b.buffer);
  }
  function meshSource(source) {
    const clips = Object.fromEntries(Object.entries(source.clips).map(([k, v]) => [k, v.map(s => decode(s, Float32Array))]));
    const neutral = clips.idle[0], count = neutral.length / 6;
    const weights = Array.from({ length: count }, (_, i) => {
      const x = neutral[i * 6], z = neutral[i * 6 + 2];
      return { arm: smooth(.215, .345, Math.abs(x)) * smooth(.43, .65, z) * (1 - smooth(1.17, 1.30, z)),
        head: smooth(1.17, 1.30, z), x, z };
    });
    function sample(frames, phase, out) {
      const f = (phase % 1) * frames.length, i = Math.floor(f), j = (i + 1) % frames.length, u = f - i;
      for (let k = 0; k < out.length; k++) out[k] = mix(frames[i][k], frames[j][k], u);
    }
    const walking = new Float32Array(neutral.length), running = new Float32Array(neutral.length);
    function pose(f, variation, out = new Float32Array(neutral.length)) {
      sample(clips.walk, f.phase, walking); sample(clips.run, f.phase, running);
      const t = f.traits, scale = factor(t.scale, variation), legs = factor(t.legs, variation);
      const torso = factor(t.torso, variation), width = factor(t.width, variation);
      const arms = factor(t.arms, variation), head = factor(t.head, variation);
      // One continuous, identity-stable anatomical map shared by all walking frames.
      const height = z => z * legs + Math.max(0, z - .70) * (torso - legs) + Math.max(0, z - 1.18) * (1 - torso);
      for (let i = 0; i < count; i++) {
        const k = i * 6, w = weights[i];
        let x = mix(neutral[k], mix(walking[k], running[k], f.run), f.moving);
        let y = mix(neutral[k + 1], mix(walking[k + 1], running[k + 1], f.run), f.moving);
        let z = mix(neutral[k + 2], mix(walking[k + 2], running[k + 2], f.run), f.moving);
        const breadth = mix(width, .75 + width * .25, w.head);
        x *= breadth; y *= Math.sqrt(breadth);
        z = height(z);
        const shoulder = height(1.10), armChange = (arms - 1) * w.arm;
        x += (x - Math.sign(w.x) * .15 * width) * armChange;
        y *= 1 + armChange;
        z += (z - shoulder) * armChange;
        const headChange = (head - 1) * w.head;
        x *= 1 + headChange; y *= 1 + headChange;
        z += (z - height(1.33)) * headChange;
        // Long arms on very short bodies approach the floor without a flat cut.
        if (w.arm > .01 && z < .08) z = .08 * Math.exp((z - .08) / .12);
        out[k] = x * scale; out[k + 1] = y * scale; out[k + 2] = Math.max(0, z * scale);
        for (let c = 3; c < 6; c++) out[k + c] = mix(neutral[k + c], mix(walking[k + c], running[k + c], f.run), f.moving);
      }
      return out;
    }
    return { pose, count, neutral, indices: decode(source.indices, Uint16Array) };
  }
  root.IndividualCrowd = { create, identity, meshSource };
})(typeof window !== 'undefined' ? window : globalThis);
