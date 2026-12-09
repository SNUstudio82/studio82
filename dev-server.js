const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname);
const port = Number(process.env.PORT) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2'
};

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return;
  }
  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [url], { detached: true, stdio: 'ignore' }).unref();
}

function serveVideo(req, res, file, type) {
  fs.stat(file, (error, stat) => {
    if (res.destroyed) return;
    if (error || !stat.isFile()) {
      const missing = !error || error.code === 'ENOENT';
      res.writeHead(missing ? 404 : 500);
      res.end(missing ? 'Not found' : 'Error');
      return;
    }
    const headers = {
      'Content-Type': type, 'Cache-Control': 'no-cache',
      'Accept-Ranges': 'bytes', 'Content-Length': stat.size
    };
    let status = 200, range;
    if (req.headers.range && !req.headers['if-range']) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      const start = match?.[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match?.[2]));
      const end = match?.[1] && match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      if (!match || (!match[1] && !match[2]) || !Number.isSafeInteger(start) || start > end) {
        res.writeHead(416, {'Accept-Ranges': 'bytes', 'Content-Range': 'bytes */' + stat.size});
        res.end();
        return;
      }
      status = 206;
      range = {start, end};
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + stat.size;
      headers['Content-Length'] = end - start + 1;
    }
    if (req.method === 'HEAD') {
      res.writeHead(status, headers);
      res.end();
      return;
    }
    const video = fs.createReadStream(file, range);
    res.once('close', () => video.destroy());
    video.once('open', () => {
      res.writeHead(status, headers);
      video.pipe(res);
    });
    video.on('error', error => {
      if (res.headersSent) res.destroy(error);
      else {
        res.writeHead(error.code === 'ENOENT' ? 404 : 500);
        res.end();
      }
    });
  });
}

const server = http.createServer((req, res) => {
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(root, '.' + pathname);
  const relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  const type = types[path.extname(file).toLowerCase()] || 'application/octet-stream';
  if (type.startsWith('video/')) {
    serveVideo(req, res, file, type);
    return;
  }
  fs.readFile(file, (error, data) => {
    if (error) {
      res.writeHead(error.code === 'ENOENT' ? 404 : 500);
      res.end(error.code === 'ENOENT' ? 'Not found' : 'Error');
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

server.listen(port, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${port}/`;
  console.log(url);
  if (process.env.NO_OPEN !== '1') openBrowser(url);
});
