import { normalizeTag } from './events.js';
import { parseRequestTime } from './time.js';
import type { ActivityEvent, PlanRequest } from './types.js';

type Context = PlanRequest['user_context'];
type Quote = { cost: ActivityEvent['cost']; minimumPln: number };
const pln = (n: number) => n.toLocaleString('pl-PL', { maximumFractionDigits: 2 }) + ' zł';
const known = (amount: number, detail: string): Quote => ({
  cost: { amount_pln: amount, display: `${pln(amount)} · ${detail}` }, minimumPln: amount,
});

// https://escapetime.pl/cennik — posted chart, checked 2026-12-02.
// Fixed room rates cover the team, not each participant.
const rooms = [
  { names: ['upiorny dwor', 'steampunk', 'legenda siedmiu pierscieni', 'krysztal przekletych',
    'expecto patronum', 'sectum sempra'], dayRates: [320, 350] },
  { names: ['pachnidlo'], dayRates: [250, 270] },
  { names: ['elfie psoty'], dayRates: [200, 250] },
  { names: ['ale cyrk'], sizeRates: [160, 180, 200, 220] },
  { names: ['sala przesluchan'], sizeRates: [140, 160, 180, 200] },
];
function escapePrice(labels: string, weekday: number, size?: number): Quote | null {
  const matches = rooms.filter(row => row.names.some(name => labels.includes(' ' + name + ' ')));
  if (matches.length !== 1 || (size !== undefined && (size < 2 || size > 6))) return null;
  const room = matches[0]!;
  if (room.dayRates) {
    const weekend = weekday === 0 || weekday >= 5;
    const rate = room.dayRates[Number(weekend)]! + (size === 6 ? 40 : 0);
    const group = size === undefined ? '2–5 osób, szósta osoba +40 zł' : `${size} os.`;
    return known(rate, `Escape Time, za pokój (${group}), ${weekend ? 'pt.–niedz.' : 'pon.–czw.'}`);
  }
  const rates = room.sizeRates!;
  if (size === undefined) {
    const tiers = rates.map((price, i) => `${i + 2} os. – ${pln(price)}`).join(', ');
    return { minimumPln: rates[0]!, cost: { amount_pln: null,
      display: `Cena nieznana bez liczby osób · Escape Time, za pokój: ${tiers}, 6 os. – ${pln(rates[3]! + 40)}` } };
  }
  return known(rates[Math.min(size, 5) - 2]! + (size === 6 ? 40 : 0), `Escape Time, za pokój dla ${size} os.`);
}

