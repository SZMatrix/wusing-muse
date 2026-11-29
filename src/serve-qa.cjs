'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const port = Number(process.argv[2] || 31976);
const active = process.argv[3] || path.resolve(__dirname, '../../maidong-ktv/app/plugins/qa/org.wusing.muse.ktvsp');

http.createServer((request, response) => {
  if (request.method !== 'GET' || request.url !== '/muse.ktvsp') return response.writeHead(404).end();
  fs.readFile(active, (error, bytes) => {
    const code = error ? 404 : 200;
    console.log(`GET /muse.ktvsp ${code}`);
    response.writeHead(code, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(bytes);
  });
}).listen(port, '127.0.0.1', () => console.log(`Listening on 127.0.0.1:${port}`));
