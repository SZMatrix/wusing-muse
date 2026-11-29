'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { createPackage, generateKeyPair, verifyPackage } = require('@wusing-ktv/song-source-sdk');
const { bundleScript } = require('./build.cjs');

async function compareReference(origin) {
  const file = process.env.WUSING_MUSE_REFERENCE_JS;
  assert.ok(file, 'Set WUSING_MUSE_REFERENCE_JS to a trusted local reference ktv_api.js');
  const source = fs.readFileSync(file, 'utf8');
  const media = { hosts: ['https://backup.example.invalid'], appId: 'fixture', appKey: 'fixture-login', sdkKey: 'fixture-media',
    serial: 'serial', mac: 'device', ver: '2', vn: '3', timeoutMs: 4000 };
  const sanitized = source.replace(/\bvar\s+CONFIG\s*=\s*\{[\s\S]*?\n\s*\};/, () => `var CONFIG = {
    APP_ID: '${media.appId}', APP_KEY: '${media.appKey}', SDK_KEY: '${media.sdkKey}', VER: '${media.ver}', VN: '${media.vn}',
    HOSTS: ['${origin}']
  };`);
  assert.ok(sanitized !== source, 'reference fixture configuration was not substituted');
  function transport(trace, address, headers) {
    const url = new URL(address);
    assert.equal(url.origin, origin);
    trace.push([address, headers.Accept]);
    assert.ok(['/i.php', '/music/do.php'].includes(url.pathname));
    const data = url.pathname === '/i.php' ? { token: 'synthetic==' } : { data: `https://media.example.invalid/${url.searchParams.get('musicno')}.ts` };
    return JSON.stringify({ status: 200, body: '<br />\n<b>Deprecated</b>: fixture\n' + JSON.stringify({ code: 200, ...data }) });
  }
  const referenceCalls = [];
  const reference = vm.createContext({ android: { httpGet(address, headers) {
    return transport(referenceCalls, address, JSON.parse(headers));
  } } });
  const clock = 'Date.now = function () { return 1700000000000; };';
  vm.runInContext(clock, reference);
  vm.runInContext(sanitized, reference);
  const client = new reference.KtvApi({ mac: media.mac, sn: media.serial, maxDeviceRetries: 0 });

  const key = generateKeyPair();
  const script = fs.readFileSync(require.resolve('./index.js'), 'utf8');
  const bytes = createPackage({ 'manifest.json': JSON.stringify(require('./manifest.json')),
    'index.js': bundleScript(script, { media, streamKeys: {} }, null, sanitized) }, key.pem);
  const packaged = verifyPackage(bytes, key.fingerprint).entries.get('index.js');
  const plugin = vm.createContext();
  vm.runInContext(clock, plugin);
  vm.runInContext(Buffer.from(packaged).toString('utf8'), plugin);
  let session = null;
  const pluginCalls = [];
  for (const number of ['7524955', '8885585']) {
    const expected = await client.getSongUrl(number, '720', false);
    const actual = plugin.prepare({ trackId: 'catalog-uuid' }, {
      get: () => null, mediaAddress: () => null,
      queryCatalog: () => JSON.stringify({ songs: [{ mediaRef: `dir/${number}.ts` }] }),
      getSession: () => session, setSession: value => { session = value; },
      md5: value => crypto.createHash('md5').update(value).digest('hex'),
      request(encoded) {
        const spec = JSON.parse(encoded);
        assert.equal(spec.httpsOnly, new URL(origin).protocol === 'https:');
        assert.equal(spec.followRedirects, false);
        return transport(pluginCalls, spec.url, spec.headers);
      }
    });
    assert.equal(expected, `https://media.example.invalid/${number}.ts`);
    assert.equal(actual.url, expected);
  }
  assert.equal(referenceCalls.length, 3);
  assert.deepEqual(pluginCalls, referenceCalls);
}

test('verified plugin matches two reference calls over HTTPS, offline', () => compareReference('https://service.example.invalid'));
test('verified plugin matches two reference calls over HTTP, offline', () => compareReference('http://service.example.invalid:6677'));
