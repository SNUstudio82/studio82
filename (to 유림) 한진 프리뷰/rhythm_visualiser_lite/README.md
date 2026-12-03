# rhythm_visualiser_lite (RhythmicVisual v12-lite 2.0.1)

12/3 박자의 리듬 커브 7개를 투명한 화면 한가운데에 위에서 아래로 동시에 그리는 작품의 로컬 실행본입니다.
웹 버전: https://rhythm-visualiser-lite.vercel.app

## 실행

1. `start.bat` 을 더블클릭합니다.
2. 이 폴더가 `http://localhost:8123/` 로 열리고, Chrome(없으면 Edge)이 자동 재생 허용 상태의 창으로 열립니다.
   클릭 없이 바로 드로잉과 징이 함께 시작합니다.
3. 끝낼 때는 브라우저 창과 검은 콘솔 창을 닫습니다.

- 전체 화면 키오스크: 명령 프롬프트에서 `start.bat kiosk` (나갈 때 Alt+F4)
- `index.html` 을 바로 더블클릭하면 브라우저 보안 정책(file://) 때문에 재생되지 않습니다. 반드시 `start.bat` 으로 여세요.
- 설치할 것은 없습니다(Windows 기본 PowerShell 사용). Chrome/Edge가 없으면 기본 브라우저로 열리며, 이때는 첫 클릭 뒤부터 징이 납니다.

## 구성

```
index.html        HTML
css/style.css     CSS
js/               JavaScript (main · config · model · renderer · occlusion · audio · file-check)
shaders/          WebGL 셰이더
sounds/jing.wav   징 소리 (WAV)
vendor/           three.js r187 (MIT) · OrbitControls
start.bat         실행 (start.ps1 로컬 서버 + 브라우저)
```

## 설정 (`js/config.js`)

- 리듬(앞→뒤): `3 3 3 3` · `4 4 4` · `5 3 4` · `2 6 4` · `1 5 5 1` · `3 3 2 2 2` · `2 4 1 5`, 시작 방향 좌우 교대, Z 간격 0.8
- white brightness 0.3, spectrum opacity 0.0333, spread 280, softness 1, resolution 0.1, 렌더 최대 960 × 540
- 커브 색: 랜덤 컬러 × 0.8 (`colorScale`), 3주기 유지 → 3주기 동안 다음 색으로 선형 보간 (`colorHold`, `colorGlide`)
- 큰 원(징): 검은색, 드로잉 절반부터 사라져 커브 끝에서 완전히 사라짐
- 조작: 드래그 텀블링만. 배경 투명.
