import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { downloadAsset, fetchFile, validateFile } from '../scripts/download-data.mjs';

const fixture = Buffer.from('UEsDBBQAAAAIAHFwgV2sLGB1CgAAAAgAAAAJAAAAc3RvcHMudHh0S8usKCktSuUCAFBLAwQUAAAACABxcIFdrCxgdQoAAAAIAAAACgAAAHJvdXRlcy50eHRLy6woKS1K5QIAUEsDBBQAAAAIAHFwgV2sLGB1CgAAAAgAAAAJAAAAdHJpcHMudHh0S8usKCktSuUCAFBLAwQUAAAACABxcIFdrCxgdQoAAAAIAAAADgAAAHN0b3BfdGltZXMudHh0S8usKCktSuUCAFBLAwQUAAAACABxcIFdmRFmblMAAABjAAAACgAAAGFnZW5jeS50eHRLTE/NS66Mz0zRSYSw8hJzU2Hs0qIcGLMkMze1Kj8vlctQJyS1uEQhLbOipLQoVSejpKSg2EpfP7UiMbcgJ1WvBCip41palF+Qqh+eWFScWM4FAFBLAwQUAAAACABxcIFdX1R9jC4AAAAsAAAAEgAAAGNhbGVuZGFyX2RhdGVzLnR4dCtOLSrLTE6Nz0zRSUksSdVJrUhOLSjJzM+LL6ksSOUy1DEyMDIzNDIw1DHkAgBQSwECFAMUAAAACABxcIFdrCxgdQoAAAAIAAAACQAAAAAAAAAAAAAAgAEAAAAAc3RvcHMudHh0UEsBAhQDFAAAAAgAcXCBXawsYHUKAAAACAAAAAoAAAAAAAAAAAAAAIABMQAAAHJvdXRlcy50eHRQSwECFAMUAAAACABxcIFdrCxgdQoAAAAIAAAACQAAAAAAAAAAAAAAgAFjAAAAdHJpcHMudHh0UEsBAhQDFAAAAAgAcXCBXawsYHUKAAAACAAAAA4AAAAAAAAAAAAAAIABlAAAAHN0b3BfdGltZXMudHh0UEsBAhQDFAAAAAgAcXCBXZkRZm5TAAAAYwAAAAoAAAAAAAAAAAAAAIABygAAAGFnZW5jeS50eHRQSwECFAMUAAAACABxcIFdX1R9jC4AAAAsAAAAEgAAAAAAAAAAAAAAgAFFAQAAY2FsZW5kYXJfZGF0ZXMudHh0UEsFBgAAAAAGAAYAWgEAAKMBAAAAAA==', 'base64');
const url = 'https://example.test/gtfs.zip';
async function context(t) {
  const dir = await mkdtemp(join(tmpdir(), 'planer download test '));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { directory: pathToFileURL(dir + '/'), log: () => {} };
}
const good = async (_, path) => { await writeFile(path, fixture); return { http_last_modified: 'test-date' }; };
const mustNotRun = async () => { throw new Error('Unexpected transport'); };

