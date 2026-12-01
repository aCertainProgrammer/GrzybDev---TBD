import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(__dirname, '../.env'),
});

const agentId = process.env.AGENT_ID?.trim();

if (!agentId) {
  throw new Error('Missing AGENT_ID in .env');
}

const environment = {
  appName: 'Gdańsk na dziś',
  apiUrl: 'http://localhost:8000',
  useMockData: true,
  elevenLabsAgentId: agentId,
};

const directory = path.resolve(
  __dirname,
  '../src/environments'
);

fs.mkdirSync(directory, { recursive: true });

fs.writeFileSync(
  path.join(directory, 'environment.ts'),
  `export const environment = ${JSON.stringify(environment, null, 2)};\n`
);

console.log('Environment generated successfully.');