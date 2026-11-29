'use strict';

const fs = require('node:fs');
const path = require('node:path');

function capture(source, pattern, label) {
  const match = pattern.exec(source);
  if (!match) throw new Error(`Missing legacy constant: ${label}`);
  return match[1];
}

function literal(source, name) {
  return capture(source, new RegExp(`\\b${name}(?:: String)?\\s*=\\s*"([^"\\r\\n]+)"`), name);
}

function quotedList(source, name, constructor) {
  const body = capture(source, new RegExp(`\\b${name}\\s*=\\s*${constructor}\\(([\\s\\S]*?)\\n\\s*\\)`), name);
  return [...body.matchAll(/"([^"\r\n]+)"/g)].map(match => match[1]);
}

function readLegacyConstants(catalog, resolver, stream) {
  const hosts = quotedList(resolver, 'DEFAULT_HOSTS', 'listOf');
  if (hosts.length !== 7 || hosts.some(host => !/^https?:\/\/(?:[\w.-]+|\[[\da-f:.]+\])(?::\d+)?$/i.test(host))) throw new Error('Unexpected legacy media host list');
  const streamKeys = {};
  for (const [, marker, name] of stream.matchAll(/"([A-Z0-9]{12})"\s*->\s*(THUNDER_KEYS|HHC1_KEYS|HHC2_KEYS)/g)) {
    const keys = quotedList(stream, name, 'arrayOf');
    if (keys.length !== 16 || keys.some(key => !/^[0-9a-f]{64}$/i.test(key))) throw new Error('Unexpected legacy stream key table');
    streamKeys[marker] = keys;
  }
  if (Object.keys(streamKeys).length !== 3) throw new Error('Missing legacy stream key table');
  return {
    catalog: {
      base: literal(catalog, 'BASE'), publicKey: literal(catalog, 'PUBLIC_KEY'), deviceId: literal(catalog, 'DEVICE_ID'),
      ip: literal(catalog, 'IP'), channel: literal(catalog, 'CHANNEL'), mode: literal(catalog, 'MODE'),
      fileType: Number(capture(catalog, /\bMUSIC_FILE_TYPE\s*=\s*(\d+)/, 'MUSIC_FILE_TYPE')),
    },
    media: {
      appId: literal(resolver, 'APP_ID'), appKey: literal(resolver, 'APP_KEY'), sdkKey: literal(resolver, 'SDK_KEY'),
      serial: literal(resolver, 'sn'), ver: literal(resolver, 'VER'), vn: literal(resolver, 'VN'), hosts,
      timeoutMs: Number(capture(resolver, /\bTIMEOUT_MS\s*=\s*([0-9_]+)/, 'TIMEOUT_MS').replace(/_/g, '')),
    },
    streamKeys,
  };
}

if (require.main === module) {
  const files = process.argv.slice(2);
  if (files.length !== 3) throw new Error('Usage: npm run import-legacy-constants -- <MuseCatalogSync.kt> <SongUrlResolver.kt> <MuseTsStream.kt>');
  const constants = readLegacyConstants(...files.map(file => fs.readFileSync(file, 'utf8')));
  fs.writeFileSync(path.join(__dirname, 'legacy-constants.cjs'), "'use strict';\n\nmodule.exports = " + JSON.stringify(constants, null, 2) + ';\n', { flag: 'wx' });
  console.log('Imported legacy catalog and media constants, 7 hosts, and 3 TS key tables. Values omitted.');
}

module.exports = { readLegacyConstants };
