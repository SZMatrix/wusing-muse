'use strict';

var legacyMuse = null;
var primaryResolver = null;
var protocolPrimary = null;
var catalogBase = 'https://mconn.cherryonline.cn/mls-api/v1/';
var catalogPublicKey = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAucL0oFErd7REM6TSNa3EZdN1YaOs4J1eCybLPyoQ9ru3q1HU67agC9FzhrCG/RvAQUya5iPmQ8Caed05vqcCVcyJChmkSOGQ7DVShe2rGuTMNlpoRV6UzfcraaVS++7m2K/+kSZJ8OAhhhVuqPruMjsFYpdtstAwvyZT28b+eENwzpp9UHqsooZc7FZ0H8kTbs6XMkw4nIWo+4HoPAhNLEY+xdHvwY6drF/3WDTvsaoMrs73TVQCEEHzZNIz2H/is9VLMnIyOfnfcJi9br78Fj2xHzxu3sAySBOTVLmUMxqYh/g1ox5OXGcW93HJkQLkBi42tFAEkWYlYyl93+jbbQIDAQAB';
var protectedMarkers = ['THUNDERCRYP3', 'HHCMUSECRYP1', 'HHCMUSECRYP2'];
var catalogDefaults = { ip: '172.16.32.15', subnetMask: '255.255.255.0', channel: 'common', mode: 'ott', fileType: 214 };
var mediaDefaults = { ver: '2.0', vn: '4.1.3.03281430', resolution: '720', h265: '0', ls: '1' };

var catalogMapping = {
  songs: { table: 'songs', columns: {
    id: 'id', title: 'name', deleted: 'deleted_at', singer: 'singer', language: 'lang', mediaRef: 'filename',
    initials: 'name_cap', pinyin: 'name_full', album: ['album', 'album_name'],
    duration: ['duration', 'duration_seconds'], accomp: 'accomp', score: 'hot_score'
  } },
  singers: { table: 'singers', columns: {
    id: 'id', name: 'name', deleted: 'deleted_at', area: 'area', type: 'type', score: 'hot_score'
  } },
  singerTracks: { table: 'song_singer_relations', columns: { singerId: 'singer_id', trackId: 'song_id' } },
  topChart: { id: 'hot', title: 'Muse 热歌榜', limit: 100, hot: true },
  ignoreBracketedTitle: true
};

var confirmedVocalLayouts = {};

function vocalLayout(trackId, accomp) {
  var confirmed = Object.prototype.hasOwnProperty.call(confirmedVocalLayouts, trackId) ? confirmedVocalLayouts[trackId] : null;
  var layout = { fallbackTracks: { original: 0, accompaniment: 1 } };
  if (accomp === 1) layout.channels = { original: 'right', accompaniment: 'left' };
  if (accomp === 2) layout.channels = { original: 'left', accompaniment: 'right' };
  if (confirmed && confirmed.tracks) layout.tracks = confirmed.tracks;
  if (confirmed && confirmed.channels) layout.channels = confirmed.channels;
  return layout;
}

