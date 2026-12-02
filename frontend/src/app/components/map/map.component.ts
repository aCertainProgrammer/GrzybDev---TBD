import {
  Component,
  ElementRef,
  viewChild,
  AfterViewInit,
  OnDestroy,
  inject,
  effect,
  signal,
} from "@angular/core";
import * as L from "leaflet";
import { PlanStoreService } from "../../services/plan-store.service";
import { AccessibilityService } from "../../services/accessibility.service";
@Component({
  selector: "app-map",
  standalone: true,
  template: `<section class="panel map-panel">
    <h2 id="origin-map">{{ a.t((store.canPickOrigin() || store.resolvingOrigin()) ? "start" : "map") }}</h2>
    @if (store.resolvingOrigin()) { <p role="status">{{ a.t("originResolving") }}</p> }
    @else if (store.canPickOrigin()) { <p id="map-pick-hint" role="status">{{ a.t("clickOrigin") }}</p> }
    <div class="map-frame" [class.selecting-origin]="store.canPickOrigin()">
      <div #mapHost id="origin-map-host" class="map" tabindex="0" [attr.aria-label]="a.t('map')"
        [attr.aria-describedby]="store.canPickOrigin() ? 'map-pick-hint' : null"></div>
      @if (store.canPickOrigin()) { <span class="origin-crosshair" aria-hidden="true"></span> }
    </div>
    @if (store.canPickOrigin()) {
      <button type="button" class="origin-center" (click)="pickCenter()">{{ a.t('pickMapCenter') }}</button>
    } @else if (!store.resolvingOrigin() && store.draftOrigin()) { <p role="status">{{ a.t('originSelected') }}: {{ store.draftOrigin()?.query }}</p> }
    @if (store.draftOrigin()) {
      <button type="button" class="origin-button" [disabled]="store.loading() || store.resolvingOrigin()" (click)="toggleOrigin()">
        {{ a.t(store.pickingOrigin() ? 'cancelOrigin' : 'changeOrigin') }}
      </button>
    }
    @if (store.originError(); as error) { <p role="alert">{{ a.t(error) }}</p> }
    <p><a href="https://services3.arcgis.com/rZ8P4EROuRgBtX11/ArcGIS/rest/services/ZREALIZOWANE_PROJEKTY_LINKI/FeatureServer/3" target="_blank" rel="noopener noreferrer">{{ a.t('districtSource') }}</a></p>
  </section>`,
})
export class MapComponent implements AfterViewInit, OnDestroy {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  private host = viewChild.required<ElementRef<HTMLDivElement>>("mapHost");
  private ready = signal(false);
  private map?: L.Map;
  private layer?: L.LayerGroup;
  private originMarker?: L.CircleMarker;
  private observer?: ResizeObserver;
  private markers = new Map<string, L.Marker>();
  constructor() {
    effect(() => {
      const origin = this.store.draftOrigin();
      if (!this.ready() || !this.map) return;
      this.originMarker?.remove();
      this.originMarker = undefined;
      if (origin && origin.lat !== null && origin.lng !== null) {
        this.originMarker = L.circleMarker([origin.lat, origin.lng], { radius: 8, color: '#334155', fillColor: '#ffffff', fillOpacity: 1, weight: 3, interactive: false }).addTo(this.map);
        const label = document.createElement('span');
        label.textContent = origin.query;
        this.originMarker.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -8] });
        if (!this.store.activities().length && !this.map.getBounds().contains([origin.lat, origin.lng])) this.map.panTo([origin.lat, origin.lng]);
      }
    });
    effect(() => {
      const activities = this.store.activities();
      if (!this.ready() || !this.map || !this.layer) return;
      this.layer.clearLayers();
      this.markers.clear();
      const bounds: L.LatLngTuple[] = [];
      activities.forEach((s, i) => {
        const { lat, lng } = s.location;
        if (lat === null || lng === null) return;
        const pos: L.LatLngTuple = [lat, lng];
        bounds.push(pos);
        const marker = L.marker(pos, {
          icon: L.divIcon({
            className: "number-pin",
            html: String(i + 1),
            iconSize: [34, 34],
            iconAnchor: [17, 17],
          }),
          title: s.title,
          alt: s.title,
        });
        const label = document.createElement("span");
        label.textContent = s.title;
        marker.bindPopup(label);
        marker.on("click", () => this.store.selectedStepId.set(s.id));
        marker.addTo(this.layer!);
        this.markers.set(s.id, marker);
      });
      if (bounds.length) {
        const origin = this.store.lastRequest()?.user_context.start_location;
        if (origin && origin.lat !== null && origin.lng !== null) bounds.push([origin.lat, origin.lng]);
        this.map.fitBounds(bounds, { padding: [35, 35], maxZoom: 15 });
      }
    });
    effect(() => {
      const id = this.store.selectedStepId();
      this.store.activities();
      if (!this.ready() || !this.map) return;
      for (const [key, marker] of this.markers) {
        marker.getElement()?.classList.toggle("active-pin", key === id);
        marker.setZIndexOffset(key === id ? 1000 : 0);
      }
      const marker = id ? this.markers.get(id) : undefined;
      if (marker) {
        this.map.panTo(marker.getLatLng());
        marker.openPopup();
      }
    });
  }
  ngAfterViewInit() {
    this.map = L.map(this.host().nativeElement).setView([54.372, 18.63], 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(this.map);
    this.layer = L.layerGroup().addTo(this.map);
    this.map.on('click', event => {
      void this.store.selectOrigin(event.latlng.lat, event.latlng.lng);
    });
    this.observer = new ResizeObserver(() => this.map?.invalidateSize());
    this.observer.observe(this.host().nativeElement);
    this.ready.set(true);
  }
  toggleOrigin(): void {
    if (this.store.loading() || this.store.resolvingOrigin()) return;
    this.store.pickingOrigin.update(value => !value);
    this.store.originError.set(null);
    if (this.store.pickingOrigin()) this.host().nativeElement.focus({ preventScroll: true });
  }
  pickCenter(): void {
    const center = this.map?.getCenter();
    if (center) void this.store.selectOrigin(center.lat, center.lng);
  }
  ngOnDestroy() {
    this.observer?.disconnect();
    this.map?.remove();
  }
}
