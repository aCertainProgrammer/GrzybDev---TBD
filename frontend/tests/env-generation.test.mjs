import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateEnvironment } from '../scripts/generate-env.mjs';

function project(t, env) {
  const root = mkdtempSync(join(tmpdir(), 'frontend-env-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (env !== undefined) writeFileSync(join(root, '.env'), env);
  return root;
}
function setting(root, file, name) {
  const source = readFileSync(join(root, 'src/environments', file), 'utf8');
  const match = source.match(new RegExp(`^export const ${name}: string = (.*);$`, 'm'));
  assert.ok(match, `${name} must be a named string export`);
  return JSON.parse(match[1]);
}
const agent = root => setting(root, 'agent.generated.ts', 'AGENT_ID');
const appName = root => setting(root, 'app-name.generated.ts', 'APP_NAME');

test('no .env or agent ID: planner can still start', t => {
  const root = project(t);
  assert.deepEqual(generateEnvironment({ root, variables: {} }), { voiceEnabled: false });
  assert.equal(agent(root), '');
  assert.equal(appName(root), 'Gda\u0144sk na dzi\u015b');
});
test('reads public settings with spaces and quoted values', t => {
  const root = project(t, 'AGENT_ID = agent_public_test\nAPP_NAME="My planner"\n');
  assert.deepEqual(generateEnvironment({ root, variables: {} }), { voiceEnabled: true });
  assert.equal(agent(root), 'agent_public_test');
  assert.equal(appName(root), 'My planner');
});
test('process variables override file values', t => {
  const root = project(t, 'AGENT_ID=agent_file\nAPP_NAME="File name"\n');
  generateEnvironment({ root, variables: { AGENT_ID: ' agent_shell ', APP_NAME: 'Shell name' } });
  assert.equal(agent(root), 'agent_shell');
  assert.equal(appName(root), 'Shell name');
});
test('explicitly empty ID overrides a file ID and disables voice', t => {
  const root = project(t, 'AGENT_ID=agent_file\nAPP_NAME=" "\n');
  assert.equal(generateEnvironment({ root, variables: { AGENT_ID: '' } }).voiceEnabled, false);
  assert.equal(agent(root), '');
  assert.equal(appName(root), 'Gda\u0144sk na dzi\u015b');
});
test('API keys and backend settings are not emitted into frontend files', t => {
  const root = project(t, 'AGENT_ID=public_id\nELEVENLABS_API_KEY=secret_value\nOTP_URL=private_address\n');
  generateEnvironment({ root, variables: { ANOTHER_SECRET: 'another_private_value' } });
  const dir = join(root, 'src/environments');
  assert.deepEqual(readdirSync(dir).sort(), ['agent.generated.ts', 'app-name.generated.ts']);
  const contents = readdirSync(dir).map(name => readFileSync(join(dir, name), 'utf8')).join('\n');
  assert.doesNotMatch(contents, /secret_value|private_address|another_private_value/);
});
test('quotes and newlines are safely serialized as strings', t => {
  const root = project(t);
  const name = 'Name "quoted"\nsecond line';
  generateEnvironment({ root, variables: { AGENT_ID: 'public_test', APP_NAME: name } });
  assert.equal(appName(root), name);
});
test('unchanged settings do not rewrite generated files', t => {
  const root = project(t);
  generateEnvironment({ root, variables: {} });
  const file = join(root, 'src/environments/agent.generated.ts');
  const before = new Date('2020-01-01T00:00:00Z');
  utimesSync(file, before, before);
  generateEnvironment({ root, variables: {} });
  assert.equal(statSync(file).mtimeMs, before.getTime());
});
test('real file errors are not mistaken for an absent .env', t => {
  const root = project(t);
  mkdirSync(join(root, '.env'));
  assert.throws(() => generateEnvironment({ root, variables: {} }));
});
