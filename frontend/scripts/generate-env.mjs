import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const envPath = resolve(root, '.env');

if (existsSync(envPath)) {
  loadEnvFile(envPath);
}

const appName = process.env.APP_NAME?.trim() || 'Gdańsk na dziś';

const outputDir = resolve(root, 'src/environments');
const outputFile = resolve(outputDir, 'app-name.generated.ts');

mkdirSync(outputDir, { recursive: true });

writeFileSync(
  outputFile,
  `export const appName = ${JSON.stringify(appName)};\n`,
  'utf8'
);

console.log(`[ENV] APP_NAME: ${appName}`);