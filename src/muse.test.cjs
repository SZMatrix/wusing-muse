'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { createPackage, generateKeyPair, verifyPackage, SDK_VERSION, releaseVersion, developmentVersion } = require('@wusing-ktv/song-source-sdk');
const { run: releaseJob } = require('@wusing-ktv/song-source-sdk/release.cjs');
const { bundleScript } = require('./build.cjs');
const script = fs.readFileSync(require.resolve('./index.js'), 'utf8');
const manifest = { ...require('./manifest.json'), versionCode: 1, buildCommit: 'local' };
const fallbackTracks = { original: 0, accompaniment: 1 };
const builtInFixture = {
  catalog: { base: 'https://catalog.example.invalid/', publicKey: 'fixture-public-key', deviceId: 'fixture-device',
    ip: '192.0.2.1', channel: 'common', mode: 'ott', fileType: 214 },
  media: { appId: 'fixture-app', appKey: 'fixture-sign', sdkKey: 'fixture-media', serial: 'fixture-serial',
    ver: '2.0', vn: '4.1.3.03281430', timeoutMs: 8000,
    hosts: Array.from({ length: 7 }, (_, index) => `http://route${index}.example.invalid`) },
  streamKeys: { THUNDERCRYP3: Array.from({ length: 16 }, (_, index) => index.toString(16).repeat(64)) }
};

function fixture(api = {}, builtIn, primaryResolver, protocolPrimary, vocalLayouts) {
  const values = new Map();
  const context = vm.createContext();
  vm.runInContext(builtIn ? bundleScript(script, builtIn, primaryResolver, protocolPrimary, vocalLayouts) : script, context);
  let session = null;
  const services = { get: key => values.get(key), set: (key, value) => values.set(key, value),
    getSession: () => session, setSession: value => { session = value; },
    catalogInfo: () => '{"songs":0,"stamp":""}', queryCatalog: () => '{"songs":[],"total":0}', mediaAddress: () => null, ...api };
  return { values, call: (method, input) => JSON.parse(JSON.stringify(context[method](input, services))) };
}

test('empty installation opens settings and sync does not contact an unconfigured upstream', () => {
  const { call } = fixture({ request: () => assert.fail('unexpected network request') });
  const page = call('settings', { event: null, values: {} });
  assert.match(page.children[0].text, /未导入/);
  assert.equal(page.children.find(control => control.key === 'profile').document, 'json');
  assert.equal(page.children.find(control => control.key === 'import').document, 'sqlite');
  assert.ok(!page.children.some(control => control.action === 'sync'));
  const menu = manifest.detailMenu;
  const initialAction = menu.items.find(item => item.id === menu.initialCatalogAction);
  assert.deepEqual(call('menuAction', { action: initialAction.action }), { status: 'failed', message: '请先导入曲库会话或授权设备配置' });
  assert.throws(() => call('prepare', { trackId: '101' }), /媒体授权/);
});

test('development builds retain the last published version without reserving a new release', () => {
  const first = developmentVersion(__dirname, { WUSING_LAST_RELEASE_TAG: 'none', GITHUB_SHA: 'abcdef1' });
  assert.deepEqual(first, { versionCode: 1, buildCommit: 'abcdef1' });
  const earlier = developmentVersion(__dirname, { WUSING_LAST_RELEASE_TAG: 'v1.0.0', GITHUB_SHA: 'abcdef2' });
  const later = developmentVersion(__dirname, { WUSING_LAST_RELEASE_TAG: 'v1.0.0', GITHUB_SHA: 'abcdef3' });
  assert.equal(earlier.versionCode, 10000);
  assert.deepEqual(later, { ...earlier, versionName: '1.0.0', buildCommit: 'abcdef3' });
  assert.equal(releaseVersion('v1.1.0').versionCode, 10100);
  for (const tag of ['1.0.0', 'v1.00.0', 'v1.0.100', 'v1.0.1-qa', 'v214749.0.0']) assert.throws(() => releaseVersion(tag));
  assert.equal(require('./manifest.json').versionCode, undefined);
});

