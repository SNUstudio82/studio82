// What each exhibition shows on the field before anyone opens it.
//
// 전시별 미디어 등록: 파일을 assets/ 에 넣고 아래 MEDIA 에 경로만 적으면 됩니다.
//   poster : 대표 이미지 (항상 보이는 판. 멀리서는 저해상도, 가까우면 고해상도)
//   video  : 대표 영상/전시 프리뷰 (전시 구역에 들어오면 미리 버퍼링, 가까이 가면 재생)
//   aspect : 판 비율 (생략하면 포스터 이미지 비율을 그대로 씀)
// 등록하지 않은 번호는 지금처럼 임시 그림(image / clip / solid)으로 표시됩니다.
// 동시에 디코딩되는 영상은 항상 1개뿐이라 11개 전시를 모두 영상으로 채워도 됩니다.
(function (root) {
  'use strict';

  const MEDIA = {
    7: {poster: 'work-07-ending-poster.png', video: 'work-07-ending.webm', aspect: 16 / 9}
    // 1: {poster: 'work-01.jpg'},
    // 2: {poster: 'work-02.jpg', video: 'work-02.webm'},
  };

  const KINDS = ['image', 'clip', 'solid'];
  const LOW = 40;
  const HIGH = 256;
  // Poster widths in texels. The far plate never needs more than a thumbnail.
  const POSTER_LOW = 192;
  const POSTER_HIGH = 1024;

  function url(name) {
    if (!name) return null;
    if (/^(?:[a-z]+:|\/|\.)/i.test(name)) return name;
    return root.studioAssets?.[name] || './assets/' + name;
  }

  function describe(mount) {
    const sculpture = mount.id === 11;
    const entry = MEDIA[mount.id] || null;
    const media = entry && (entry.poster || entry.video) ? {
      poster: url(entry.poster),
      video: url(entry.video)
    } : null;
    const kind = sculpture ? 'model' : media ? 'media' : KINDS[(mount.id - 1) % KINDS.length];
    const plate = kind === 'image' || kind === 'clip';
    return {
      id: mount.id,
      kind,
      aspect: entry?.aspect || null,
      media,
      model: sculpture ? (root.studioAssets?.['wood&steel.glb'] || './wood%26steel.glb') : null,
      x: mount.x,
      z: mount.z,
      y: mount.y,
      tiers: {
        low: media ? {size: POSTER_LOW} : {size: plate ? LOW : 0, bytes: plate ? LOW * LOW * 4 : 4096},
        high: media ? {size: POSTER_HIGH} : {size: plate ? HIGH : 0, bytes: plate ? HIGH * HIGH * 4 : 16384}
      }
    };
  }

  function hue(id) {
    return (id * 47) % 360;
  }

  function paint(work, size, time) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    draw(canvas, work, time || 0);
    return canvas;
  }

  function draw(canvas, work, time) {
    const size = canvas.width;
    const g = canvas.getContext('2d');
    const h = hue(work.id);
    g.clearRect(0, 0, size, size);
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, size, size);
    if (work.kind === 'clip') {
      const shift = (time * 0.001) % 1;
      g.fillStyle = `hsl(${h} 32% 46%)`;
      for (let i = 0; i < 5; i++) {
        const t = (shift + i / 5) % 1;
        g.globalAlpha = 0.35 + 0.5 * (1 - Math.abs(t - 0.5) * 2);
        g.fillRect(size * (0.12 + t * 0.62), size * (0.22 + i * 0.1), size * 0.16, size * 0.07);
      }
      g.globalAlpha = 1;
    } else {
      g.fillStyle = `hsl(${h} 30% ${size < 80 ? 58 : 40}%)`;
      g.beginPath();
      g.arc(size * 0.5, size * 0.44, size * (0.22 + (work.id % 3) * 0.03), 0, Math.PI * 2);
      g.fill();
    }
    if (size >= 80) {
      g.fillStyle = '#243036';
      g.font = `600 ${Math.round(size * 0.14)}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(work.id), size * 0.5, size * 0.8);
    }
  }

  root.StudioPreview = root.StudioPreview || {};
  root.StudioPreview.MEDIA = MEDIA;
  root.StudioPreview.describe = describe;
  root.StudioPreview.paint = paint;
  root.StudioPreview.draw = draw;
})(window);
