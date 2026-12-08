// One preview is decoded and uploaded at a time.
// Images are decoded and resized off the main thread (createImageBitmap),
// then uploaded right away so the first render that shows them stays smooth.
(function (root) {
  'use strict';

  const api = root.StudioPreview;
  const canBitmap = typeof root.createImageBitmap === 'function';

  function createLoader(T, cache, renderer) {
    const pending = [];
    const queued = new Set();
    let busy = false;
    let armed = false;

    function keyOf(work, tier) {
      return work.id + ':' + tier;
    }

    function finishTexture(texture, mipmaps) {
      texture.colorSpace = T.SRGBColorSpace;
      texture.generateMipmaps = mipmaps;
      texture.minFilter = mipmaps ? T.LinearMipmapLinearFilter : T.LinearFilter;
      texture.magFilter = T.LinearFilter;
      texture.anisotropy = mipmaps && renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
      texture.needsUpdate = true;
      if (renderer && renderer.initTexture) renderer.initTexture(texture);
      return texture;
    }

    async function bitmapPoster(src, width) {
      const response = await fetch(src);
      if (!response.ok) throw new Error('poster ' + response.status);
      const blob = await response.blob();
      // Keep straight alpha so transparent posters (e.g. work 5) get clean edges, not dark fringes.
      const full = await createImageBitmap(blob, {premultiplyAlpha: 'none'});
      const aspect = full.width / Math.max(1, full.height);
      const w = Math.min(width, full.width);
      const h = Math.max(1, Math.round(w / aspect));
      const bitmap = await createImageBitmap(full, {resizeWidth: w, resizeHeight: h, resizeQuality: 'high', imageOrientation: 'flipY', premultiplyAlpha: 'none'});
      full.close?.();
      return {bitmap, aspect, w, h};
    }

    async function elementPoster(src, width) {
      const image = new Image();
      image.decoding = 'async';
      image.src = src;
      await image.decode();
      const aspect = image.naturalWidth / Math.max(1, image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(width, image.naturalWidth);
      canvas.height = Math.max(1, Math.round(canvas.width / aspect));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return {canvas, aspect, w: canvas.width, h: canvas.height};
    }

    async function loadPoster(work, tier) {
      const width = Math.min(work.tiers[tier].size, renderer?.capabilities?.maxTextureSize ?? Infinity);
      const mipmaps = tier === 'high';
      const {poster, detailPoster} = work.media;
      const source = mipmaps && detailPoster ? detailPoster : poster;
      let decoded = null;
      if (canBitmap) {
        try { decoded = await bitmapPoster(source, width); } catch (error) { decoded = null; }
      }
      if (!decoded) {
        try { decoded = await elementPoster(source, width); }
        catch (error) {
          if (source === poster) throw error;
          decoded = await elementPoster(poster, width);
        }
      }
      let texture;
      if (decoded.bitmap) {
        texture = new T.Texture(decoded.bitmap);
        texture.flipY = false;
      } else {
        texture = new T.CanvasTexture(decoded.canvas);
      }
      finishTexture(texture, mipmaps);
      const bitmap = decoded.bitmap;
      return {
        bytes: Math.round(decoded.w * decoded.h * 4 * (mipmaps ? 1.34 : 1)),
        texture,
        aspect: decoded.aspect,
        dispose() {
          texture.dispose();
          bitmap?.close?.();
        }
      };
    }

    function loadPlaceholder(work, tier) {
      const size = work.tiers[tier].size;
      if (size <= 0) return {bytes: work.tiers[tier].bytes, dispose() {}};
      const canvas = api.paint(work, size, 0);
      // The animated stand-in redraws often, so it skips mipmaps.
      const mipmaps = tier === 'high' && work.kind !== 'clip';
      const texture = finishTexture(new T.CanvasTexture(canvas), mipmaps);
      return {bytes: work.tiers[tier].bytes, canvas, texture, dispose() { texture.dispose(); }};
    }

    function pump() {
      if (!armed || busy) return;
      const job = pending.shift();
      if (!job) return;
      busy = true;
      requestAnimationFrame(async () => {
        try {
          const asset = job.work.media && job.work.media.poster
            ? await loadPoster(job.work, job.tier)
            : loadPlaceholder(job.work, job.tier);
          cache.put(job.key, asset);
        } catch (error) {
          console.warn('Preview ' + job.work.id + ' could not load', error);
        } finally {
          queued.delete(job.key);
          busy = false;
          if (pending.length) requestAnimationFrame(pump);
        }
      });
    }

    return {
      arm() {
        armed = true;
        pump();
      },
      queued(key) { return queued.has(key); },
      request(work, tier, dist) {
        const key = keyOf(work, tier);
        if (!armed || cache.has(key) || queued.has(key)) return;
        queued.add(key);
        pending.push({work, tier, key, dist: dist || 0});
        pending.sort((a, b) => (a.tier === b.tier ? a.dist - b.dist : a.tier === 'high' ? -1 : 1));
        while (pending.length > 4) {
          const dropped = pending.pop();
          queued.delete(dropped.key);
        }
        pump();
      }
    };
  }

  api.createLoader = createLoader;
})(window);
