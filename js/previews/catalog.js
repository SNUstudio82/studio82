// What each exhibition shows on the field before anyone opens it.
//
// 전시별 미디어 등록: 파일을 assets/ 에 넣고 아래 MEDIA 에 경로만 적으면 됩니다.
//   poster : 대표 이미지 (항상 보이는 판. 멀리서는 저해상도, 가까우면 고해상도)
//   video  : 대표 영상/전시 프리뷰 (전시 구역에 들어오면 미리 버퍼링, 가까이 가면 재생)
//   aspect : 판 비율 (생략하면 포스터 이미지 비율을 그대로 씀)
//   width  : 판 가로 길이 (생략하면 5.68). 세로 영상은 좁게, 여러 점을 나란히 둔 판은 넓게.
//   foot   : 판 아래쪽이 바닥(물 위 전시는 수면)에서 떠 있는 높이 (생략하면 땅 위 0.45, 물 위 3.05)
//   labelLift : 글자 라벨 높이를 직접 정할 때만 씁니다. 라벨은 판 오른쪽 끝(유리판·오버레이·옆 작품 포함) 바깥에 자동으로 놓입니다.
//   hear   : [소리가 들리기 시작하는 거리, 가장 크게 들리는 거리]. 생략하면 [12, 4].
//   투명 배경 영상(VP9 알파 webm)과 투명 PNG 포스터도 그대로 쓸 수 있습니다.
// 등록하지 않은 번호는 지금처럼 임시 그림(image / clip / solid)으로 표시됩니다.
// 화면 안의 영상은 384px/12fps 미리보기로 계속 재생하고, 가까운 작품만 원본으로 전환합니다.
(function (root) {
  'use strict';

  const MEDIA = {
    // 조한진 〈RhythmicVisual v12-lite〉(12번, 북쪽 끝): 일곱 개의 12/3 리듬 커브. 영상이 아니라 작품 코드(웹 HTML 버전)가 판 위에서 실시간으로 그려집니다.
    //   live   : 가까이 가면 불러오는 실시간 모듈 (js/previews/ 기준). 작가 원본은 assets/조한진/rhythm_visualiser_lite/.
    //   poster : 멀리서 보이는 정지 화면 (원본을 그대로 실행해 찍은 한 장면, 투명 배경, 800×800).
    //   판은 징의 큰 원이 잘리지 않게 원 전체가 들어가는 정사각형입니다 (rhythm-live.js RING_MARGIN). width 6.22 = 예전 4.2 × 800/540, 커브 크기는 그대로.
    //   hear   : 소리(징)가 들리기 시작하는 거리 / 가장 크게 들리는 거리. 사이트 소리 버튼이 꺼져 있으면 무음.
    //   작가 요청으로 유리판 없이 투명 배경 그대로 둡니다. 클릭하면 작가의 웹 버전이 새 창으로 열립니다.
    12: {poster: 'work-12-rhythm.png', live: 'rhythm-live.js', width: 6.22, aspect: 1, hear: [14, 5], flipX: true,
      link: 'https://rhythm-visualiser-lite.vercel.app'},
    // 박주찬 〈풀어 읽기 Unravel〉: 떠서 구르는 3×3 글자 큐브 (작가가 만든 glb, 10초 반복).
    //   piece : size 는 모델의 최대 변 길이, at 은 전시 기준점 기준 [오른쪽, 높이, 앞] 위치.
    //   참고 이미지·작품 정보 원본은 assets/박주찬/.
    4: {link: 'https://chance-chanss.github.io/pureo-ilgi/',
      piece: {model: 'work-04-unravel.glb', size: 1.7 * Math.cbrt(12), at: [-3.8, 2.35, 0.5]}},
    // 박동원 〈소리 매듭〉(10번, 북쪽 왼편): 새 20초 영상과 같은 영상에서 뽑은 포스터.
    // 960×540 재생본은 원본 소리를 사용합니다. 제출 원본은 assets/박동원/에 있습니다.
    10: {poster: 'work-10-soundknot.jpg', video: 'work-10-soundknot.mp4', aspect: 16 / 9, width: 5.2},
    // 권지영 〈그날의 일몰〉: 해가 걸린 서북쪽 하늘을 등지고 선 노을빛 라이트박스.
    // sky: 영상 초에 맞춘 빛 상자 색 [영상 초, 아래, 가운데, 위] (권지영 제공 · 영상 화면에서 읽은 색).
    //   이 전시 앞에서 영상이 재생되는 동안 전시장 하늘(아래=지평선, 가운데, 위=천정)이 이 색을 따라가고,
    //   영상이 반복되면 하늘도 처음 색부터 다시 반복됩니다.
    //   skyBlack: [어두워지기 시작한 초, 다 밝아진 초]. 마지막 색 → 처음 색 복귀는 영상이 검정인 이 사이에 합니다.
    2: {poster: 'work-02-sunset.jpg', video: 'work-02-sunset.mp4', width: 3.6,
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
    // 김은진 〈물방울: The Captured Moment〉: 남쪽 호수 한가운데, 물 위에 떠 있는 판.
    3: {poster: 'work-03-droplet.jpg', video: 'work-03-droplet.mp4', width: 3.6},
    // 손예서 〈커피의 흔적〉 no.11 · no.18 · no.20: 투명 배경 세 점을 한 영상으로 묶은 삼면화.
    // 원본은 assets/손예서/ 의 1x1 영상 3개. 고치면 360px씩 x=0·396·792 에 나란히 붙여
    // work-05-coffee-trace.webm (1152x360, VP9 알파)으로 다시 만듭니다. 디코더는 1개만 씁니다.
    // 카드의 기존 모양과 간격에 맞춰 흰색 배경을 깝니다.
    // cards: 이미지 기준 [왼, 위, 오른, 아래] 비율(0~1), radius: 모서리 반경(월드 단위).
    5: {poster: 'work-05-coffee-trace.png', video: 'work-05-coffee-trace.webm', aspect: 3.2, width: 10.4, foot: 0.9, videoFlipX: false,
      link: 'https://sue5259.github.io/coffee/participate/',
      overlay: {image: '손예서_메인이미지.svg', scale: 1.9, lift: 2.0, opacity: 0.98, square: true},
      whiteCards: {cards: [[0.0093, 0.0297, 0.3027, 0.9688], [0.3530, 0.0297, 0.6465, 0.9688], [0.6968, 0.0297, 0.9902, 0.9688]], radius: 0.11}},
    // 이시은 〈Paint by Numbers〉: 가까이서 네모로직의 작은 숫자까지 보이도록 원본 폭을 사용합니다.
    6: {poster: '이시은/이시은 프리뷰.png', aspect: 1600 / 1300, posterWidth: 1600,
      link: 'https://www.instagram.com/leeesieun/'},
    7: {poster: 'work-07-ending-poster.png', video: 'work-07-ending.webm', aspect: 16 / 9}
  };

  const PREVIEW_VIDEO = {
    2:'preview-02-sunset.mp4', 3:'preview-03-droplet.mp4',
    5:'preview-05-coffee-trace.webm', 7:'preview-07-ending.webm', 10:'preview-10-soundknot.mp4'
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
      video: Array.isArray(entry.video) ? entry.video.map(url).filter(Boolean) : url(entry.video)
    } : null;
    const kind = sculpture ? 'model' : media ? 'media' : entry?.piece ? 'piece' : KINDS[(mount.id - 1) % KINDS.length];
    const plate = kind === 'image' || kind === 'clip';
    return {
      id: mount.id,
      yaw: mount.yaw ?? 0,
      kind,
      aspect: entry?.aspect || null,
      width: entry?.width || null,
      foot: entry?.foot ?? null,
      whiteCards: entry?.whiteCards || null,
      flipX: !!entry?.flipX,
      videoFlipX: !!entry?.videoFlipX,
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
      link: entry?.link || null,
      previewVideo: url(PREVIEW_VIDEO[mount.id]),
      model: sculpture ? (root.studioAssets?.['wood&steel.glb'] || './assets/wood%26steel.glb') : null,
      x: mount.x,
      z: mount.z,
      y: mount.y,
      tiers: {
        low: media ? {size: POSTER_LOW} : {size: plate ? LOW : 0, bytes: plate ? LOW * LOW * 4 : 4096},
        high: media ? {size: entry?.posterWidth || POSTER_HIGH} : {size: plate ? HIGH : 0, bytes: plate ? HIGH * HIGH * 4 : 16384}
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
