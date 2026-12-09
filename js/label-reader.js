// The focused label is vector type, independent of the world's adaptive pixel ratio.
(function (root) {
  'use strict';
  root.StudioLabelReader = function (T, canvas, pixelsPerUnit) {
    const layer = document.createElement('div');
    layer.id = 'work-text-layer'; layer.hidden = true;
    canvas.insertAdjacentElement('afterend', layer);
    const ns = 'http://www.w3.org/2000/svg', cache = new Map();
    const matrix = new T.Matrix4(), units = new T.Matrix4().makeScale(1 / pixelsPerUnit, -1 / pixelsPerUnit, 1);
    let active = null, mode = '', previousTransform = '';

    function restore() {
      if (!active) return;
      for (const side of active.userData.textSides) side.visible = true;
      active = null; mode = ''; layer.hidden = true; previousTransform = '';
      layer.classList.remove('is-reading-panel');
    }
    function vectorLabel(label) {
      const id = label.userData.preview;
      if (cache.has(id)) return cache.get(id);
      const {columns, width, height, heading} = label.userData.readingCopy;
      const svg = document.createElementNS(ns, 'svg');
      svg.classList.add('work-vector-text');
      svg.setAttribute('width', width); svg.setAttribute('height', height);
      svg.style.width = width + 'px'; svg.style.height = height + 'px';
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', heading + ' 작품 설명');
      svg.dataset.work = String(id);
      for (const {x, y, block} of columns) {
        for (const [row, line] of block.lines.entries()) {
          const text = document.createElementNS(ns, 'text');
          text.setAttribute('x', x); text.setAttribute('y', y + block.ascent + row * block.lineHeight);
          text.setAttribute('font-size', block.size); text.setAttribute('font-weight', block.weight);
          text.textContent = line; svg.append(text);
        }
      }
      cache.set(id, svg); return svg;
    }

    function readingPanel(label) {
      const {heading, media, bio, description} = label.userData.readingCopy;
      const make = (tag, className, text) => {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
      };
      const panel = make('article', 'work-reading-panel');
      panel.setAttribute('aria-label', heading + ' 작품 설명');
      panel.tabIndex = 0;
      const top = make('div', 'work-reading-heading');
      const close = make('button', 'work-reading-close', '닫기');
      close.type = 'button';
      close.setAttribute('aria-label', '작품 설명 닫기');
      close.addEventListener('click', () => canvas.dispatchEvent(new Event('dismiss-work-reading')));
      top.append(make('h2', 'work-reading-title', heading), close);
      const info = make('div', 'work-reading-info');
      info.append(make('p', 'work-reading-medium', media));
      const url = root.STUDIO_ARTIST_LINKS?.[label.userData.preview];
      if (/^https?:\/\//i.test(url || '')) {
        const link = make('a', 'work-reading-link', '작품 링크');
        link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        info.append(link);
      }
      panel.append(top, info);
      if (bio) panel.append(make('p', 'work-reading-bio', bio));
      if (description) panel.append(make('p', 'work-reading-description', description));
      return panel;
    }

    function show(label, variant) {
      if (active === label && mode === variant) return;
      restore();
      active = label; mode = variant;
      const panel = variant === 'panel';
      layer.classList.toggle('is-reading-panel', panel);
      layer.replaceChildren(panel ? readingPanel(label) : vectorLabel(label));
      for (const side of label.userData.textSides) side.visible = false;
      layer.hidden = false;
    }

    return {
      update(label, face, camera, width, height) {
        if (!label?.userData.readingCopy || !face || width <= 0 || height <= 0) { restore(); return; }
        if (width / height < .82) { show(label, 'panel'); return; }
        camera.updateMatrixWorld(); face.updateWorldMatrix(true, false);
        matrix.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(face.matrixWorld).multiply(units);
        const m = matrix.elements, copy = label.userData.readingCopy;
        // While the camera arrives, keep the normal 3D text until its whole plane is in front.
        if ([m[15], m[15]+m[3]*copy.width, m[15]+m[7]*copy.height,
          m[15]+m[3]*copy.width+m[7]*copy.height].some(w => w <= camera.near)) { restore(); return; }
        show(label, 'vector');
        // Exact plane-to-screen homography. Position, perspective and baselines match the 3D label.
        const dx = width / 2, dy = height / 2, w = m[15];
        const values = [
          dx*(m[0]+m[3])/w, dy*(-m[1]+m[3])/w, 0, m[3]/w,
          dx*(m[4]+m[7])/w, dy*(-m[5]+m[7])/w, 0, m[7]/w,
          0, 0, 1, 0,
          dx*(m[12]+m[15])/w, dy*(-m[13]+m[15])/w, 0, 1
        ];
        const transform = 'matrix3d(' + values.join(',') + ')';
        if (transform !== previousTransform) {
          layer.firstElementChild.style.transform = transform; previousTransform = transform;
        }
      }
    };
  };
})(window);
