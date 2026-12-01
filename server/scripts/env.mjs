import { readFile } from 'node:fs/promises';
/** Load simple KEY=value entries without overriding process environment. No eval. */
export async function loadEnv(path = new URL('../.env', import.meta.url)) {
  try {
    const data = await readFile(path, 'utf8');
    for (const line of data.split(/\r?\n/)) {
      const match = /^\s*([A-Z_][A-Z_0-9]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match) continue;
      let value = match[2];
      if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
