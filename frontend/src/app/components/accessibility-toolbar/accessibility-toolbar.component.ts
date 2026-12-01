import { Component, inject } from "@angular/core";
import { AccessibilityService } from "../../services/accessibility.service";
import { Language } from "../../models/plan.model";
@Component({
  selector: "app-accessibility-toolbar",
  standalone: true,
  template: `<header>
    <h1>{{ a.t("title") }}</h1>
    <button type="button" [attr.aria-pressed]="a.senior()" (click)="toggle()">
      {{ a.t("senior") }}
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
  </header>`,
})
export class AccessibilityToolbarComponent {
  readonly a = inject(AccessibilityService);
  toggle() {
    this.a.senior.update((v) => !v);
  }
  readonly languages: Language[] = ["pl", "en", "ua"];
}
