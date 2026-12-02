const $ = id => document.getElementById(id);
const modes = { walk: 'Pieszo', car: 'Samochód', bicycle: 'Własny rower / hulajnoga', transit: 'Komunikacja miejska', tram: 'Tramwaj', bus: 'Autobus', rail: 'Pociąg', wait: 'Oczekiwanie' };
const reasons = { unknown_price: 'Brak potwierdzonej ceny', over_budget: 'Przekracza budżet', too_many_transfers: 'Za dużo przesiadek',
  too_much_walking: 'Przekroczony limit chodzenia', car_not_at_origin: 'Samochód niedostępny w punkcie startu',
  accessibility_unverified: 'Dostępność trasy niepotwierdzona', route_has_barriers: 'Potwierdzone bariery na trasie',
  not_stroller_friendly: 'Trasa nieodpowiednia dla wózka', mode_not_allowed: 'Niedozwolony środek transportu', outside_time_window: 'Poza dostępnym czasem' };
const clock = value => new Intl.DateTimeFormat('pl-PL', { timeZone: 'Europe/Warsaw', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
function el(tag, content, className) { const e = document.createElement(tag); if (content !== undefined) e.textContent = content; if (className) e.className = className; return e; }
function card(route, selectedId) {
  const box = el('article', undefined, 'route');
  box.append(el('h3', modes[route.mode_group] ?? route.mode_group));
  const selected = route.id === selectedId;
  box.append(el('span', selected ? 'Wybrany do planu' : route.selectable ? 'Wariant do rozważenia' : 'Poza wymaganiami', `badge ${route.selectable ? '' : 'warn'}`));
  box.append(el('p', `${clock(route.departure_time)} - ${clock(route.arrival_time)} | ${Math.ceil(route.duration_seconds / 60)} min | ${route.transfers ?? '?'} przesiadek`, 'metrics'));
  const cost = route.cost_pln === null ? 'brak danych' : new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' }).format(route.cost_pln);
  box.append(el('p', `Koszt: ${cost}${route.cost_is_estimate ? ' (szacunek)' : ''} | Pieszo: ${Math.ceil(route.walking_minutes)} min`));
  if (route.rejection_reasons.length) box.append(el('p', route.rejection_reasons.map(r => reasons[r] ?? r).join('; '), 'reason'));
  const list = el('ol', undefined, 'steps');
  for (const step of route.steps) {
    list.append(el('li', `${clock(step.start_time)}-${clock(step.end_time)}  ${modes[step.mode] ?? step.mode}${step.line ? ` ${step.line}` : ''}${step.direction ? `, kierunek: ${step.direction}` : ''}. ${step.from.name ?? 'Punkt początkowy'} -> ${step.to.name ?? 'Punkt końcowy'}.`));
  }
  box.append(list);
  for (const warning of route.warnings) box.append(el('p', warning, 'muted'));
  if (route.requires_replan && selectedId) box.append(el('p', 'Zmiana tego odcinka wymaga ponownego ułożenia planu (budżet i położenie auta).', 'muted'));
  return box;
}
function render(data) {
  const target = $('results'); target.replaceChildren();
  if (data.summary) {
    target.append(el('h2', `Plan: ${data.summary.activities_count} aktywności`));
    target.append(el('p', `Suma znanych kosztów: ${data.summary.estimated_cost_pln} zł. ${data.summary.has_unknown_prices ? 'Plan zawiera nieznane ceny; budzet nie jest gwarantowany.' : 'Kwota szacunkowa, nie gwarancja wydatkow.'}`));
    const list = el('ol', undefined, 'timeline');
    for (const item of data.timeline) {
      const description = item.type === 'transit'
        ? `${modes[item.mode] ?? item.mode}${item.line ? ` ${item.line}` : ''}: ${item.from_stop ?? 'brak danych'} -> ${item.to_stop ?? 'brak danych'}`
        : item.type === 'activity' ? `${item.title} · ${item.cost.display}` : item.note;
      list.append(el('li', `${item.start_date_time} - ${item.end_date_time}: ${description}`));
    }
    target.append(list);
    target.append(el('p', 'Alternatywy i szczegoly tras: wybierz tryb Opcje przejazdu miedzy dwoma punktami. Plan zwraca tylko oryginalny kontrakt.', 'muted'));
  } else {
    target.append(el('h2', `${data.options?.length ?? 0} wariantów dojazdu`));
    for (const route of data.options ?? []) target.append(card(route));
    for (const mode of data.modes ?? []) if (mode.status !== 'ok') target.append(el('p', `${modes[mode.mode]}: ${mode.status}; ${mode.codes.join(', ')}`, 'reason'));
  }
  for (const warning of data.warnings ?? []) target.append(el('p', warning, 'reason'));
}
async function loadExample() {
  const path = $('kind').value === 'plan' ? '/example-request.json' : '/example-transport.json';
  $('payload').value = JSON.stringify(await (await fetch(path)).json(), null, 2);
}
$('kind').addEventListener('change', () => loadExample().catch(e => $('status').textContent = e.message));
$('run').addEventListener('click', async () => {
  $('run').disabled = true; $('status').textContent = 'Wyszukiwanie tras...'; $('status').className = '';
  try {
    const input = JSON.parse($('payload').value);
    const response = await fetch($('kind').value === 'plan' ? '/api/plan' : '/api/transport/options', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
    const data = await response.json(); $('raw').textContent = JSON.stringify(data, null, 2);
    if (!response.ok && !data.options) throw new Error(data.message ?? data.error ?? `HTTP ${response.status}`);
    render(data); $('status').textContent = data.status === 'unavailable' ? 'Usługa OTP niedostepna. Sprawdź konfiguracje.' : 'Wyszukiwanie zakończone.';
  } catch (error) { $('status').textContent = error.message; $('status').className = 'error'; }
  finally { $('run').disabled = false; }
});
loadExample().catch(e => $('status').textContent = e.message);
