import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { environment } from "../../../environments/environment";
import { Language } from "../../models/plan.model";
import { AccessibilityService } from "../../services/accessibility.service";
import { UserPreferencesService } from "../../services/user-preferences.service";

@Component({
  selector: "app-accessibility-toolbar",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h1>{{ appName }}</h1>
      <button type="button" (click)="preferences.open()">
        {{ a.t("myPreferences") }}
      </button>
      <nav [attr.aria-label]="a.t('languageLabel')">
        @for (language of languages; track language.id) {
          <button
            type="button"
            [attr.aria-label]="language.name"
            [attr.lang]="language.id === 'ua' ? 'uk' : language.id"
            [attr.aria-pressed]="a.language() === language.id"
            (click)="preferences.setLanguage(language.id)"
          >
            {{ language.id.toUpperCase() }}
          </button>
        }
      </nav>
    </header>
  `,
})
export class AccessibilityToolbarComponent {
  readonly a = inject(AccessibilityService);
  readonly preferences = inject(UserPreferencesService);
  readonly appName = environment.appName;
  readonly languages: readonly { id: Language; name: string }[] = [
    { id: "pl", name: "Polski" },
    { id: "en", name: "English" },
    {
      id: "ua",
      name: "\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430",
    },
  ];
}
