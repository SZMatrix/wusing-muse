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

function referencePrimary(source) {
  const config = /\bvar\s+CONFIG\s*=\s*\{([\s\S]*?)\n\s*\};/.exec(source);
  const first = config && /^\s*HOSTS\s*:\s*\[\s*(['"])([^'"\\\s]+)\1\s*[,\]]/m.exec(config[1]);
  if (!first) throw new Error('Missing literal primary in CONFIG.HOSTS');
  return primaryAddress(first[2], true).replace(/\/+$/, '');
}

function bundleScript(script, constants, primaryResolver, referenceScript, vocalLayouts = require('./vocal-layouts.json')) {
  if (primaryResolver != null && referenceScript != null) throw new Error('Choose only one primary media service');
  const direct = referenceScript == null ? null : referencePrimary(referenceScript);
  return script + '\nlegacyMuse = ' + JSON.stringify(constants) + ';\nprimaryResolver = ' + JSON.stringify(primaryAddress(primaryResolver)) +
    ';\nprotocolPrimary = ' + JSON.stringify(direct) + ';\nconfirmedVocalLayouts = ' + JSON.stringify(vocalLayouts) + ';\n';
}

function build(privateKey, output, version, primaryResolver, referenceScript, constants, expectedFingerprint) {
  const manifest = { ...require('./manifest.json'), ...version };
  const bundle = createPackage({
    'manifest.json': JSON.stringify(manifest),
    'index.js': bundleScript(fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8'), constants, primaryResolver, referenceScript),
  }, privateKey);
  const verified = verifyPackage(bundle, expectedFingerprint);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, bundle, { flag: 'wx' });
  console.log(`Signed ${verified.manifest.id} ${version.versionName || 'development'} ${version.buildCommit || 'release'}: ${verified.fingerprint}`);
}

function run() {
  const referencePath = process.env.WUSING_MUSE_REFERENCE_JS;
  if (process.argv[2] === '--check-reference') {
    if (!referencePath || process.argv.length !== 3) throw new Error('Set WUSING_MUSE_REFERENCE_JS before checking the reference primary');
    const primary = referencePrimary(fs.readFileSync(referencePath, 'utf8'));
    console.log(`Reference primary URL is valid (${new URL(primary).protocol.slice(0, -1).toUpperCase()}). No network request or signing performed.`);
    return;
  }
  const requirePrimary = process.argv[2] === '--require-primary';
  const fixture = process.argv[2] === '--fixture';
  const [key, output, tag, ...extra] = process.argv.slice(requirePrimary || fixture ? 3 : 2);
  if (!key || !output || extra.length || (!requirePrimary && tag !== undefined)) {
    throw new Error('Usage: build <QA.pem> <output.ktvsp> | build:release <publisher.pem> <directory> <vX.Y.Z>');
  }
  const primaryResolver = fixture ? undefined : process.env.WUSING_MUSE_RESOLVER_URL;
  if (requirePrimary && !primaryResolver && !referencePath) throw new Error('Set WUSING_MUSE_REFERENCE_JS or WUSING_MUSE_RESOLVER_URL before signing a zero-configuration release');
  const version = requirePrimary ? releaseVersion(tag) : developmentVersion(path.join(__dirname, '..'));
  build(fs.readFileSync(key), requirePrimary ? path.join(output, 'muse.ktvsp') : output, version, primaryResolver,
    !fixture && referencePath ? fs.readFileSync(referencePath, 'utf8') : null,
    fixture ? null : require('./legacy-constants.json'), requirePrimary ? release.fingerprint : undefined);
}

if (require.main === module) {
  try { run(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { build, bundleScript, referencePrimary };