// https://helios.pl/gdansk/kino-helios-metropolia/cennik — checked 2026-12-02.
// Prices in grosze, ordered from purchase on the day to earliest advance tier.
const common = [3390, 3190, 2990, 2690, 2290];
const normalDays = [0, 1, 2, 3, 4], specialDays = [0, 1, 4, 8, 14];
type Tariff = { names: RegExp; days: number[]; cents: number[]; groupCents?: number; glasses?: number };
const stageDays = [0, 1, 8, 15], sportDays = [0, 1, 4, 7];
const tariffs: Tariff[] = [
  { names: /kino konesera|helios dla dzieci|porank[iu]? filmow|poranek filmowy/, days: normalDays, cents: common, glasses:390 },
  { names: /kino kobiet/, days: specialDays, cents: common },
  { names: /helios anime|helios replay/, days: specialDays, cents: common },
  { names: /nocny maraton/, days: specialDays, cents:[4690,4390,4090,3790,3490] },
  { names: /mini maraton/, days: specialDays, cents:[3890,3690,3490,3290,2990] },
  { names: /salon kultury/, days:[0], cents:[2190] },
  { names: /opera (?:live ?stream|na zywo)/, days:stageDays, cents:[8990,8590,8390,7990], groupCents:7790 },
  { names: /balet (?:live ?stream|na zywo)/, days:stageDays, cents:[5990,5590,5290,4990], groupCents:4790 },
  { names: /wydarzenie live ?stream/, days:stageDays, cents:[9390,9090,8690,8390] },
  { names: /hns premium dcp/, days:stageDays, cents:[5990,5690,5290,4690] },
  { names: /wystawa sztuka/, days:stageDays, cents:[4590,4290,3890,3590], groupCents:3390 },
  { names: /muzyka teatr/, days:stageDays, cents:[5290,4990,4690,4190], groupCents:3990 },
  { names: /helios na scenie film/, days:[0,1,2,10,15], cents:common, glasses:350 },
  { names: /dokument sportowy/, days:sportDays, cents:[4590,4290,3990,3790], groupCents:3690 },
  { names: /live ?stream premium/, days:sportDays, cents:[5490,4990,4690,4390], groupCents:4290 },
  { names: /dokument premium/, days:sportDays, cents:[4990,4590,4290,3890] },
  { names: /live ?stream standard/, days:[0,1,2,4], cents:[4490,3890,3590,3190], groupCents:3090 },
];
const words = (s: string) => ' ' + (normalizeTag(s).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ') + ' ';

function cinemaPrice(labels: string, ctx: Context, weekday: number, lead: number): Quote | null {
  const tickets = ctx.group_size ?? 1;
  const online = ctx.booking_online === true;
  const tariff = tariffs.find(row => row.names.test(labels));
  let cents: number, kind: string;
  if (tariff) {
    const tier = tariff.days.filter(day => lead >= day).length - 1;
    cents = tariff.cents[tier]!;
    if (tariff.groupCents && !online && tickets > 10) cents = tariff.groupCents;
    if (labels.includes(' kino kobiet ')) cents += tickets > 10 ? 600 : 900;
    if (labels.includes('salon kultury')) {
      const group = !online && tickets > 15;
      cents = ctx.salon_kultury_card ? (group ? 1790 : 1990) : (group ? 1990 : 2190);
    }
    kind = 'wydarzenie specjalne';
  } else {
    if (/helios na scenie|helios sport|live ?stream|maraton|wydarzenie specjalne|wynajem|voucher|dla szkol|kino na temat|akademia filmowa|koncert|opera|balet/.test(labels)) return null;
    cents = weekday === 2 ? 1990 : labels.includes(' przedsprzedaz ') ? 3190 : common[Math.min(4, lead)]!;
    kind = weekday === 2 ? 'SuperWtorek' : 'seans repertuarowy';
  }
  if (online) cents += 150;
  const glasses = labels.includes(' 3d ') && ctx.own_3d_glasses !== true;
  if (glasses) cents += tariff?.glasses ?? 390;
  const when = lead === 0 ? 'w dniu seansu' : `${lead} dni przed seansem`;
  return known(cents * tickets / 100, `Helios Metropolia, ${kind}, ${tickets} × ${pln(cents / 100)}, ${online ? 'online' : 'w kasie'} ${when}${glasses ? ', z okularami 3D' : ''}`);
}

export function pricingDaysAhead(ctx: Context): number {
  if (ctx.group_size !== undefined && (!Number.isSafeInteger(ctx.group_size) || ctx.group_size < 1)) {
    throw new RangeError('group_size musi być liczbą całkowitą większą od zera.');
  }
  for (const flag of ['booking_online', 'own_3d_glasses', 'salon_kultury_card'] as const) {
    if (ctx[flag] !== undefined && typeof ctx[flag] !== 'boolean') throw new TypeError('Invalid ' + flag);
  }
  if (ctx.booking_date === undefined) return 0;
  const purchase = typeof ctx.booking_date === 'string' ? parseRequestTime(ctx.booking_date, '00:00') : null;
  const visit = parseRequestTime(ctx.date, '00:00');
  if (purchase === null || visit === null || purchase > visit) throw new RangeError('Nieprawidłowa data zakupu.');
  return (visit - purchase) / 1440;
}

export function venuePrice(event: ActivityEvent, ctx: Context, start: number, lead: number): Quote | null {
  if (event.cost.amount_pln !== null) return null;
  const url = new URL(event.source.url);
  const host = url.hostname.replace(/^www\./, '');
  const venue = words([event.location.name, event.location.address, event.source.name, event.title].join(' '));
  const weekday = new Date(start * 60000).getUTCDay();
  const labels = words([event.title, event.category, ...event.tags].join(' '));
  if (host === 'escapetime.pl' || / escape ?time /.test(venue)) {
    const roomLabels = labels + words(event.location.name ?? '') + (host === 'escapetime.pl' ? words(url.pathname) : '');
    return escapePrice(roomLabels, weekday, ctx.group_size);
  }
  const branch = /^\/gdansk\/kino-helios-metropolia(?:\/|$)/.test(url.pathname);
  if (host === 'helios.pl' && /^\/[^/]+\/kino-helios-/.test(url.pathname) && !branch) return null;
  if ((host === 'helios.pl' && branch) || (venue.includes(' helios ') && venue.includes(' metropolia '))) {
    return cinemaPrice(labels, ctx, weekday, lead);
  }
  return null;
}
