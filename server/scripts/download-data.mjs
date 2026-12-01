import { mkdir, readFile, open, rename, rm, copyFile, writeFile, access } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect } from 'node:util';
import { gtfsInfo } from './gtfs-info.mjs';

const dataDir = new URL('../otp/data/', import.meta.url);
const GTFS = 'https://ckan.multimediagdansk.pl/dataset/c24aa637-3619-4dc2-a171-a23eec8f2172/resource/30e783e4-2bec-4a7d-bb22-ee3e3b26ca96/download/gtfsgoogle.zip';
const OSM = 'https://download.geofabrik.de/europe/poland/pomorskie-latest.osm.pbf';

// Keep TLS verification enabled. Prefer the Windows system curl, not a Git alias.
async function curlExecutable() {
  if (process.platform !== 'win32') return 'curl';
  const root = process.env.SystemRoot || process.env.WINDIR;
  if (root) {
    const folders = process.arch === 'ia32' ? ['Sysnative', 'System32'] : ['System32'];
    for (const folder of folders) {
      const executable = join(root, folder, 'curl.exe');
      try { await access(executable); return executable; } catch {}
    }
  }
  return 'curl.exe';
}

export async function fetchFile(url, partial, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(1_200_000) });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`Download failed: HTTP ${response.status}`);
  }
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  return { http_last_modified: response.headers.get('last-modified') };
}

export async function curlFile(url, partial) {
  const executable = await curlExecutable();
  // No shell: paths containing spaces are passed as a single argument.
  const args = [
    '--disable', '--fail', '--location', '--show-error',
    '--proto', '=https', '--proto-redir', '=https',
    '--connect-timeout', '30', '--max-time', '1200',
    '--retry', '2', '--retry-delay', '2', '--retry-max-time', '2400',
    '--output', fileURLToPath(partial), '--url', url,
  ];
  await new Promise((resolvePromise, reject) => {
    const child = spawn(executable, args, { stdio: 'inherit', windowsHide: true, shell: false });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) return resolvePromise();
      const error = new Error(`${executable} failed: exit=${code}, signal=${signal ?? 'none'}. See curl's output above.`);
      error.code = `CURL_${code ?? signal ?? 'UNKNOWN'}`;
      reject(error);
    });
  });
  // curl verifies TLS and downloads the file; do not invent HTTP header values.
  return { http_last_modified: null };
}

export async function validateFile(path, kind) {
  if (!['zip', 'pbf'].includes(kind)) throw new Error(`Unsupported file type: ${kind}`);
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    const valid = kind === 'zip'
      ? bytesRead >= 4 && buffer.readUInt32LE(0) === 0x04034b50
      : buffer.subarray(0, bytesRead).includes(Buffer.from('OSMHeader'));
    if (!valid) throw new Error(`Not a valid ${kind} file (empty, truncated or HTML error page)`);
  } finally { await file.close(); }
  // Structural checks for GTFS; the PBF signature check is not a full OSM parser.
  return kind === 'zip' ? await gtfsInfo(path) : null;
}

export async function downloadAsset(url, name, kind, options = {}) {
  const {
    directory = dataDir,
    method = process.env.DOWNLOAD_METHOD || 'auto',
    platform = process.platform,
    fetchDownload = fetchFile,
    curlDownload = curlFile,
    log = console.log,
  } = options;
  if (!['auto', 'fetch', 'curl'].includes(method)) {
    throw new Error('DOWNLOAD_METHOD must be auto, fetch or curl.');
  }
  if (new URL(url).protocol !== 'https:') throw new Error('Only HTTPS download URLs are accepted.');
  const target = new URL(name, directory);
  const partial = new URL(`${name}.part`, directory);
  const methods = method === 'auto'
    ? (platform === 'win32' ? ['curl', 'fetch'] : ['fetch', 'curl'])
    : [method];
  const failures = [];
  log(`Downloading ${name} from ${url}`);
  await mkdir(directory, { recursive: true });
  let result;
  try {
    for (const transport of methods) {
      await rm(partial, { force: true });
      log(`Download method: ${transport}`);
      try {
        const headers = await (transport === 'curl' ? curlDownload : fetchDownload)(url, partial);
        const metadata = await validateFile(partial, kind);
        result = {
          url, fetched_at: new Date().toISOString(),
          http_last_modified: headers?.http_last_modified ?? null,
          download_method: transport, metadata,
        };
        break;
      } catch (cause) {
        failures.push(new Error(`${transport}: ${name}`, { cause }));
        log(`${transport} failed:\n${inspect(cause, { depth: 8, colors: false })}`);
      }
    }
    if (!result) throw new AggregateError(failures, `Could not download ${name}.`);
    // Replace the previous file only AFTER successful download and validation.
    await rename(partial, target);
    return result;
  } finally {
    await rm(partial, { force: true });
  }
}

export async function main(args = process.argv.slice(2)) {
  const onlyGtfs = args.includes('--gtfs-only');
  await mkdir(dataDir, { recursive: true });
  let previous = {};
  try { previous = JSON.parse(await readFile(new URL('sources.json', dataDir), 'utf8')); } catch {}
  const gtfs = await downloadAsset(GTFS, 'ztm.gtfs.zip', 'zip');
  const osm = onlyGtfs ? previous.osm ?? null : await downloadAsset(OSM, 'pomorskie.osm.pbf', 'pbf');
  if (!onlyGtfs) for (const filename of ['build-config.json', 'router-config.json', 'otp-config.json']) {
    await copyFile(new URL(`../otp/config/${filename}`, import.meta.url), new URL(filename, dataDir));
  }
  await writeFile(new URL('sources.json', dataDir), JSON.stringify({ gtfs, osm }, null, 2));
  console.log('GTFS coverage:', gtfs.metadata.service_start, '-', gtfs.metadata.service_end);
  console.log('Agencies:', JSON.stringify(gtfs.metadata.agencies));
  console.log('Data ready. Build/rebuild the OTP graph before serving. Updating ZIP alone does not update the running graph.');
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch(error => {
    console.error(inspect(error, { depth: 8, colors: false }));
    console.error('Download failed before OTP startup. Docker logs do not diagnose this error.');
    console.error('Do not disable TLS verification. Report the curl error or the Node cause/code above.');
    process.exitCode = 1;
  });
}