test('the release job publishes an approved signed Muse draft without requiring a private repository', () => {
  const signer = generateKeyPair();
  const config = { ...require('../release.json'), fingerprint: signer.fingerprint };
  const env = { GITHUB_REPOSITORY: 'test/muse', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v1.0.0', PLUGIN_DISTRIBUTION_APPROVED: 'true' };
  const bytes = createPackage({ 'manifest.json': JSON.stringify({ ...require('./manifest.json'), ...releaseVersion(env.GITHUB_REF_NAME) }),
    'index.js': 'function search() {}' }, signer.pem);
  const asset = { name: 'muse.ktvsp', state: 'uploaded', size: bytes.length, id: 123 };
  const draft = { id: 1, tag_name: env.GITHUB_REF_NAME, draft: true, prerelease: false };
  let changeDraft = false;
  let published = false;
  let assetLists = 0;
  function api(...args) {
    if (args[0] === '--method') {
      assert.deepEqual(args, ['--method', 'PATCH', 'repos/test/muse/releases/1', '-F', 'draft=false', '-f', 'make_latest=true']);
      published = true;
      return '{}';
    }
    switch (args.at(-1)) {
      case 'repos/test/muse/releases?per_page=100': return JSON.stringify([[draft]]);
      case 'repos/test/muse/releases/1': return JSON.stringify(draft);
      case 'repos/test/muse/releases/assets/123': return bytes;
      case 'repos/test/muse/releases/1/assets?per_page=100':
        assetLists++;
        return JSON.stringify([[changeDraft && assetLists === 2 ? { ...asset, id: 124 } : asset]]);
      default: assert.fail('unexpected API call');
    }
  }
  const run = options => releaseJob('publish', options, api, () => config);
  assert.throws(() => run({ ...env, PLUGIN_DISTRIBUTION_APPROVED: 'false' }), /approval/);
  assert.throws(() => run({ ...env, GITHUB_REF_TYPE: 'branch' }), /release tag/);
  changeDraft = true;
  assert.throws(() => run(env), /changed/);
  assert.equal(published, false);
  changeDraft = false;
  run(env);
  assert.equal(published, true);
});

test('authorization import validates before replacing; never returns credentials to controls', () => {
  const synthetic = 'qa-only-synthetic-session';
  let document = JSON.stringify({ catalogSession: synthetic });
  const { call, values } = fixture({ readDocument: () => document });
  const page = call('settings', { event: 'profile', values: {} });
  assert.match(page.children[0].text, /同步授权：已配置/);
  assert.ok(!JSON.stringify(page).includes(synthetic));
  document = '{"catalogSession":"wrong;attribute"}';
  assert.equal(call('settings', { event: 'profile', values: {} }).actionResult.status, 'failed');
  assert.equal(JSON.parse(values.get('profile')).catalogSession, synthetic);
  call('settings', { event: 'clear', values: {} });
  assert.equal(values.get('profile'), null);
});

test('authorized sync sends the original request and streams only a checked version to the catalog service', () => {
  const synthetic = 'qa-only-synthetic-session';
  const hash = '0123456789abcdef0123456789abcdef';
  const { call, values } = fixture({
    request(spec) {
      const request = JSON.parse(spec);
      assert.ok(request.url.endsWith('/sqlite/sync'));
      assert.equal(request.headers.Cookie, `muse-portal-connector=${synthetic}`);
      assert.deepEqual(JSON.parse(request.body), { last_sync_at: 0, music_file_type: 214 });
      assert.equal(request.followRedirects, false);
      return JSON.stringify({ status: 200, body: JSON.stringify({ files: [{ day: '20261128', md5: hash,
        url: 'https://catalog.example.invalid/catalog.gz' }] }) });
    },
    importCatalog(spec) {
      const request = JSON.parse(spec);
      assert.equal(request.stamp, '20261128:' + hash);
      assert.equal(request.md5, hash);
      assert.equal(request.mapping.songs.columns.deleted, 'deleted_at');
      assert.equal(request.mapping.singerTracks.columns.trackId, 'song_id');
      assert.equal(request.mapping.topChart.limit, 100);
      return 99;
    }
  });
  values.set('profile', JSON.stringify({ catalogSession: synthetic }));
  assert.deepEqual(call('menuAction', { action: 'sync' }), { status: 'updated', message: '曲库已同步 · 99 首' });
});

test('device authorization does not reuse a factory ID or send cookies on login', () => {
  const events = [];
  const { call, values } = fixture({
    rsaEncrypt(publicKey, plaintext) {
      assert.ok(crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' }));
      assert.deepEqual(JSON.parse(plaintext), { device_id: 'user-authorized-fixture' });
      return 'synthetic-ciphertext';
    },
    request(encoded) {
      const request = JSON.parse(encoded);
      events.push(request);
      return JSON.stringify({ status: 200, setCookie: ['muse-portal-connector=qa-only; Secure'], body: '{}' });
    }
  });
  values.set('profile', JSON.stringify({ catalogDevice: { id: 'user-authorized-fixture', ip: '192.0.2.1' } }));
  call('menuAction', { action: 'sync' });
  assert.equal(events.length, 2);
  assert.ok(events[0].url.endsWith('/login'));
  assert.equal(events[0].headers, undefined);
  assert.deepEqual(JSON.parse(events[0].body), { encrypted_data: 'synthetic-ciphertext', ip: '192.0.2.1',
    dns: '', router: '', subnet_mask: '255.255.255.0', channel: 'common', mode: 'ott' });
  assert.equal(events[1].headers.Cookie, 'muse-portal-connector=qa-only');
});

test('a device ID alone uses the legacy catalog network fields and is not echoed', () => {
  const id = 'user-authorized-fixture';
  let document = JSON.stringify({ catalogDevice: { id } });
  const events = [];
  const { call, values } = fixture({
    readDocument: () => document,
    rsaEncrypt(_publicKey, plaintext) {
      assert.deepEqual(JSON.parse(plaintext), { device_id: id });
      return 'synthetic-ciphertext';
    },
    request(encoded) {
      const request = JSON.parse(encoded);
      events.push(JSON.parse(request.body));
      return JSON.stringify({ status: 200, body: '{}', setCookie: ['muse-portal-connector=qa-only'] });
    }
  });
  const profilePage = call('settings', { event: 'profile', values: {} });
  assert.equal(events.length, 0);
  assert.match(profilePage.children[0].text, /同步授权：已配置/);
  assert.ok(!JSON.stringify(profilePage).includes(id));
  document = JSON.stringify({ catalogDevice: { id, ip: '256.0.0.1' } });
  assert.equal(call('settings', { event: 'profile', values: {} }).actionResult.status, 'failed');
  assert.equal(JSON.parse(values.get('profile')).catalogDevice.ip, '172.16.32.15');
  call('menuAction', { action: 'sync' });
  assert.deepEqual(events, [
    { encrypted_data: 'synthetic-ciphertext', ip: '172.16.32.15', dns: '', router: '', subnet_mask: '255.255.255.0', channel: 'common', mode: 'ott' },
    { last_sync_at: 0, music_file_type: 214 }
  ]);
});

test('device login without the connector cookie never downloads or replaces an imported catalog', () => {
  const requests = [];
  let imported = false;
  const { call, values } = fixture({
    rsaEncrypt: () => 'synthetic-ciphertext',
    catalogInfo: () => '{"songs":42,"stamp":"previous"}',
    request(encoded) {
      requests.push(new URL(JSON.parse(encoded).url).pathname);
      return '{"status":200,"setCookie":["other=fixture; Secure"],"body":"{}"}';
    },
    importCatalog() { imported = true; return 0; }
  });
  values.set('profile', JSON.stringify({ catalogDevice: { id: 'user-authorized-fixture', ip: '192.0.2.1' } }));
  const result = call('menuAction', { action: 'sync' });
  assert.equal(result.status, 'failed');
  assert.match(result.message, /原设置和曲库已保留/);
  assert.ok(!JSON.stringify(result).includes('other=fixture'));
  const page = call('settings', { event: null, values: {} });
  assert.match(page.children[0].text, /曲库：42 首/);
  assert.deepEqual(requests, ['/mls-api/v1/login']);
  assert.equal(imported, false);
});

test('packaged identity is used only on demand and manual catalog credentials take priority', () => {
  const events = [];
  const { call, values } = fixture({
    rsaEncrypt(key, plaintext) {
      events.push({ key, id: JSON.parse(plaintext).device_id });
      return 'synthetic-ciphertext';
    },
    request(encoded) {
      const request = JSON.parse(encoded);
      events.push(request);
      const body = { files: [{ date: 'test-version', md5: 'a'.repeat(32), url: 'https://catalog.example.invalid/catalog.gz' }] };
      return JSON.stringify({ status: 200, body: JSON.stringify(body), setCookie: ['muse-portal-connector=fixture-cookie'] });
    },
    importCatalog: () => 42
  }, builtInFixture);
  const page = call('settings', { event: null, values: {} });
  assert.match(page.children[0].text, /同步授权：内置设备/);
  assert.ok(!JSON.stringify(page).includes('fixture-device'));
  assert.equal(events.length, 0);
  const sync = call('menuAction', { action: 'sync' });
  assert.deepEqual(sync, { status: 'updated', message: '曲库已同步 · 42 首' });
  assert.deepEqual(events[0], { key: 'fixture-public-key', id: 'fixture-device' });
  assert.equal(JSON.parse(events[1].body).ip, '192.0.2.1');
  assert.equal(events[1].httpsOnly, true);
  assert.equal(events[2].headers.Cookie, 'muse-portal-connector=fixture-cookie');
  assert.equal(values.size, 0);
  values.set('profile', JSON.stringify({ catalogSession: 'manual-fixture-cookie' }));
  events.length = 0;
  call('menuAction', { action: 'sync' });
  assert.equal(events.length, 1);
  assert.equal(events[0].headers.Cookie, 'muse-portal-connector=manual-fixture-cookie');
});

test('catalog sync skips a download when the version and archive hash match', () => {
  const hash = '0123456789abcdef0123456789abcdef';
  const { call, values } = fixture({
    catalogInfo: () => JSON.stringify({ songs: 42, stamp: '20261128:' + hash }),
    request: () => JSON.stringify({ status: 200, body: JSON.stringify({ files: [{ date: '20261128',
      md5: hash.toUpperCase(), url: 'https://catalog.example.invalid/catalog.gz' }] }) }),
    importCatalog: () => assert.fail('already-current archive was reimported')
  });
  values.set('profile', JSON.stringify({ catalogSession: 'qa-only-synthetic-session' }));
  assert.deepEqual(call('menuAction', { action: 'sync' }), { status: 'unchanged', message: '曲库已是最新 · 42 首' });
});

test('local file and HTTPS catalog import do not need a login', () => {
  const imports = [];
  const { call } = fixture({ request: () => assert.fail('unexpected login'), importCatalog(encoded) {
    imports.push(JSON.parse(encoded));
    return 42;
  } });
  assert.equal(call('settings', { event: 'import', values: {} }).actionResult.status, 'updated');
  assert.equal(call('settings', { event: 'download', values: { url: 'https://catalog.example.invalid/catalog.gz' } }).actionResult.status, 'updated');
  assert.equal(call('settings', { event: 'download', values: { url: 'http://catalog.example.invalid/catalog.gz' } }).actionResult.status, 'failed');
  assert.equal(imports.length, 2);
  assert.equal(imports[0].url, undefined);
  assert.equal(imports[1].url, 'https://catalog.example.invalid/catalog.gz');
  assert.deepEqual(imports[0].mapping, imports[1].mapping);
});

test('search, singer songs and hot chart send bounded queries, preserve IDs and hide media hints', () => {
  const queries = [];
  const { call } = fixture({ queryCatalog(encoded) {
    const request = JSON.parse(encoded);
    queries.push(request);
    if (request.collection === 'charts') return '{"charts":[{"chartId":"hot","hot":true}]}';
    if (request.collection === 'singers') return '{"singers":[{"singerId":"9","name":"Synthetic"}],"total":1}';
    return '{"songs":[{"trackId":"42","title":"Synthetic (HD)","mediaRef":"m/xyz.ts"}],"total":1}';
  } });
  assert.deepEqual(call('search', { text: 'qa', limit: 1, offset: 0, language: '国语' }).songs[0],
    { trackId: '42', title: 'Synthetic (HD)', extension: 'ts', vocalLayout: { fallbackTracks } });
  call('singers', { query: 'qa', offset: 0, limit: 1 });
  call('singerSongs', { singerId: '9', offset: 0, limit: 1 });
  call('chartSongs', { chartId: 'hot', offset: 1, limit: 1 });
  assert.equal(queries[0].language, '国语');
  assert.ok(queries[0].fields.includes('initials'));
  assert.equal(queries[1].collection, 'singers');
  assert.equal(queries[2].singerId, '9');
  assert.equal(queries[3].chartId, 'hot');
  assert.equal(queries[3].offset, 1);
  assert.equal(call('charts', {}).charts[0].hot, true);
});

test('all song pages and prepare name both roles without interpreting a channel code as a track index', () => {
  const tracks = { original: 1, accompaniment: 0 };
  const overrides = { 'fixture-reversed': { tracks } };
  const rows = [
    ['fixture-left', 1, { channels: { original: 'right', accompaniment: 'left' } }],
    ['fixture-right', 2, { channels: { original: 'left', accompaniment: 'right' } }],
    ['fixture-unmarked', 0, {}], ['fixture-unknown', 7, {}], ['fixture-reversed', 0, { tracks }]
  ];
  const { call } = fixture({
    queryCatalog(encoded) {
      const { idEquals } = JSON.parse(encoded);
      const songs = rows.filter(([id]) => !idEquals || idEquals === id).map(([trackId, accomp]) => ({ trackId, title: 'Test', accomp }));
      return JSON.stringify({ songs, total: songs.length });
    },
    catalogInfo: undefined, mediaAddress: () => 'https://media.example.invalid/track.ts',
    request: () => assert.fail('unexpected media request')
  }, builtInFixture, null, null, overrides);
  const expected = rows.map(([, , fields]) => ({ fallbackTracks, ...fields }));
  for (const entry of ['search', 'singerSongs', 'chartSongs']) {
    assert.deepEqual(call(entry, { text: 'test', singerId: '42', chartId: 'hot', limit: 8, offset: 0 }).songs.map(song => song.vocalLayout), expected);
  }
  assert.deepEqual(rows.map(([trackId]) => call('prepare', { trackId }).vocalLayout), expected);
});

test('an imported media address works without an available directory', () => {
  const address = 'https://media.example.invalid/42.ts';
  const { call } = fixture({ mediaAddress: () => address, queryCatalog: undefined, catalogInfo: undefined });
  const media = call('prepare', { trackId: '42' });
  assert.equal(media.url, address);
  assert.deepEqual(media.vocalLayout, { fallbackTracks });
});

test('catalog UUID resolves an imported musicno address without contacting a resolver', () => {
  const trackId = '90e2751c-71a9-49dd-98fc-4ee663f859df';
  const lookups = [];
  const address = 'https://library.example.invalid/media/8885585.ts';
  const { call } = fixture({
    queryCatalog(spec) {
      assert.equal(JSON.parse(spec).idEquals, trackId);
      return '{"songs":[{"mediaRef":"songs/8885585.ls.ts","accomp":2}],"total":1}';
    },
    mediaAddress(key) { lookups.push(key); return key === 'musicno:8885585' ? address : null; },
    request() { throw Error('unexpected network request'); }
  });
  const media = call('prepare', { trackId });
  assert.equal(media.url, address);
  assert.deepEqual(media.vocalLayout, { fallbackTracks, channels: { original: 'left', accompaniment: 'right' } });
  assert.deepEqual(lookups, [trackId, 'musicno:8885585']);
});

test('packaged primary resolves the catalog music number without user settings or legacy credentials', () => {
  const trackId = 'f445d6f6-6115-458d-86f6-1700ef4855d0';
  const endpoint = 'https://publisher.example.invalid/muse/resolve';
  const media = 'https://media.example.invalid/7524955.ts?part=a%2Fb';
  const calls = [];
  const { call, values } = fixture({
    queryCatalog(encoded) {
      assert.equal(JSON.parse(encoded).idEquals, trackId);
      return '{"songs":[{"mediaRef":"dir/7524955.ls.ts"}]}';
    },
    request(encoded) {
      calls.push(JSON.parse(encoded));
      return JSON.stringify({ status: 200, body: JSON.stringify({ code: 200, data: media }) });
    }
  }, builtInFixture, endpoint);
  const prepared = call('prepare', { trackId });
  assert.equal(prepared.url, media);
  assert.equal(prepared.offline, true);
  assert.deepEqual(calls, [{ url: endpoint + '?musicno=7524955', httpsOnly: true, followRedirects: false }]);
  assert.equal(values.size, 0);
  assert.match(call('settings', {}).children[0].text, /发布者主服务/);
});

test('packaged primary fails closed on denial, invalid media and missing music number', () => {
  const endpoint = 'https://publisher.example.invalid/muse/resolve';
  let reply, requests = 0;
  const { call } = fixture({ request(encoded) {
    requests++;
    assert.equal(JSON.parse(encoded).url, endpoint + '?musicno=7524955');
    return JSON.stringify(reply);
  } }, builtInFixture, endpoint);
  const prepare = () => call('prepare', { trackId: '7524955' });
  for (reply of [{ status: 403 }, { status: 200, body: '{"code":403}' },
    { status: 200, body: '{"code":200,"data":"http://unverified.invalid/7524955.ts"}' },
    { status: 200, body: '{"code":200,"data":"https://download.origjoy.com/123.ts"}' }]) assert.throws(prepare);
  assert.throws(() => call('prepare', { trackId: 'uuid-without-a-filename' }), /曲号/);
  assert.equal(requests, 4);
});

test('packaging rejects primary endpoint credentials, insecure schemes and ambiguous URL suffixes', () => {
  for (const address of ['http://example.invalid', 'https://user:password@example.invalid',
    'https://example.invalid/?key=secret', 'https://example.invalid/#fragment', 'https://example.invalid/dir\\file']) {
    assert.throws(() => bundleScript(script, builtInFixture, address), /HTTPS/);
  }
});

const directOrigin = 'https://direct.example.invalid';
const directSource = { ...builtInFixture, media: { ...builtInFixture.media, mac: 'fixture-mac' } };
test('direct primary signs in with the bundled versions and resolves two catalog files without a user profile', () => {
  const requests = [];
  const signed = [];
  const { call, values } = fixture({
    queryCatalog(encoded) {
      const number = JSON.parse(encoded).idEquals === 'song-a' ? '7524955' : '8885585';
      return JSON.stringify({ songs: [{ mediaRef: `dir/${number}.ls.ts` }] });
    },
    md5(value) {
      signed.push(value);
      return crypto.createHash('md5').update(value).digest('hex');
    },
    request(encoded) {
      const spec = JSON.parse(encoded);
      const url = new URL(spec.url);
      requests.push(url);
      assert.equal(url.origin, directOrigin);
      assert.ok(spec.httpsOnly && !spec.followRedirects);
      const data = url.pathname === '/i.php' ? { token: 'fixture==' } :
        { data: `https://media.example.invalid/${url.searchParams.get('musicno')}.ts` };
      return JSON.stringify({ status: 200, body: '<br />\n<b>Deprecated</b>: fixture\n' + JSON.stringify({ code: 200, ...data }) });
    }
  }, directSource, null, directOrigin);
  assert.equal(call('prepare', { trackId: 'song-a' }).url, 'https://media.example.invalid/7524955.ts');
  assert.equal(call('prepare', { trackId: 'song-b' }).url, 'https://media.example.invalid/8885585.ts');
  assert.deepEqual(requests.map(url => url.pathname), ['/i.php', '/music/do.php', '/music/do.php']);
  assert.equal(requests[0].searchParams.get('mac'), 'fixture-mac_fixture-serial');
  assert.equal(requests[0].searchParams.get('ver'), directSource.media.ver);
  assert.equal(requests[0].searchParams.get('vn'), directSource.media.vn);
  assert.ok(signed[0].endsWith(`&ver=${directSource.media.ver}&vn=${directSource.media.vn}${directSource.media.appKey}`));
  assert.match(requests[1].search, /&token=fixture==&sign=/);
  assert.equal(values.size, 0);
  assert.match(call('settings', {}).children[0].text, /原协议主服务/);
});

test('direct rejection stops at the selected service, drops the token and never changes identity', () => {
  const calls = [];
  let reply = { status: 200, body: '{"code":200,"data":"https://media.example.invalid/42.ts"}' };
  const { call } = fixture({ md5: () => 'fixture', request(encoded) {
    const url = new URL(JSON.parse(encoded).url);
    calls.push([url.origin, url.pathname, url.searchParams.get('sn')]);
    return JSON.stringify(url.pathname === '/i.php' ? { status: 200, body: '{"code":200,"token":"fixture"}' } : reply);
  } }, directSource, null, directOrigin);
  const prepare = () => call('prepare', { trackId: '42' });
  prepare();
  reply = { status: 200, body: '{"code":403}' };
  assert.throws(prepare, /拒绝/);
  assert.equal(calls.length, 3);
  reply = { status: 403, body: '{"code":200,"data":"https://media.example.invalid/42.ts"}' };
  assert.throws(prepare, /拒绝/);
  assert.deepEqual(calls.map(item => item[1]), ['/i.php', '/music/do.php', '/music/do.php', '/i.php', '/music/do.php']);
  assert.ok(calls.every(([origin, , serial]) => origin === directOrigin && serial === 'fixture-serial'));
});

test('direct resolver retries only one interrupted request per preparation, at the exact same address', () => {
  const interrupted = { status: 0, transientError: true };
  const login = { status: 200, body: '{"code":200,"token":"fixture"}' };
  const success = { status: 200, body: '{"code":200,"data":"https://media.example.invalid/42.ts"}' };
  for (const { replies, paths, plays } of [
    { replies: [interrupted, login, success], paths: ['/i.php', '/i.php', '/music/do.php'], plays: true },
    { replies: [login, interrupted, success], paths: ['/i.php', '/music/do.php', '/music/do.php'], plays: true },
    { replies: [interrupted, login, interrupted], paths: ['/i.php', '/i.php', '/music/do.php'], plays: false },
    { replies: [interrupted, interrupted], paths: ['/i.php', '/i.php'], plays: false }
  ]) {
    const calls = [];
    const { call } = fixture({ md5: () => 'fixture', request(encoded) {
      const spec = JSON.parse(encoded);
      calls.push(spec);
      assert.equal(new URL(spec.url).origin, directOrigin);
      assert.equal(spec.reportTransientErrors, true);
      assert.equal(spec.followRedirects, false);
      return JSON.stringify(replies[calls.length - 1]);
    } }, directSource, null, directOrigin);
    const prepare = () => call('prepare', { trackId: '42' });
    if (plays) assert.equal(prepare().url, 'https://media.example.invalid/42.ts');
    else assert.throws(prepare, /网络超时或连接中断/);
    assert.deepEqual(calls.map(spec => new URL(spec.url).pathname), paths);
    const repeated = paths.findIndex((value, index) => value === paths[index + 1]);
    assert.deepEqual(calls[repeated], calls[repeated + 1]);
  }
});

test('direct resolver does not retry HTTP denial, rate limiting or generic host errors', () => {
  for (const status of [401, 403, 429, 503, null]) {
    let count = 0;
    const { call } = fixture({ md5: () => 'fixture', request() {
      count++;
      if (status === null) throw new Error('host policy error');
      return JSON.stringify({ status });
    } }, directSource, null, directOrigin);
    assert.throws(() => call('prepare', { trackId: '42' }), /拒绝|host policy error/);
    assert.equal(count, 1);
  }
});

test('Muse advertises the known announcement fingerprint even for a manually mapped media URL', () => {
  const { call } = fixture({ mediaAddress: () => 'https://media.example.invalid/42.ts' });
  const media = call('prepare', { trackId: '42' });
  assert.equal(media.offline, true);
  assert.deepEqual(media.rejectMedia, { length: 18248220, prefixSha256: '42fbfb24879424908bc2ec4bcd7e88343887d312fe2004e4f1aba39497c52c5b' });
});

test('a protocol primary and a publisher resolver are mutually exclusive', () => {
  assert.throws(() => bundleScript(script, directSource, directOrigin, directOrigin), /one primary/i);
});

test('direct primary preserves its base path and rejects unsafe URLs', () => {
  const base = 'http://service.example.invalid:6677/ktv';
  const context = vm.createContext();
  vm.runInContext(bundleScript(script, directSource, null, base), context);
  assert.equal(context.protocolPrimary, base);
  for (const invalid of [base + '?query', base + '#fragment', base + '\\other', base.replace('http:', 'ftp:'),
    base.replace('://', '://user@'), base.replace('://', '://@')]) {
    assert.throws(() => bundleScript(script, directSource, null, invalid), /HTTP/);
  }
});

test('HTTP direct primary serves both requests without relaxing media or user authorization', () => {
  const endpoint = 'http://direct.example.invalid:6677';
  assert.ok(!directSource.media.hosts.includes(endpoint));
  const calls = [];
  let reply = { status: 200, body: '{"code":200,"data":"https://media.example.invalid/42.ts"}' };
  const { call, values } = fixture({ md5: () => 'fixture', request(encoded) {
    const spec = JSON.parse(encoded);
    const url = new URL(spec.url);
    calls.push(url.pathname);
    assert.equal(url.origin, endpoint);
    assert.equal(spec.httpsOnly, false);
    assert.equal(spec.followRedirects, false);
    assert.deepEqual(spec.headers, { Accept: '*/*' });
    return JSON.stringify(url.pathname === '/i.php' ? { status: 200, body: '{"code":200,"token":"fixture"}' } : reply);
  } }, directSource, null, endpoint);
  const prepare = () => call('prepare', { trackId: '42' });
  assert.equal(prepare().url, 'https://media.example.invalid/42.ts');
  reply = { status: 302, body: '' };
  assert.throws(prepare, /拒绝/);
  reply = { status: 200, body: '{"code":200,"data":"http://unverified.example.invalid/42.ts"}' };
  assert.throws(prepare, /HTTPS/);
  values.set('profile', JSON.stringify({ media: { endpoint } }));
  assert.throws(prepare, /HTTPS/);
  assert.deepEqual(calls, ['/i.php', '/music/do.php', '/music/do.php', '/i.php', '/music/do.php']);
});

test('the configured release primary is packaged as the original protocol address', () => {
  const { protocolPrimary } = require('../release.json');
  const context = vm.createContext();
  vm.runInContext(bundleScript(script, directSource, null, protocolPrimary), context);
  assert.equal(context.protocolPrimary, new URL(protocolPrimary).href.replace(/\/+$/, ''));
  assert.equal(context.primaryResolver, null);
});

test('media uses the imported track ID first, else signs the source filename number in the legacy field order', () => {
  const fallback = fixture({ mediaAddress: id => id === '42' ? 'https://example.invalid/qa.ts' : null,
    request: () => assert.fail('an imported address must win before signing') });
  assert.equal(fallback.call('prepare', { trackId: '42' }).offline, true);
  assert.equal(fallback.call('prepare', { trackId: '42' }).url, 'https://example.invalid/qa.ts');
  const requests = [];
  const signed = [];
  const { values, call } = fixture({
    queryCatalog(spec) {
      assert.equal(JSON.parse(spec).idEquals, '42');
      return '{"songs":[{"mediaRef":"dir/9001.ls.ts"}],"total":1}';
    },
    md5(text) { signed.push(text); return crypto.createHash('md5').update(text).digest('hex'); },
    request(spec) {
      const request = JSON.parse(spec);
      requests.push(new URL(request.url));
      const body = requests.length === 1 ? { code: 200, token: 'synthetic token' } : { code: 200, data: 'https://example.invalid/qa.ts' };
      return JSON.stringify({ status: 200, body: JSON.stringify(body) });
    }
  });
  values.set('profile', JSON.stringify({ media: { endpoint: 'https://example.invalid/path', appId: 'fixture', appKey: 'not-a-key',
    sdkKey: 'not-a-real-key', mac: 'qa', serial: '1', ver: '2', vn: '3' } }));
  assert.equal(call('prepare', { trackId: '42' }).offline, true);
  assert.equal(requests[0].pathname, '/path/i.php');
  assert.equal(requests[1].pathname, '/path/music/do.php');
  assert.equal(requests[1].searchParams.get('musicno'), '9001');
  assert.equal(requests[1].searchParams.get('token'), 'synthetic token');
  assert.match(signed[0], /^appid=fixture&mac=qa_1&sn=1&time=\d+&ver=2&vn=3not-a-key$/);
  assert.match(signed[1], /^appid=fixture&device=qa_1&ish265=0&ls=1&musicno=9001&resolution=720&sn=1&time=\d+&token=synthetic tokennot-a-real-key$/);
});

test('signed replies upgrade only verified CDN and song paths; no media GET or signed query rewrite', () => {
  const number = '8885585';
  const suffix = '/catalog/' + number + '.ts?value=a%2Fb+%3D&part=1&part=2';
  let address;
  const { call, values } = fixture({
    queryCatalog: () => JSON.stringify({ songs: [{ mediaRef: number + '.ts' }] }),
    md5: () => 'fixture',
    request(encoded) {
      const url = new URL(JSON.parse(encoded).url);
      assert.equal(url.host, 'fixture.invalid');
      const data = url.pathname === '/i.php' ? { token: 'fixture' } : { data: address };
      return JSON.stringify({ status: 200, body: JSON.stringify({ code: 200, ...data }) });
    }
  });
  values.set('profile', JSON.stringify({ media: { endpoint: 'https://fixture.invalid', serial: 'fixture',
    appId: 'fixture', appKey: 'fixture', sdkKey: 'fixture' } }));
  const prepare = () => call('prepare', { trackId: 'catalog-id' });
  for (const host of ['txog.ktvsky.com', 'download.origjoy.com']) {
    address = 'http://' + host + suffix;
    assert.equal(prepare().url, 'https://' + host + suffix);
    address = 'https://' + host + suffix;
    assert.equal(prepare().url, address);
    address = 'https://' + host + '/catalog/123.ts?requested=' + number + '.ts';
    assert.throws(prepare, /曲号/);
  }
  for (const host of ['other.invalid', 'txog.ktvsky.com.other.invalid', 'txog.ktvsky.com@other.invalid', 'txog.ktvsky.com:81']) {
    address = 'http://' + host + suffix;
    assert.throws(prepare, /HTTPS/);
  }
  for (const path of ['/123.ts', '/notice.ts?track=8885585.ts', '/8885585.ts#fragment', '/dir\\8885585.ts']) {
    address = 'http://download.origjoy.com' + path;
    assert.throws(prepare, /HTTPS/);
  }
  address = 'https://other.invalid/opaque?value=x%3D';
  assert.equal(prepare().url, address);
});

test('media authorization uses legacy device and version defaults without defaulting either signing key', () => {
  const requests = [];
  const media = { endpoint: 'https://primary.example.invalid', appId: 'fixture', appKey: 'fixture-sign',
    sdkKey: 'fixture-media', serial: 'qa-device' };
  const { call, values } = fixture({
    queryCatalog: () => '{"songs":[],"total":0}',
    md5: value => crypto.createHash('md5').update(value).digest('hex'),
    request(encoded) {
      const { url } = JSON.parse(encoded);
      requests.push(new URL(url).searchParams);
      const body = requests.length === 1 ? { code: 200, token: 'fixture-token' } :
        { code: 200, data: 'https://media.example.invalid/qa.ts' };
      return JSON.stringify({ status: 200, body: JSON.stringify(body) });
    }
  });
  assert.throws(() => {
    values.set('profile', JSON.stringify({ media: { ...media, sdkKey: undefined } }));
    call('prepare', { trackId: '42' });
  }, /授权配置无效/);
  assert.equal(requests.length, 0);
  values.set('profile', JSON.stringify({ media }));
  const { transform } = call('prepare', { trackId: '42' });
  assert.equal(requests[0].get('mac'), 'qa-device_qa-device');
  assert.equal(requests[0].get('ver'), '2.0');
  assert.equal(requests[0].get('vn'), '4.1.3.03281430');
  assert.equal(requests[1].get('device'), 'qa-device_qa-device');
  assert.equal(requests[1].get('resolution'), '720');
  assert.equal(requests[1].get('ish265'), '0');
  assert.equal(requests[1].get('ls'), '1');
  assert.deepEqual(transform, { type: 'segmented-aes-ts', markers: { THUNDERCRYP3: [], HHCMUSECRYP1: [], HHCMUSECRYP2: [] },
    markerOffset: 500, sizeOffset: 452, modeOffset: 453, intervalOffset: 454, firstOffset: 457, keyOffset: 53 });
});

test('media download preparation retries a configured backup using its own signing profile', () => {
  const calls = [];
  const media = { endpoint: 'https://primary.example.invalid', appId: 'primary-fixture', appKey: 'fixture-primary-sign',
    sdkKey: 'fixture-primary-media', mac: 'qa', serial: '1', ver: '2', vn: '3' };
  const mediaFallback = { ...media, endpoint: 'https://backup.example.invalid', appId: 'backup-fixture',
    appKey: 'fixture-backup-sign', sdkKey: 'fixture-backup-media' };
  const { call, values } = fixture({
    queryCatalog: () => '{"songs":[],"total":0}',
    md5: value => crypto.createHash('md5').update(value).digest('hex'),
    request(encoded) {
      const request = JSON.parse(encoded);
      const url = new URL(request.url);
      calls.push({ request, url });
      const backup = url.hostname === 'backup.example.invalid';
      const login = url.pathname === '/i.php';
      const body = login ? { code: 200, token: backup ? 'backup-fixture-token' : 'primary-fixture-token' } :
        backup ? { code: 200, data: 'https://media.example.invalid/qa.ts' } : { code: 403 };
      return JSON.stringify({ status: 200, body: JSON.stringify(body) });
    }
  }, builtInFixture, 'https://publisher.example.invalid/muse/resolve');
  values.set('profile', JSON.stringify({ media, mediaFallback }));
  const prepared = call('prepare', { trackId: '42' });
  assert.equal(prepared.url, 'https://media.example.invalid/qa.ts');
  assert.equal(prepared.offline, true);
  assert.deepEqual(calls.map(({ url }) => url.host + url.pathname), [
    'primary.example.invalid/i.php', 'primary.example.invalid/music/do.php',
    'backup.example.invalid/i.php', 'backup.example.invalid/music/do.php'
  ]);
  for (const { request, url } of calls) {
    const backup = url.hostname === 'backup.example.invalid';
    const login = url.pathname === '/i.php';
    assert.equal(request.followRedirects, false);
    assert.equal(url.searchParams.get('appid'), backup ? 'backup-fixture' : 'primary-fixture');
    if (!backup) assert.equal(request.timeoutMs, 2000);
    if (!login) {
      assert.equal(url.searchParams.get('musicno'), '42');
      assert.equal(url.searchParams.get('token'), backup ? 'backup-fixture-token' : 'primary-fixture-token');
    }
    const suffix = login ? 'sign' : 'media';
    const fields = [...url.searchParams].filter(([key]) => key !== 'sign').map(([key, value]) => `${key}=${value}`).join('&');
    const expected = crypto.createHash('md5').update(fields + `fixture-${backup ? 'backup' : 'primary'}-${suffix}`).digest('hex');
    assert.equal(url.searchParams.get('sign'), expected);
  }
});

test('built-in media keeps every legacy route and key table and retries in order', () => {
  const requests = [];
  const { call } = fixture({
    queryCatalog: () => '{"songs":[{"mediaRef":"dir/9001.ls.ts"}],"total":1}',
    md5: value => crypto.createHash('md5').update(value).digest('hex'),
    request(encoded) {
      const request = JSON.parse(encoded);
      const url = new URL(request.url);
      requests.push({ request, url });
      if (url.origin !== builtInFixture.media.hosts[6]) return '{"status":502}';
      const body = url.pathname.endsWith('/i.php') ? { code: 200, token: 'fixture-token' } :
        { code: 200, data: 'https://media.example.invalid/qa.ts' };
      return JSON.stringify({ status: 200, body: JSON.stringify(body) });
    }
  }, builtInFixture);
  const prepared = call('prepare', { trackId: '42' });
  assert.equal(prepared.url, 'https://media.example.invalid/qa.ts');
  assert.deepEqual(prepared.transform.markers.THUNDERCRYP3, builtInFixture.streamKeys.THUNDERCRYP3);
  assert.deepEqual(requests.map(({ url }) => url.origin), [...builtInFixture.media.hosts, builtInFixture.media.hosts[6]]);
  assert.ok(requests.every(({ request }) => !request.followRedirects && !request.httpsOnly && request.headers.Accept === '*/*'));
  assert.equal(requests[7].url.searchParams.get('musicno'), '9001');
  assert.equal(requests[0].url.searchParams.get('mac'), 'fixture-serial_fixture-serial');
  requests.length = 0;
  call('prepare', { trackId: '42' });
  assert.deepEqual(requests.map(({ url }) => url.origin), [builtInFixture.media.hosts[6], builtInFixture.media.hosts[6]]);
});

test('SDK signs the catalog activation and management declarations and detects a changed payload', () => {
  const ephemeral = generateKeyPair();
  const bundled = bundleScript(script, builtInFixture, 'https://publisher.example.invalid/muse/resolve');
  const bytes = createPackage({ 'manifest.json': JSON.stringify(manifest), 'index.js': bundled }, ephemeral.pem);
  assert.ok(SDK_VERSION >= manifest.minSdk);
  const verified = verifyPackage(bytes, ephemeral.fingerprint);
  assert.equal(verified.manifest.id, 'org.wusing.muse');
  assert.equal(verified.manifest.detailMenu.version, 1);
  assert.equal(verified.manifest.detailMenu.packageUpdateIn, 'advanced');
  const menu = verified.manifest.detailMenu;
  const advanced = menu.items.find(item => item.id === menu.packageUpdateIn);
  assert.equal(advanced.kind, 'settings');
  assert.equal(advanced.managementOnly, true);
  const action = menu.items.find(item => item.id === menu.initialCatalogAction);
  assert.equal(action.kind, 'action');
  assert.equal(action.action, 'sync');
  assert.deepEqual(action.value, { binding: 'catalog.songCount', format: 'songCount' });
  assert.equal(verified.entries.size, 2);
  assert.ok(Buffer.from(verified.entries.get('index.js')).equals(Buffer.from(bundled)));
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => verifyPackage(bytes, ephemeral.fingerprint), /signature/i);
});

test('SDK rejects incompatible or ambiguous detail declarations before signing', () => {
  const key = generateKeyPair();
  function sign(candidate) {
    return createPackage({ 'manifest.json': JSON.stringify(candidate), 'index.js': script }, key.pem);
  }
  assert.throws(() => sign({ ...manifest, minSdk: 7 }), /detail menu/i);
  assert.throws(() => sign({ ...manifest, detailMenu: { ...manifest.detailMenu, version: 2 } }), /detail menu/i);
  assert.throws(() => sign({ ...manifest, detailMenu: { ...manifest.detailMenu, packageUpdateIn: 'update-catalog' } }), /detail menu/i);
  for (const initialCatalogAction of ['missing', 'advanced']) {
    assert.throws(() => sign({ ...manifest, detailMenu: { ...manifest.detailMenu, initialCatalogAction } }), /detail menu/i);
  }
  const [settings, action] = manifest.detailMenu.items;
  for (const items of [[settings, { ...action, value: undefined }], [settings, { ...action, managementOnly: true }],
    [{ ...settings, managementOnly: 'true' }, action]]) {
    assert.throws(() => sign({ ...manifest, detailMenu: { ...manifest.detailMenu, items } }), /detail menu/i);
  }
});
