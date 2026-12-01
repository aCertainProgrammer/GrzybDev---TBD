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
    <h2>{{ a.t("map") }}</h2>
    <div #mapHost class="map" [attr.aria-label]="a.t('map')"></div>
  </section>`,
})
export class MapComponent implements AfterViewInit, OnDestroy {
  readonly a = inject(AccessibilityService);
  private store = inject(PlanStoreService);
  private host = viewChild.required<ElementRef<HTMLDivElement>>("mapHost");
  private ready = signal(false);
  private map?: L.Map;
  private layer?: L.LayerGroup;
  private observer?: ResizeObserver;
  private markers = new Map<string, L.Marker>();
  constructor() {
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
      if (bounds.length)
        this.map.fitBounds(bounds, { padding: [35, 35], maxZoom: 15 });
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
    this.observer = new ResizeObserver(() => this.map?.invalidateSize());
    this.observer.observe(this.host().nativeElement);
    this.ready.set(true);
  }
  ngOnDestroy() {
    this.observer?.disconnect();
    this.map?.remove();
  }
}
