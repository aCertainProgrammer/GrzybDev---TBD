import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const workspace = JSON.parse(read('../angular.json'));
const serve = workspace.projects['gdansk-na-dzis'].architect.serve;
const proxy = JSON.parse(read(`../${serve.options.proxyConfig}`));
const environment = read('../src/environments/environment.ts');
const apiUrl = environment.match(/\bapiUrl:\s*(['"])(.*?)\1/)?.[2];

test('angular.json points its dev server at the checked-in proxy configuration', () => {
  assert.equal(serve.builder, '@angular-devkit/build-angular:dev-server');
  assert.equal(serve.options.proxyConfig, 'src/proxy.conf.json');
  assert.equal(serve.options.buildTarget, 'gdansk-na-dzis:build');
  assert.ok(proxy['/api/**']);
});
test('frontend defaults to real API with a same-origin URL', () => {
  assert.equal(apiUrl, '/api');
  assert.match(environment, /\buseMockData:\s*false\b/);
  assert.doesNotMatch(environment, /localhost:8000/);
});
test('proxy targets the backend IPv4 interface and default port', () => {
  const target = new URL(proxy['/api/**'].target);
  const backend = read('../../server/.env.example');
  const port = backend.match(/^API_PORT=(\d+)$/m)?.[1];
  const host = backend.match(/^API_HOST=(.+)$/m)?.[1];
  assert.equal(target.protocol, 'http:');
  assert.equal(target.hostname, host);
  assert.equal(target.port, port);
  assert.equal(target.hostname, '127.0.0.1');
  assert.equal(proxy['/api/**'].changeOrigin, true);
});
test('/api prefix is preserved: the only backend route is /api/plan', () => {
  assert.equal(proxy['/api/**'].pathRewrite, undefined);
  assert.equal(proxy['/api/**'].rewrite, undefined);
  assert.equal(`${apiUrl}/plan`, '/api/plan');
  assert.match(read('../../server/scripts/server.mjs'), /path !== '\/api\/plan'/);
  assert.match(read('../src/app/services/api.service.ts'), /`\$\{baseUrl\}\/plan`/);
});
test('existing API adapter and voice client use the shared API path', () => {
  assert.match(read('../src/app/services/api.service.ts'), /adaptPlanResponse\(response\)/);
  assert.match(read('../src/app/services/elevenlabs.service.ts'), /this\.store\.generate\(request\)/);
  assert.match(read('../src/app/services/plan-store.service.ts'), /this\.api\.generate\(snapshot, nearby\)/);
});
test('npm start and build generate environment files before Angular starts', () => {
  const { scripts } = JSON.parse(read('../package.json'));
  assert.equal(scripts.prestart, 'npm run generate:env');
  assert.equal(scripts.prebuild, 'npm run generate:env');
});
test('missing voice ID is checked before requesting microphone access', () => {
  const voice = read('../src/app/services/elevenlabs.service.ts');
  const guard = voice.indexOf('if (!environment.elevenLabsAgentId.trim())');
  assert.ok(guard >= 0 && guard < voice.indexOf('getUserMedia'));
});
test('example backend environment points to the existing scraper feed', () => {
  const backend = read('../../server/.env.example');
  assert.match(backend, /^EVENTS_FILE=\.\.\/scraper\/data\/events\.json$/m);
  const events = JSON.parse(read('../../scraper/data/events.json'));
  assert.ok(Array.isArray(events));
});
