import { Component, inject } from "@angular/core";

import { AccessibilityToolbarComponent } from "./components/accessibility-toolbar/accessibility-toolbar.component";
import { PlannerFormComponent } from "./components/planner-form/planner-form.component";
import { TimelineComponent } from "./components/timeline/timeline.component";
import { MapComponent } from "./components/map/map.component";
import { VoiceAssistantComponent } from "./components/voice-assistant/voice-assistant.component";

import { AccessibilityService } from "./services/accessibility.service";
import { PlanStoreService } from "./services/plan-store.service";

@Component({
  selector: "app-root",
  standalone: true,

  imports: [
    AccessibilityToolbarComponent,
    PlannerFormComponent,
    TimelineComponent,
    MapComponent,
    VoiceAssistantComponent,
  ],

  template: `
    <app-accessibility-toolbar />

    <main>
      @if (store.isMock) {
        <p class="demo" role="note">{{ a.t("demo") }}</p>
      }

      <div class="layout">

        <div class="planner-column">
          <app-voice-assistant />
          <app-planner-form />
        </div>

        <div class="results">
          <app-timeline />
          <app-map />
        </div>

      </div>
    </main>
  `,

  styles: [`
    .planner-column {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
    }
  `],
})
export class AppComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
}