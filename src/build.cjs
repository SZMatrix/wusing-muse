'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createPackage, verifyPackage, developmentVersion, releaseVersion } = require('@wusing-ktv/song-source-sdk');
const release = require('../release.json');

function primaryAddress(value, allowHttp = false) {
  if (value == null) return null;
  const invalid = `The media resolver must be an ${allowHttp ? 'HTTP or HTTPS' : 'HTTPS'} URL without credentials, query or fragment`;
  if (typeof value !== 'string' || !/^https?:\/\/[^/@]+(?:\/|$)/i.test(value) || /[\\\s?#]/.test(value)) throw new Error(invalid);
  try {
    const url = new URL(value);
    if ((allowHttp || url.protocol === 'https:') && !url.username && !url.password && url.href.length <= 1900) return url.href;
  } catch {
    throw new Error(invalid);
  }
  throw new Error(invalid);
}

function bundleScript(script, constants, primaryResolver, protocolPrimary, vocalLayouts = require('./vocal-layouts.json')) {
  if (primaryResolver != null && protocolPrimary != null) throw new Error('Choose only one primary media service');
  const direct = primaryAddress(protocolPrimary, true)?.replace(/\/+$/, '') ?? null;
  return script + '\nlegacyMuse = ' + JSON.stringify(constants) + ';\nprimaryResolver = ' + JSON.stringify(primaryAddress(primaryResolver)) +
    ';\nprotocolPrimary = ' + JSON.stringify(direct) + ';\nconfirmedVocalLayouts = ' + JSON.stringify(vocalLayouts) + ';\n';
}

function build(privateKey, output, version, primaryResolver, protocolPrimary, constants, expectedFingerprint) {
  const manifest = { ...require('./manifest.json'), ...version };
  const bundle = createPackage({
    'manifest.json': JSON.stringify(manifest),
    'index.js': bundleScript(fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8'), constants, primaryResolver, protocolPrimary),
  }, privateKey);
  const verified = verifyPackage(bundle, expectedFingerprint);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, bundle, { flag: 'wx' });
  console.log(`Signed ${verified.manifest.id} ${version.versionName || 'development'} ${version.buildCommit || 'release'}: ${verified.fingerprint}`);
}

function run() {
  const formal = process.argv[2] === '--require-primary';
  const [key, output, tag, ...extra] = process.argv.slice(formal || process.argv[2] === '--fixture' ? 3 : 2);
  if (!key || !output || extra.length || (!formal && tag !== undefined)) {
    throw new Error('Usage: build <QA.pem> <output.ktvsp> | build:release <publisher.pem> <directory> <vX.Y.Z>');
  }
  const protocolPrimary = formal ? release.protocolPrimary : null;
  if (formal && !protocolPrimary) throw new Error('Missing protocolPrimary in release.json');
  const version = formal ? releaseVersion(tag) : developmentVersion(path.join(__dirname, '..'));
  build(fs.readFileSync(key), formal ? path.join(output, 'muse.ktvsp') : output, version, null, protocolPrimary,
    formal ? require('./legacy-constants.cjs') : null, formal ? release.fingerprint : undefined);
}

if (require.main === module) {
  try { run(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { build, bundleScript };
