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

const directory = path.resolve(
  __dirname,
  '../src/environments'
);

fs.mkdirSync(directory, { recursive: true });

fs.writeFileSync(
  path.join(directory, 'agent.generated.ts'),
  `export const AGENT_ID = ${JSON.stringify(agentId)};\n`
);

console.log('Agent configuration generated successfully.');