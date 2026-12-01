import { Component, inject } from '@angular/core';
import { AccessibilityService } from '../../services/accessibility.service';
import { Language } from '../../models/plan.model';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-accessibility-toolbar',
  standalone: true,
  template: `
    <header>
      <h1>{{ appName }}</h1>

      <button
        type="button"
        [attr.aria-pressed]="a.senior()"
        (click)="toggle()"
      >
        {{ a.t('senior') }}
      </button>

      <nav aria-label="Language">
        @for (lang of languages; track lang) {
          <button
            type="button"
            [attr.aria-pressed]="a.language() === lang"
            (click)="a.language.set(lang)"
          >
            {{ lang.toUpperCase() }}
          </button>
        }
      </nav>
    </header>
  `
})
export class AccessibilityToolbarComponent {
  readonly a = inject(AccessibilityService);

  readonly appName = environment.appName;

  readonly languages: Language[] = ['pl', 'en', 'ua'];

  toggle(): void {
    this.a.senior.update(value => !value);
  }
}