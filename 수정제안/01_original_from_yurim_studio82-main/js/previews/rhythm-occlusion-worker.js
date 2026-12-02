// 조한진 〈RhythmicVisual〉: the light-beam collision test, off the main thread.
//
// The artist's renderer asks Occlusion.hits(...) about 20 000 times per curve
// while it builds a curve's spectrum: about 250 ms of pure arithmetic per curve,
// 1.7 s for all seven, all of it blocking the field's frames. The answers never
// change (the curves, spacing and spread are fixed), so this worker asks the very
// same questions, with the artist's own model.js and occlusion.js, in the very
// same order as renderer.js build(), and hands the answers back.
// rhythm-live.js then answers from this table; anything that does not match
// exactly is still computed the original way.
import {generate, curveAt, add, mul} from '../../assets/조한진/rhythm_visualiser_lite/js/model.js';
import {Occlusion} from '../../assets/조한진/rhythm_visualiser_lite/js/occlusion.js';
import {meter, rhythms, state, spacing} from '../../assets/조한진/rhythm_visualiser_lite/js/config.js';

// renderer.js render(): this.build(v, state, 1200).
const BUDGET = 1200;

self.onmessage = () => {
  const tables = rhythms.map((rhythm, index) => {
    const g = generate({meter, rhythm, startRight: index % 2 === 1, spacing});
    const occlusion = new Occlusion(g);
    const total = g.curves.reduce((s, c) => s + c.length, 0), spread = state.spread;
    const ids = [], arcs = [], starts = [0], hits = [];
    // Mirrors renderer.js build(): the spectrum loop, question for question.
    g.curves.forEach((c, id) => {
      const step = Math.max(.0125, total / BUDGET), count = Math.max(8, 8 * Math.ceil(c.length / step / 8)), weight = c.length / count * 40;
      for (let i = 0; i < count; i++) {
        const fraction = (i + .5) / count, s = curveAt(c, fraction);
        const n = mul(s.n, id % 2 ? -1 : 1), sigma = d => Math.max(2, weight * 1.8) + d, base = 4 * sigma(0), far = 4 * sigma(spread);
        for (let lane = 0; lane < 17; lane++) {
          const lateral = 2 * lane / 16 - 1;
          const from = add(s.p, mul(s.tangent, base / 40 * lateral));
          const to = add(add(s.p, mul(n, spread / 40)), mul(s.tangent, far / 40 * lateral));
          const sourceArc = fraction * c.length;
          for (const h of occlusion.hits(from, to, id, sourceArc, Math.max(1e-5, 2 * base / 40))) hits.push(h[0], h[1]);
          ids.push(id);
          arcs.push(sourceArc, from[0], from[1], to[0], to[1]);
          starts.push(hits.length);
        }
      }
    });
    return {ids: Int32Array.from(ids), arcs: Float64Array.from(arcs), starts: Uint32Array.from(starts), hits: Float64Array.from(hits)};
  });
  self.postMessage(tables, tables.flatMap(t => [t.ids.buffer, t.arcs.buffer, t.starts.buffer, t.hits.buffer]));
};
