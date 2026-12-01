import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gtfsInfo,parseCsv } from '../scripts/gtfs-info.mjs';
test('GTFS metadata: reads ZIP and calendars without extracting arbitrary paths',async()=>{
  const info=await gtfsInfo(new URL('./fixtures/metadata.synthetic.gtfs.zip',import.meta.url));
  assert.equal(info.service_start,'20261201');assert.equal(info.service_end,'20270101');
  assert.equal(info.agencies[0].name,'TEST, Synthetic Agency');assert.ok(info.files.includes('stop_times.txt'));
});
test('GTFS CSV: quotes, escaped quotes, CRLF and embedded newline',()=>{
  const value='a,b\r\n"hello, world","test ""quote"""\r\n"two\nlines",ok\r\n';
  assert.deepEqual(parseCsv(value),[{a:'hello, world',b:'test "quote"'},{a:'two\nlines',b:'ok'}]);
  assert.throws(()=>parseCsv('a\n"bad'),/Unclosed/);
});
test('GTFS metadata: rejects a non-ZIP file rather than accepting an HTTP error page',async()=>{
  await assert.rejects(gtfsInfo(new URL('../examples/events.json',import.meta.url)),/ZIP/);
});
