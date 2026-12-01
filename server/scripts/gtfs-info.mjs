import { open } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';

// Read only small metadata files; never unzip paths supplied by the feed.
export async function gtfsInfo(path) {
  const file = await open(path, 'r');
  try {
    const size = (await file.stat()).size;
    const read = async (position, length) => {
      if (position < 0 || length < 0 || position + length > size) throw new Error('Invalid ZIP offsets');
      const buf = Buffer.alloc(length); const result = await file.read(buf, 0, length, position);
      if (result.bytesRead !== length) throw new Error('Truncated ZIP'); return buf;
    };
    const tail = await read(Math.max(0, size - 65557), Math.min(size, 65557));
    let eocd = tail.length - 22;
    while (eocd >= 0 && (tail.readUInt32LE(eocd) !== 0x06054b50 || eocd + 22 + tail.readUInt16LE(eocd + 20) !== tail.length)) eocd--;
    if (eocd < 0) throw new Error('ZIP central directory not found');
    const count = tail.readUInt16LE(eocd + 10), offset = tail.readUInt32LE(eocd + 16), bytes = tail.readUInt32LE(eocd + 12);
    if (count === 0xffff || offset === 0xffffffff || bytes > 10_000_000) throw new Error('ZIP64 or oversized ZIP directory is not supported');
    const directory = await read(offset, bytes), entries = new Map();
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      if (cursor + 46 > directory.length || directory.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Bad ZIP directory entry');
      const nameLen = directory.readUInt16LE(cursor + 28), extra = directory.readUInt16LE(cursor + 30), comment = directory.readUInt16LE(cursor + 32);
      const name = directory.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      entries.set(name, { method: directory.readUInt16LE(cursor + 10), compressed: directory.readUInt32LE(cursor + 20),
        uncompressed: directory.readUInt32LE(cursor + 24), offset: directory.readUInt32LE(cursor + 42), flags: directory.readUInt16LE(cursor + 8) });
      cursor += 46 + nameLen + extra + comment;
    }
    for (const required of ['agency.txt', 'stops.txt', 'routes.txt', 'trips.txt', 'stop_times.txt']) if (!entries.has(required)) throw new Error(`GTFS missing ${required}`);
    if (!entries.has('calendar.txt') && !entries.has('calendar_dates.txt')) throw new Error('GTFS has no service calendar');
    async function contents(name) {
      const item = entries.get(name); if (!item) return '';
      if (item.uncompressed > 25_000_000 || item.compressed > 25_000_000 || item.flags & 1) throw new Error(`Unsafe GTFS metadata: ${name}`);
      const local = await read(item.offset, 30);
      if (local.readUInt32LE(0) !== 0x04034b50) throw new Error('Bad ZIP local header');
      const body = await read(item.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28), item.compressed);
      const decoded = item.method === 0 ? body : item.method === 8 ? inflateRawSync(body, { maxOutputLength: 25_000_000 }) : null;
      if (!decoded || decoded.length !== item.uncompressed) throw new Error(`Unsupported or corrupt ZIP metadata: ${name}`);
      return decoded.toString('utf8').replace(/^\uFEFF/, '');
    }
    const calendar = parseCsv(await contents('calendar.txt'));
    const dates = parseCsv(await contents('calendar_dates.txt'));
    const agencies = parseCsv(await contents('agency.txt'));
    const starts = calendar.map(x => x.start_date).filter(Boolean);
    const ends = calendar.map(x => x.end_date).filter(Boolean);
    for (const row of dates) if (row.exception_type === '1') { starts.push(row.date); ends.push(row.date); }
    const valid = x => /^\d{8}$/.test(x);
    return { files: [...entries.keys()], service_start: starts.filter(valid).sort()[0] ?? null,
      service_end: ends.filter(valid).sort().at(-1) ?? null,
      agencies: agencies.map(a => ({ id_in_feed: a.agency_id ?? null, name: a.agency_name ?? null, url: a.agency_url ?? null })) };
  } finally { await file.close(); }
}
export function parseCsv(value) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '"') {
      if (quoted && value[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted;
    } else if (c === ',' && !quoted) { row.push(field); field = ''; }
    else if (c === '\n' && !quoted) { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (quoted) throw new Error('Unclosed CSV quote');
  if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  const headers = rows.shift() ?? [];
  return rows.filter(r => r.some(Boolean)).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}
