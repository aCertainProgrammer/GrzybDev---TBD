import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { AccessibilityService } from "../../services/accessibility.service";
import { PlanStoreService } from "../../services/plan-store.service";
@Component({
  selector: "app-timeline",
  standalone: true,
  templateUrl: './timeline.component.html',
  styleUrl: './timeline.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimelineComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  readonly activityNumbers = computed(() => new Map(
    this.store.activities().map((step, index) => [step.id, index + 1] as const),
  ));
  readonly expanded = signal<string[]>([]);
  hasAlternative() {
    return this.store.activities().some((s) => s.plan_b !== null);
  }
  toggle(id: string) {
    this.expanded.update((v) =>
      v.includes(id) ? v.filter((x) => x !== id) : [...v, id],
    );
  }
}
