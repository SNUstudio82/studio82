// What each exhibition shows on the field before anyone opens it.
//
// 전시별 미디어 등록: 파일을 assets/ 에 넣고 아래 MEDIA 에 경로만 적으면 됩니다.
//   poster : 대표 이미지 (항상 보이는 판. 멀리서는 저해상도, 가까우면 고해상도)
//   detailPoster : 가까이서 보여 줄 별도의 원본 이미지
//   posterWidth : 가까이에서 표시할 포스터의 너비 (픽셀)
//   video  : 대표 영상/전시 프리뷰 (전시 구역에 들어오면 미리 버퍼링, 가까이 가면 재생)
//   aspect : 판 비율 (생략하면 포스터 이미지 비율을 그대로 씀)
//   width  : 판 가로 길이 (생략하면 5.68). 세로 영상은 좁게, 여러 점을 나란히 둔 판은 넓게.
//   foot   : 판 아래쪽이 바닥(물 위 전시는 수면)에서 떠 있는 높이 (생략하면 땅 위 0.45, 물 위 3.05)
//   labelLift : 번호 라벨을 띄울 높이. 넓은 판이 옆 라벨을 가릴 때 판 위로 올립니다.
//   packedAlphaVideo : 위쪽에 색, 아래쪽에 알파 마스크를 넣은 MP4를 투명 영상으로 재생합니다.
// 등록하지 않은 번호는 지금처럼 임시 그림(image / clip / solid)으로 표시됩니다.
// 화면 안의 영상은 384px/12fps 미리보기로 계속 재생하고, 가까운 작품만 원본으로 전환합니다.
(function (root) {
  'use strict';

  const TOWER = {width: 14.77, height: 33.68, depth: 13.77};
  const WORK_SPAN = TOWER.height * 2 / 5;
  const RHYTHM_SCALE = WORK_SPAN / 6.2;
  const PAINT_BY_NUMBERS = '이시은/paint-by-numbers-';
  const SOUNDKNOT_ALPHA = '박동원/소리매듭-투명/';
  const MEDIA = {
    1: {kind: 'mob', population: 100, motionScale: 1.4, labelLift: 3.0},
    // 이시은 〈Paint by Numbers〉: 작은 숫자가 들어간 세로형 투명 영상.
    6: {poster: PAINT_BY_NUMBERS + 'poster.png', video: PAINT_BY_NUMBERS + 'alpha.mp4',
      packedAlphaVideo: true, aspect: 8 / 11, posterWidth: 800, readingBeside: true},
    9: {poster: 'work-09-notation-321.png', detailPoster: '손서영/손서영 최종.png',
      aspect: 4641 / 2348, foot: 1.1, posterWidth: 2560},
    // 조한진 〈RhythmicVisual v12-lite〉: 일곱 리듬 커브를 앞뒤로 배치한 실시간 설치.
    12: {kind: 'spatial', live: 'rhythm-live.js', width: WORK_SPAN, hear: [14, 5],
      spatial: {scale: RHYTHM_SCALE, height: 6.2 * RHYTHM_SCALE, depth: 2.6 * RHYTHM_SCALE, radius: 10.5 * RHYTHM_SCALE}},
    // 박주찬 〈풀어 읽기 Unravel〉: 떠서 구르는 3×3 글자 큐브 (GLB, 10초 반복).
    //   size 는 모델의 최대 변 길이, at 은 전시 기준점 기준 [오른쪽, 높이, 앞] 위치.
    4: {readingBeside: true, piece: {model: 'work-04-unravel.glb', size: WORK_SPAN / Math.sqrt(3), at: [0, WORK_SPAN / 2 + 0.8, 0]}},
    // 박동원 〈소리매듭〉: 투명 포스터와 색·마스크가 위아래로 들어 있는 20초 MP4.
    10: {poster: SOUNDKNOT_ALPHA + 'soundknot-alpha-poster.png', video: SOUNDKNOT_ALPHA + 'soundknot-alpha.mp4',
      packedAlphaVideo: true, aspect: 16 / 9, hear: [16, 6], readingBeside: true, darkFog: 0.72},
    // 권지영 〈그날의 일몰〉: 해가 걸린 서북쪽 하늘을 등지고 선 노을빛 라이트박스.
    // sky: 영상 초에 맞춘 빛 상자 색 [영상 초, 아래, 가운데, 위] (권지영 제공 · 영상 화면에서 읽은 색).
    //   이 전시 앞에서 영상이 재생되는 동안 전시장 하늘(아래=지평선, 가운데, 위=천정)이 이 색을 따라가고,
    //   영상이 반복되면 하늘도 처음 색부터 다시 반복됩니다.
    //   skyBlack: [어두워지기 시작한 초, 다 밝아진 초]. 마지막 색 → 처음 색 복귀는 영상이 검정인 이 사이에 합니다.
    2: {poster: 'work-02-sunset.jpg', video: 'work-02-sunset.mp4', aspect: 3 / 4, readingBeside: true,
      skyBlack: [16.6, 0.5],
      sky: [
        [0.00, '#BDA199', '#9EA1B2', '#7F90AD'],
        [1.38, '#C28C7A', '#AB9599', '#8E8B9C'],
        [1.75, '#C28C7A', '#AB9599', '#8E8B9C'],
        [3.23, '#B95F37', '#A96D4F', '#916B60'],
        [3.61, '#B95F37', '#A96D4F', '#916B60'],
        [5.13, '#9B3220', '#994733', '#854B42'],
        [5.53, '#9B3220', '#994733', '#854B42'],
        [7.36, '#673E31', '#724D41', '#655051'],
        [8.90, '#673E31', '#724D41', '#655051'],
        [11.22, '#263C55', '#2F4969', '#2C4A6C'],
        [13.23, '#263C55', '#2F4969', '#2C4A6C'],
        [16.15, '#081A33', '#0F2749', '#142D56'],
        [19.13, '#081A33', '#0F2749', '#142D56']
      ]},
    // 김은진 〈물방울: The Captured Moment〉: 수중 작업과 같은 연필선이 수면 위에 떠 있다.
    3: {poster: 'work-03-droplet.jpg', video: 'work-03-droplet-3d.mp4', aspect: 3 / 4, dropletPaper: true},
    // 손예서 〈Coffee Trace〉 no.11 · no.18 · no.20: 투명 배경 세 점을 한 영상으로 묶은 삼면화.
    // 원본은 assets/손예서/ 의 1x1 영상 3개. 고치면 360px씩 x=0·396·792 에 나란히 붙여
    // 웹 재생본은 색과 마스크를 한 MP4에 넣어 디코더 1개로 합성합니다.
    // 카드가 투명이라 지형 위에서 글자가 묻히지 않게, 카드 모양 그대로 반투명 유리판(glass)을 뒤에 깝니다.
    // cards: 이미지 기준 [왼, 위, 오른, 아래] 비율(0~1), radius: 모서리 반경(월드 단위).
    5: {poster: 'work-05-coffee-trace.png', video: 'work-05-coffee-trace-alpha.mp4', packedAlphaVideo: true,
      aspect: 3.2, foot: 0.9, labelLift: 4.4, videoFlipX: false,
      overlay: {image: '손예서_메인이미지.svg', scale: 1.9, lift: 3.0, opacity: 0.98, square: true},
      glass: {cards: [[0.0093, 0.0297, 0.3027, 0.9688], [0.3530, 0.0297, 0.6465, 0.9688], [0.6968, 0.0297, 0.9902, 0.9688]], radius: 0.11}},
    7: {poster: 'work-07-ending-poster.png', video: 'work-07-ending-alpha.mp4', packedAlphaVideo: true, aspect: 16 / 9}
  };

  const PREVIEW_VIDEO = {
    2:'preview-02-sunset.mp4', 3:'preview-03-droplet.mp4',
    5:'preview-05-coffee-trace-alpha.mp4', 6:PAINT_BY_NUMBERS + 'alpha-preview.mp4',
    7:'preview-07-ending-alpha.mp4', 10:SOUNDKNOT_ALPHA + 'soundknot-alpha-preview.mp4'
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
      detailPoster: url(entry.detailPoster),
      video: Array.isArray(entry.video) ? entry.video.map(url).filter(Boolean) : url(entry.video)
    } : null;
    const kind = entry?.kind || (sculpture ? 'model' : media ? 'media' : entry?.piece ? 'piece' : KINDS[(mount.id - 1) % KINDS.length]);
    const plate = kind === 'image' || kind === 'clip' || kind === 'pending';
    return {
      id: mount.id,
      population: entry?.population || null,
      motionScale: entry?.motionScale ?? 1,
      spatial: entry?.spatial || null,
      bounds: sculpture ? TOWER : kind === 'mob' ? {width: WORK_SPAN, height: 2.2, depth: 9} : null,
      readingBeside: sculpture || !!entry?.readingBeside,
      yaw: mount.yaw ?? 0,
      afloat: mount.afloat ?? (mount.y < -0.4),
      kind,
      aspect: entry?.aspect || null,
      width: entry?.width ?? (media && entry.aspect ? WORK_SPAN * Math.min(1, entry.aspect) : null),
      foot: entry?.foot ?? null,
      glass: entry?.glass || null,
      darkFog: entry?.darkFog ?? 0,
      videoFlipX: !!entry?.videoFlipX,
      packedAlphaVideo: !!entry?.packedAlphaVideo,
      dropletPaper: !!entry?.dropletPaper,
      live: entry?.live || null,
      hear: entry?.hear || null,
      piece: entry?.piece ? {...entry.piece, model: url(entry.piece.model)} : null,
      sky: entry?.sky || null,
      skyBlack: entry?.skyBlack || null,
      overlay: entry?.overlay ? {
        image: url(entry.overlay.image),
        scale: entry.overlay.scale ?? 1,
        lift: entry.overlay.lift ?? 0.8,
        opacity: entry.overlay.opacity ?? 1,
        square: entry.overlay.square !== false
      } : null,
      media,
      previewVideo: url(PREVIEW_VIDEO[mount.id]),
      model: sculpture ? (root.studioAssets?.['wood&steel.glb'] || './assets/wood%26steel.glb') : null,
      x: mount.x,
      z: mount.z,
      y: mount.y,
      tiers: {
        low: media ? {size: POSTER_LOW} : {size: plate ? LOW : 0, bytes: plate ? LOW * LOW * 4 : 4096},
        high: media ? {size: entry.posterWidth || POSTER_HIGH} : {size: plate ? HIGH : 0, bytes: plate ? HIGH * HIGH * 4 : 16384}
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
    if(work.kind==='pending'){
      g.clearRect(0,0,size,size);g.fillStyle='#efefec';g.fillRect(0,0,size,size);
      if(size>=80){g.fillStyle='#555';g.font=`500 ${Math.round(size*.06)}px Pretendard,sans-serif`;g.textAlign='center';g.fillText('작품 이미지 준비 중',size/2,size/2);}
      return;
    }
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
      g.font = `600 ${Math.round(size * 0.14)}px Pretendard, sans-serif`;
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