test('validates and stores a GTFS download with metadata', async t => {
  const options = await context(t);
  const result = await downloadAsset(url, 'ztm.gtfs.zip', 'zip', { ...options, method: 'fetch', fetchDownload: good });
  assert.equal(result.download_method, 'fetch');
  assert.equal(result.http_last_modified, 'test-date');
  assert.equal(result.metadata.service_start, '20261201');
  assert.deepEqual(await readFile(new URL('ztm.gtfs.zip', options.directory)), fixture);
});
test('Windows auto mode tries curl before fetch', async t => {
  const options = await context(t);
  const result = await downloadAsset(url, 'ztm.gtfs.zip', 'zip', {
    ...options, method: 'auto', platform: 'win32', curlDownload: good, fetchDownload: mustNotRun,
  });
  assert.equal(result.download_method, 'curl');
});
test('missing curl falls back to fetch and retains diagnostic cause', async t => {
  const options = await context(t); const messages = [];
  const result = await downloadAsset(url, 'ztm.gtfs.zip', 'zip', {
    ...options, log: text => messages.push(text), method: 'auto', platform: 'win32',
    curlDownload: async () => { throw Object.assign(new Error('spawn curl.exe ENOENT'), { code: 'ENOENT' }); },
    fetchDownload: good,
  });
  assert.equal(result.download_method, 'fetch');
  assert.match(messages.join('\n'), /ENOENT/);
});
test('Linux auto mode falls back from fetch to curl', async t => {
  const options = await context(t);
  const result = await downloadAsset(url, 'ztm.gtfs.zip', 'zip', {
    ...options, method: 'auto', platform: 'linux', fetchDownload: async () => { throw new Error('fetch failed'); }, curlDownload: good,
  });
  assert.equal(result.download_method, 'curl');
});
test('failed download preserves old file, deletes partial, and exposes nested code', async t => {
  const options = await context(t); const messages = [];
  const target = new URL('ztm.gtfs.zip', options.directory);
  await writeFile(target, 'previous-good-file');
  await assert.rejects(downloadAsset(url, 'ztm.gtfs.zip', 'zip', {
    ...options, log: text => messages.push(text), method: 'fetch',
    fetchDownload: async (_, part) => {
      await writeFile(part, 'incomplete');
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('DNS error'), { code: 'ENOTFOUND' }) });
    },
  }), error => error instanceof AggregateError && error.errors[0].cause.cause.code === 'ENOTFOUND');
  assert.equal(await readFile(target, 'utf8'), 'previous-good-file');
  await assert.rejects(access(new URL('ztm.gtfs.zip.part', options.directory)), { code: 'ENOENT' });
  assert.match(messages.join('\n'), /ENOTFOUND/);
});
test('HTML is rejected and does not replace a prior GTFS file', async t => {
  const options = await context(t); const target = new URL('ztm.gtfs.zip', options.directory);
  await writeFile(target, fixture);
  await assert.rejects(downloadAsset(url, 'ztm.gtfs.zip', 'zip', {
    ...options, method: 'curl', curlDownload: async (_, part) => { await writeFile(part, '<html>Error</html>'); },
  }), /Could not download/);
  assert.deepEqual(await readFile(target), fixture);
});
test('empty ZIP is rejected without a buffer out-of-bounds error', async t => {
  const options = await context(t); const file = new URL('empty.zip', options.directory);
  await writeFile(file, '');
  await assert.rejects(validateFile(file, 'zip'), /Not a valid zip/);
});
test('fetch writes streamed bytes and keeps the response last-modified', async t => {
  const options = await context(t); const file = new URL('stream.part', options.directory);
  const result = await fetchFile(url, file, async () => new Response(fixture, { headers: { 'last-modified': 'test-date' } }));
  assert.equal(result.http_last_modified, 'test-date');
  assert.deepEqual(await readFile(file), fixture);
});
test('HTTP errors include the HTTP status', async t => {
  const options = await context(t);
  await assert.rejects(fetchFile(url, new URL('error.part', options.directory), async () => new Response('Error', { status: 503 })), /HTTP 503/);
});
test('PBF validation checks the OSMHeader signature', async t => {
  const options = await context(t); const file = new URL('test.pbf', options.directory);
  await writeFile(file, Buffer.from('\x00\x00\x00\x0d\x0a\x09OSMHeader'));
  assert.equal(await validateFile(file, 'pbf'), null);
  await writeFile(file, '<html>Not a map</html>');
  await assert.rejects(validateFile(file, 'pbf'), /Not a valid pbf/);
});
test('invalid download method is rejected before networking', async t => {
  const options = await context(t);
  await assert.rejects(downloadAsset(url, 'test.zip', 'zip', { ...options, method: 'invalid' }), /DOWNLOAD_METHOD/);
});
test('plain HTTP source URLs are rejected', async t => {
  const options = await context(t);
  await assert.rejects(downloadAsset('http://example.test/file', 'test.zip', 'zip', options), /Only HTTPS/);
});