function requireValue(condition, message) { if (!condition) throw new Error(message); }
function https(value) {
  requireValue(typeof value === 'string' && value.length <= 2048 &&
    /^https:\/\/[A-Za-z0-9.\-\[\]:]+(?:[/?][^\s#]*)?$/i.test(value) && value.indexOf('\\') < 0, '请输入有效的 HTTPS 地址');
  return value;
}
function text(value, limit) {
  requireValue(typeof value === 'string' && value.trim() !== '' && value.length <= limit, '授权配置无效');
  return value;
}
function validSession(value) { return typeof value === 'string' && /^[\x21-\x7e]{1,2000}$/.test(value) && !/[;,]/.test(value); }

function mediaFrom(input) {
  var endpoint = https(input.endpoint).replace(/\/+$/, '');
  requireValue(endpoint.indexOf('?') < 0, '媒体服务地址不能含查询参数');
  var media = { endpoint: endpoint };
  ['appId', 'appKey', 'sdkKey', 'serial'].forEach(function (key) {
    media[key] = text(input[key], 256);
  });
  media.mac = input.mac == null ? media.serial : text(input.mac, 256);
  media.ver = input.ver == null ? mediaDefaults.ver : text(input.ver, 256);
  media.vn = input.vn == null ? mediaDefaults.vn : text(input.vn, 256);
  return media;
}

function profileFrom(raw) {
  var input = JSON.parse(raw);
  requireValue(input && typeof input === 'object' && !Array.isArray(input), '授权配置无效');
  var profile = {};
  if (input.catalogSession != null) {
    requireValue(validSession(input.catalogSession), '曲库同步会话无效');
    profile.catalogSession = input.catalogSession;
  }
  if (input.catalogDevice != null) {
    var ip = input.catalogDevice.ip == null ? catalogDefaults.ip : text(input.catalogDevice.ip, 15);
    profile.catalogDevice = { id: text(input.catalogDevice.id, 120), ip: ip };
    requireValue(/^[0-9A-Za-z:_-]+$/.test(profile.catalogDevice.id) && /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/.test(ip) &&
      ip.split('.').every(function (octet) { return Number(octet) <= 255; }),
      '曲库设备配置无效');
  }
  if (input.media != null) profile.media = mediaFrom(input.media);
  if (input.mediaFallback != null) {
    profile.mediaFallback = mediaFrom(input.mediaFallback);
    requireValue(profile.media && profile.media.endpoint !== profile.mediaFallback.endpoint, '备用媒体服务必须与主服务不同');
  }
  if (input.streamKeys != null) {
    profile.streamKeys = {};
    protectedMarkers.forEach(function (marker) {
      var keys = input.streamKeys[marker];
      if (keys == null) return;
      requireValue(Array.isArray(keys) && keys.length === 16 && keys.every(function (key) {
        return typeof key === 'string' && /^(?:[0-9a-f]{32}|[0-9a-f]{48}|[0-9a-f]{64})$/i.test(key);
      }), '流媒体转换授权无效');
      profile.streamKeys[marker] = keys;
    });
    requireValue(Object.keys(profile.streamKeys).length > 0, '流媒体转换授权无效');
  }
  requireValue(profile.catalogSession || profile.catalogDevice || profile.media || profile.streamKeys, '配置未提供授权');
  return profile;
}

function profile(api) { var saved = api.get('profile'); return saved ? profileFrom(saved) : {}; }
function request(api, spec, allowHttp, takeRetry) {
  spec.httpsOnly = !allowHttp;
  spec.followRedirects = false;
  if (takeRetry) spec.reportTransientErrors = true;
  var encoded = JSON.stringify(spec);
  var response = JSON.parse(api.request(encoded));
  if (takeRetry && response.status === 0 && response.transientError === true) {
    if (takeRetry()) response = JSON.parse(api.request(encoded));
    requireValue(response.status !== 0 || response.transientError !== true, 'Muse 主服务网络超时或连接中断');
  }
  requireValue(response.status >= 200 && response.status <= 299, '服务拒绝请求或授权已失效');
  return response;
}
function post(api, path, data, session) {
  var spec = { url: (legacyMuse ? legacyMuse.catalog.base : catalogBase) + path, method: 'POST', body: JSON.stringify(data) };
  if (session) spec.headers = { Cookie: 'muse-portal-connector=' + session };
  return request(api, spec);
}
function loginCatalog(api, device) {
  requireValue(device, '请先导入曲库会话或授权设备配置');
  var catalog = legacyMuse ? legacyMuse.catalog : catalogDefaults;
  var encrypted = api.rsaEncrypt(legacyMuse ? catalog.publicKey : catalogPublicKey, JSON.stringify({ device_id: device.id }));
  var reply = post(api, 'login', { encrypted_data: encrypted, ip: device.ip, dns: '', router: '',
    subnet_mask: catalogDefaults.subnetMask, channel: catalog.channel, mode: catalog.mode });
  var prefix = 'muse-portal-connector=';
  var cookies = Array.isArray(reply.setCookie) ? reply.setCookie : [];
  var cookie = cookies.map(function (entry) { return entry.split(';')[0].trim(); })
    .filter(function (entry) { return entry.indexOf(prefix) === 0; })[0];
  var session = cookie && cookie.slice(prefix.length);
  requireValue(validSession(session), '设备未获授权同步');
  return session;
}
function syncCatalog(api, auth) {
  var builtIn = legacyMuse && legacyMuse.catalog;
  var device = auth.catalogDevice || (builtIn && { id: builtIn.deviceId, ip: builtIn.ip });
  var session = auth.catalogSession || loginCatalog(api, device);
  var body = JSON.parse(post(api, 'sqlite/sync', { last_sync_at: 0, music_file_type: (builtIn || catalogDefaults).fileType }, session).body);
  var entry = body.files && body.files[0];
  requireValue(entry && typeof entry.md5 === 'string' && /^[0-9a-f]{32}$/i.test(entry.md5), '没有可同步的有效曲库');
  var version = ['date', 'day', 'db_vc'].map(function (key) { return entry[key]; }).filter(function (value) {
    return value != null && String(value).trim() && String(value) !== '0' && String(value) !== 'null';
  })[0];
  requireValue(version !== undefined && String(version).length <= 120, '服务没有提供曲库版本');
  var hash = entry.md5.toLowerCase();
  var address = https(entry.url);
  var stamp = version + ':' + hash;
  var current = JSON.parse(api.catalogInfo());
  if (current.songs > 0 && current.stamp === stamp) return { status: 'unchanged', message: '曲库已是最新 · ' + current.songs + ' 首' };
  var count = api.importCatalog(JSON.stringify({ url: address, md5: hash, stamp: stamp, mapping: catalogMapping }));
  return { status: 'updated', message: '曲库已同步 · ' + count + ' 首' };
}
function operationFailed() {
  return { status: 'failed', message: '操作失败，原设置和曲库已保留。请核对授权、文件和网络后重试。' };
}
function menuAction(input, api) {
  if (input.action !== 'sync') return { status: 'failed', message: '不支持该操作' };
  try {
    var auth = profile(api);
    if (!auth.catalogSession && !auth.catalogDevice && !legacyMuse) {
      return { status: 'failed', message: '请先导入曲库会话或授权设备配置' };
    }
    return syncCatalog(api, auth);
  } catch (ignored) {
    return operationFailed();
  }
}

function query(api, request) { return JSON.parse(api.queryCatalog(JSON.stringify(request))); }
function extension(track) {
  var suffix = (track.mediaRef || '').split('.').pop().toLowerCase();
  return /^(mp4|mp3|m4a|mkv|ts|wav|webm|avi|flv|mpg|mpeg|mov)$/.test(suffix) ? suffix : 'mp4';
}
function songPage(api, spec) {
  var page = query(api, spec);
  page.songs.forEach(function (song) {
    song.extension = extension(song);
    song.vocalLayout = vocalLayout(song.trackId, song.accomp);
    delete song.mediaRef;
  });
  return page;
}
function search(input, api) {
  var spec = { collection: 'songs', offset: input.offset, limit: input.limit };
  var term = (input.text || '').trim();
  if (input.language && input.language !== '全部') spec.language = input.language;
  if (term) {
    if (input.exactTitle === true && !input.singerOnly) spec.titleEquals = term;
    else {
      spec.text = term;
      spec.fields = input.singerOnly ? ['singer', 'singerPinyin'] : ['title', 'matchingTitle', 'singer', 'singerPinyin', 'initials', 'pinyin', 'mediaRef'];
      if (input.singerOnly) spec.rankSinger = true;
      if (input.includeSingerPinyin || input.singerOnly) spec.linkedSingerFields = ['name', 'initials', 'pinyin'];
      if (input.exactTitle === false && !input.singerOnly) spec.titleNotEquals = term;
    }
  }
  return songPage(api, spec);
}
function singers(input, api) {
  var spec = { collection: 'singers', offset: input.offset, limit: input.limit };
  if (input.query && input.query.trim()) { spec.text = input.query.trim(); spec.fields = ['name', 'initials', 'pinyin']; }
  if (input.type && input.type !== '全部') spec.type = input.type;
  if (input.area && input.area !== '全部') spec.areas = [input.area];
  return query(api, spec);
}
function singerSongs(input, api) {
  return input.singerId ? songPage(api, { collection: 'songs', singerId: input.singerId, offset: input.offset, limit: input.limit }) :
    { songs: [], total: 0 };
}
function charts(input, api) { return query(api, { collection: 'charts' }); }
function chartSongs(input, api) {
  return songPage(api, { collection: 'songs', chartId: input.chartId, offset: input.offset, limit: input.limit });
}

function form(value) {
  return encodeURIComponent(value).replace(/%20/g, '+').replace(/[!'()~]/g, function (character) {
    return '%' + character.charCodeAt(0).toString(16).toUpperCase();
  });
}
function resolvedMediaUrl(value, number) {
  if (typeof value === 'string' && value.length <= 2048 && /^\d+$/.test(number)) {
    var cdn = /^(https?):\/\/(?:txog\.ktvsky\.com|download\.origjoy\.com)(\/[^?#\s\\]*)(?:\?[^#\s\\]*)?$/i.exec(value);
    if (cdn) {
      var filename = cdn[2].split('/').pop();
      if (cdn[1].toLowerCase() === 'http') {
        if (filename === number + '.ts') return https('https:' + value.slice(5));
      } else if (/^\d+\.ts$/.test(filename)) {
        requireValue(filename === number + '.ts', 'Muse 媒体服务返回了其他曲号的地址');
      }
    }
  }
  return https(value);
}
function cachedMediaToken(api, endpoint) {
  var saved = api.getSession();
  if (!saved || saved.charAt(0) !== '{') return null;
  try {
    var session = JSON.parse(saved);
    if (session.mediaEndpoint === endpoint && typeof session.token === 'string' && /^[\x21-\x7e]{1,512}$/.test(session.token)) return session.token;
  } catch (ignored) { }
  return null;
}
function directReply(body) {
  var start = typeof body === 'string' ? body.indexOf('{') : -1;
  requireValue(start >= 0, 'Muse 主服务未返回 JSON 对象');
  var prefix = body.slice(0, start).trim();
  requireValue(!prefix || /^(?:<br\s*\/?>\s*)?(?:<b>)?(?:PHP\s+)?(?:Deprecated|Warning)(?:<\/b>)?\s*:/i.test(prefix), 'Muse 主服务响应格式无效');
  try { return JSON.parse(body.slice(start)); }
  catch (ignored) { throw new Error('Muse 主服务响应格式无效'); }
}
function getSongUrl(api, media, number, timeoutMs, mode) {
  var direct = mode === 'direct';
  var legacy = mode === 'legacy';
  var allowHttp = legacy || (direct && media.endpoint === protocolPrimary && /^http:\/\//i.test(media.endpoint));
  var retryAvailable = direct;
  function takeRetry() {
    if (!retryAvailable) return false;
    retryAvailable = false;
    return true;
  }
  if (direct) requireValue(/^\d{1,120}$/.test(number), 'Muse 曲库缺少媒体曲号');
  var device = media.mac + '_' + media.serial;
  function clock() { return String(Math.floor(Date.now() / 1000)); }
  function call(path, fields, key) {
    var raw = fields.map(function (pair) { return pair[0] + '=' + pair[1]; }).join('&');
    var query = fields.map(function (pair) {
      var value = form(pair[1]);
      return pair[0] + '=' + (direct && pair[0] === 'token' ? value.replace(/%3D/g, '=') : value);
    }).join('&');
    var spec = { url: media.endpoint + '/' + path + '?' + query + '&sign=' + api.md5(raw + key) };
    if (direct || legacy) spec.headers = { Accept: '*/*' };
    if (timeoutMs) spec.timeoutMs = timeoutMs;
    var transport = request(api, spec, allowHttp, direct ? takeRetry : null);
    if (direct) requireValue(transport.status === 200, 'Muse 主服务拒绝取址');
    var response = direct ? directReply(transport.body) : JSON.parse(transport.body);
    requireValue(response && Number(response.code) === 200, 'Muse 媒体服务拒绝取址');
    return response;
  }
  var cached = direct && cachedMediaToken(api, media.endpoint);
  try {
    var token = cached || text(call('i.php', [['appid', media.appId], ['mac', device], ['sn', media.serial], ['time', clock()],
      ['ver', media.ver], ['vn', media.vn]], media.appKey).token, 512);
    if (direct) requireValue(/^[\x21-\x7e]{1,512}$/.test(token), 'Muse 主服务令牌无效');
    var address = resolvedMediaUrl(call('music/do.php', [['appid', media.appId], ['device', device], ['ish265', mediaDefaults.h265], ['ls', mediaDefaults.ls],
      ['musicno', number], ['resolution', mediaDefaults.resolution], ['sn', media.serial], ['time', clock()], ['token', token]], media.sdkKey).data, number);
    if (direct && !cached) api.setSession(JSON.stringify({ mediaEndpoint: media.endpoint, token: token }));
    return address;
  } catch (error) {
    if (cached) api.setSession(null);
    throw error;
  }
}
function resolveBuiltIn(api, number) {
  var source = legacyMuse.media;
  var media = { appId: source.appId, appKey: source.appKey, sdkKey: source.sdkKey,
    mac: source.serial, serial: source.serial, ver: source.ver, vn: source.vn };
  if (protocolPrimary) {
    media.endpoint = protocolPrimary;
    media.mac = source.mac || source.serial;
    return getSongUrl(api, media, number, Math.min(source.timeoutMs, 4000), 'direct');
  }
  var hosts = source.hosts.slice();
  var saved = api.getSession();
  var preferred = hosts.indexOf(saved);
  if (preferred > 0) hosts.unshift(hosts.splice(preferred, 1)[0]);
  for (var index = 0; index < hosts.length; index++) {
    media.endpoint = hosts[index];
    try {
      var address = getSongUrl(api, media, number, Math.min(source.timeoutMs, 4000), 'legacy');
      if (saved !== media.endpoint) api.setSession(media.endpoint);
      return address;
    } catch (ignored) { }
  }
  throw new Error('无法获取 Muse 歌曲播放地址（所有源均失败）');
}
function resolvePrimary(api, number) {
  requireValue(/^\d{1,120}$/.test(number), 'Muse 曲库缺少媒体曲号');
  var response = JSON.parse(request(api, { url: primaryResolver + '?musicno=' + number }).body);
  requireValue(response && Number(response.code) === 200, 'Muse 主服务未提供该曲目的播放地址');
  return resolvedMediaUrl(response.data, number);
}
function prepare(input, api) {
  var auth = profile(api);
  var trackId = text(input.trackId, 128);
  var address = api.mediaAddress(trackId);
  var track;
  var spec = { collection: 'songs', idEquals: trackId, offset: 0, limit: 1 };
  if (address) {
    try { track = query(api, spec).songs[0]; } catch (unavailableCatalog) { track = null; }
  } else {
    track = query(api, spec).songs[0];
  }
  if (!address) {
    var reference = track && track.mediaRef;
    var number = reference && reference.split('/').pop().replace(/\.ts$/, '').replace(/\.ls$/, '');
    if (number && /^\d+$/.test(number) && number.length <= 120) address = api.mediaAddress('musicno:' + number);
    if (!number || !number.trim()) number = trackId;
  }
  if (!address) {
    requireValue(auth.media || primaryResolver || legacyMuse, '请配置媒体授权或导入备用媒体地址');
    if (!auth.media) address = primaryResolver ? resolvePrimary(api, number) : resolveBuiltIn(api, number);
    else if (auth.mediaFallback) {
      try { address = getSongUrl(api, auth.media, number, 2000); }
      catch (ignored) { address = getSongUrl(api, auth.mediaFallback, number); }
    } else address = getSongUrl(api, auth.media, number);
  }
  var markers = {};
  protectedMarkers.forEach(function (marker) {
    markers[marker] = auth.streamKeys && auth.streamKeys[marker] || legacyMuse && legacyMuse.streamKeys[marker] || [];
  });
  return { url: https(address), offline: true, vocalLayout: vocalLayout(trackId, track && track.accomp),
    rejectMedia: { length: 18248220, prefixSha256: '42fbfb24879424908bc2ec4bcd7e88343887d312fe2004e4f1aba39497c52c5b' },
    transform: { type: 'segmented-aes-ts', markers: markers,
    markerOffset: 500, sizeOffset: 452, modeOffset: 453, intervalOffset: 454, firstOffset: 457, keyOffset: 53 } };
}

function label(text) { return { type: 'label', text: text }; }
function button(event, text, document) {
  var spec = { type: 'button', key: event, text: text, action: event };
  if (document) spec.document = document;
  return spec;
}
function settings(input, api) {
  var auth = profile(api);
  var event = input.event;
  var message = '';
  var outcome = null;
  try {
    if (event === 'profile') {
      var replacement = profileFrom(api.readDocument());
      api.set('profile', JSON.stringify(replacement));
      auth = replacement;
      message = '已保存本插件授权';
    } else if (event === 'clear') {
      api.set('profile', null); auth = {}; message = '已移除服务授权；目录和已保存歌曲不受影响';
    } else if (event === 'import') {
      message = '曲库已导入 · ' + api.importCatalog(JSON.stringify({ mapping: catalogMapping })) + ' 首';
    } else if (event === 'download') {
      message = '曲库已导入 · ' + api.importCatalog(JSON.stringify({ url: https((input.values.url || '').trim()), mapping: catalogMapping })) + ' 首';
    } else if (event === 'addresses') {
      message = '已导入 ' + api.importAddresses() + ' 条备用地址';
    }
    if (event) outcome = message ? { status: 'updated', message: message } : { status: 'failed', message: '不支持该操作' };
  } catch (ignored) {
    outcome = operationFailed();
  }
  var count = JSON.parse(api.catalogInfo()).songs;
  var children = [label('曲库：' + (count ? count + ' 首' : '未导入') + ' · 同步授权：' +
    (auth.catalogSession || auth.catalogDevice ? '已配置' : legacyMuse ? '内置设备' : '未配置') +
    ' · 媒体授权：' + (auth.media ? '已配置' : protocolPrimary ? '原协议主服务' : primaryResolver ? '发布者主服务' : legacyMuse ? '内置服务' : '未配置'))];
  children.push(button('profile', '导入 Muse 服务授权 JSON', 'json'));
  if (auth.catalogSession || auth.catalogDevice || auth.media || auth.streamKeys) children.push(button('clear', '移除服务授权'));
  children.push(button('import', '从文件导入 SQLite / GZIP 曲库', 'sqlite'));
  children.push({ type: 'input', key: 'url', text: 'HTTPS 曲库直链（不会保存）' });
  children.push(button('download', '从 HTTPS 导入曲库'));
  children.push(button('addresses', '导入备用媒体地址 JSON', 'json'));
  var page = { type: 'column', children: children };
  if (outcome) page.actionResult = outcome;
  return page;
}
