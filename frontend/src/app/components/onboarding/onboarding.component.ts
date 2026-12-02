import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { environment } from "../../../environments/environment";
import { Language } from "../../models/plan.model";
import {
  Interest,
  TextSize,
} from "../../models/user-preferences.model";
import {
  AccessibilityService,
  TranslationKey,
} from "../../services/accessibility.service";
import { UserPreferencesService } from "../../services/user-preferences.service";

@Component({
  selector: "app-onboarding",
  standalone: true,
  templateUrl: "./onboarding.component.html",
  styleUrl: "./onboarding.component.css",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OnboardingComponent {
  readonly a = inject(AccessibilityService);
  readonly preferences = inject(UserPreferencesService);
  readonly appName = environment.appName;
  readonly finished = output<void>();
  readonly cancelled = output<void>();
  readonly step = signal<1 | 2>(1);
  private readonly heading =
    viewChild<ElementRef<HTMLHeadingElement>>("stepHeading");

  readonly languages: readonly { id: Language; label: string }[] = [
    { id: "pl", label: "Polski" },
    { id: "en", label: "English" },
    {
      id: "ua",
      label: "\u0423\u043a\u0440\u0430\u0457\u043d\u0441\u044c\u043a\u0430",
    },
  ];
  readonly sizes: readonly { id: TextSize; label: TranslationKey }[] = [
    { id: "standard", label: "textStandard" },
    { id: "large", label: "textLarge" },
  ];
  readonly interests: readonly { id: Interest; label: TranslationKey }[] = [
    { id: "muzyka", label: "music" },
    { id: "sport", label: "sport" },
    { id: "warsztaty", label: "workshops" },
    { id: "teatr", label: "theatre" },
    { id: "film", label: "film" },
    { id: "wystawa", label: "exhibition" },
    { id: "rozrywka", label: "entertainment" },
    { id: "spotkanie", label: "meeting" },
    { id: "konferencja", label: "conference" },
    { id: "inne", label: "otherInterest" },
  ];

  constructor() {
    effect((onCleanup) => {
      this.step();
      const heading = this.heading();
      if (heading) {
        const timer = setTimeout(() => heading.nativeElement.focus(), 0);
        onCleanup(() => clearTimeout(timer));
      }
    });
  }

  checked(event: Event): boolean {
    return event.target instanceof HTMLInputElement && event.target.checked;
  }
}
