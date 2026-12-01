import { Injectable } from '@angular/core';
import { DISTRICT_URL, District, findDistrict, parseDistricts } from '../utils/district-lookup';

@Injectable({ providedIn: 'root' })
export class DistrictService {
  private dataset?: Promise<District[]>;

  async lookup(lat: number, lng: number): Promise<string | null> {
    // Fetch the same public boundary dataset for every user; no clicked coordinates leave the app.
    this.dataset ??= this.load().catch(error => { this.dataset = undefined; throw error; });
    return findDistrict(await this.dataset, lat, lng);
  }

  private async load(): Promise<District[]> {
    const response = await fetch(DISTRICT_URL, { signal: AbortSignal.timeout(12000), credentials: 'omit' });
    if (!response.ok) throw new Error(`District data HTTP ${response.status}`);
    return parseDistricts(await response.json());
  }
}
