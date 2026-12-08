#!/bin/zsh
cd -- "${0:A:h}" || exit 1
if ! command -v node >/dev/null 2>&1; then
  print 'Node.js가 필요합니다. README.md의 실행 방법을 확인해 주세요.'
  read '?Enter를 누르면 종료합니다. '
  exit 1
fi
node dev-server.js
