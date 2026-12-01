import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AccessibilityToolbarComponent } from './components/accessibility-toolbar/accessibility-toolbar.component';
import { MapComponent } from './components/map/map.component';
import { OnboardingComponent } from './components/onboarding/onboarding.component';
import { PlannerFormComponent } from './components/planner-form/planner-form.component';
import { TimelineComponent } from './components/timeline/timeline.component';
import { VoiceAssistantComponent } from './components/voice-assistant/voice-assistant.component';
import { AccessibilityService } from './services/accessibility.service';
import { PlanStoreService } from './services/plan-store.service';
import { UserPreferencesService } from './services/user-preferences.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    AccessibilityToolbarComponent,
    MapComponent,
    OnboardingComponent,
    PlannerFormComponent,
    TimelineComponent,
    VoiceAssistantComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (preferences.onboardingOpen()) {
      <app-onboarding (finished)="completeOnboarding()" (cancelled)="preferences.cancel()" />
    }
    @if (preferences.completed()) {
      <div [hidden]="preferences.onboardingOpen()">
        <a class="skip-link" href="#planner-main">{{ a.t('skipToPlanner') }}</a>
        <app-accessibility-toolbar />
        <main #plannerMain id="planner-main" tabindex="-1" [attr.aria-label]="a.t('form')">
          @if (preferences.sessionOnly()) {
            <p class="notice" role="status">{{ a.t('sessionOnly') }}</p>
          }
          @if (store.isMock) {
            <p class="demo" role="note">{{ a.t('demo') }}</p>
          }
          @if (preferencesChanged() && !store.planSignal() && !store.loading()) {
            <p class="notice" role="status">{{ a.t('changePlanNotice') }}</p>
          }
          <div class="layout">
            <div class="planner-column">
              @if (!preferences.onboardingOpen()) {
                <app-voice-assistant />
              }
              <app-planner-form />
            </div>
            <div class="results">
              <app-timeline />
              <app-map />
            </div>
          </div>
        </main>
      </div>
    }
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
  readonly preferences = inject(UserPreferencesService);
  readonly preferencesChanged = signal(false);
  private readonly main = viewChild<ElementRef<HTMLElement>>('plannerMain');

  constructor() {
    effect(onCleanup => {
      const main = this.main();
      if (!this.preferences.onboardingOpen() && main) {
        const timer = setTimeout(() => main.nativeElement.focus(), 0);
        onCleanup(() => clearTimeout(timer));
      }
    });
  }

  completeOnboarding(): void {
    if (this.preferences.save()) {
      this.store.reset();
      this.preferencesChanged.set(true);
    }
  }
}
