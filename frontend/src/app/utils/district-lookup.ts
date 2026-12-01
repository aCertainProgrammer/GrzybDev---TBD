// GeoJSON positions are [longitude, latitude], unlike Leaflet LatLng.
type Position = [number, number];
type Ring = Position[];
type Polygon = Ring[];
export interface District { name: string; polygons: Polygon[] }
export const DISTRICT_LAYER = 'https://services3.arcgis.com/rZ8P4EROuRgBtX11/ArcGIS/rest/services/ZREALIZOWANE_PROJEKTY_LINKI/FeatureServer/3';
export const DISTRICT_URL = `${DISTRICT_LAYER}/query?where=1%3D1&outFields=DZIELNICY&returnGeometry=true&outSR=4326&f=geojson`;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function ring(value: unknown): Ring {
  if (!Array.isArray(value) || value.length < 4) throw new Error('Invalid district ring');
  const points = value.map((p: unknown): Position => {
    if (!Array.isArray(p) || p.length < 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw new Error('Invalid district position');
    return [p[0], p[1]];
  });
  if (points[0][0] !== points[points.length - 1][0] || points[0][1] !== points[points.length - 1][1]) throw new Error('Unclosed district ring');
  return points;
}
function polygon(value: unknown): Polygon {
  if (!Array.isArray(value) || !value.length) throw new Error('Invalid district polygon');
  return value.map(ring);
}
export function parseDistricts(value: unknown): District[] {
  if (!record(value) || value['type'] !== 'FeatureCollection' || !Array.isArray(value['features']) || !value['features'].length || value['exceededTransferLimit'] === true) throw new Error('District boundaries unavailable');
  return value['features'].map((f: unknown) => {
    if (!record(f) || !record(f['properties']) || !record(f['geometry'])) throw new Error('Invalid district feature');
    const name = f['properties']['DZIELNICY'];
    const g = f['geometry'];
    if (typeof name !== 'string' || !name.trim()) throw new Error('Missing district name');
    if (g['type'] === 'Polygon') return { name: name.trim(), polygons: [polygon(g['coordinates'])] };
    if (g['type'] === 'MultiPolygon' && Array.isArray(g['coordinates']) && g['coordinates'].length) return { name: name.trim(), polygons: g['coordinates'].map(polygon) };
    throw new Error('Invalid district geometry');
  });
}
// Returns 0 outside, 1 inside, 2 on the boundary. Horizontal edges and holes are handled.
function ringContains(r: Ring, x: number, y: number): number {
  let inside = false;
  for (let i = 1; i < r.length; i++) {
    const [ax, ay] = r[i - 1], [bx, by] = r[i];
    const dx = bx - ax, dy = by - ay;
    const length = Math.hypot(dx, dy);
    if (length > 0 && Math.abs(dx * (y - ay) - dy * (x - ax)) <= 1e-10 * length && x >= Math.min(ax, bx) - 1e-10 && x <= Math.max(ax, bx) + 1e-10 && y >= Math.min(ay, by) - 1e-10 && y <= Math.max(ay, by) + 1e-10) return 2;
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside ? 1 : 0;
}
export function findDistrict(districts: readonly District[], lat: number, lng: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const matches = new Set<string>();
  for (const d of districts) for (const p of d.polygons) {
    if (ringContains(p[0], lng, lat) && !p.slice(1).some(h => ringContains(h, lng, lat) === 1)) matches.add(d.name);
  }
  // Shared borders have no unique result: ask the user to click slightly inside.
  return matches.size === 1 ? [...matches][0] : null;
}
