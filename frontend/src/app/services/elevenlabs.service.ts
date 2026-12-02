
import {
  Injectable,
  inject,
  signal,
  NgZone,
} from '@angular/core';

import { Conversation } from '@elevenlabs/client';
import { environment } from '../../environments/environment';

import { AccessibilityService } from './accessibility.service';
import { PlanStoreService } from './plan-store.service';
import { UserPreferencesService } from './user-preferences.service';

import {
  PlanRequest,
  Modification,
} from '../models/plan.model';

type VoiceStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'disconnecting';

type VoiceMode = 'listening' | 'speaking';

@Injectable({ providedIn: 'root' })
export class ElevenLabsService {
  private readonly accessibility = inject(AccessibilityService);
  private readonly store = inject(PlanStoreService);
  private readonly zone = inject(NgZone);
  private readonly preferences = inject(UserPreferencesService);
  private starting = false;
  private cancelStart = false;

  private conversation:
    | Awaited<ReturnType<typeof Conversation.startSession>>
    | null = null;

  readonly status = signal<VoiceStatus>('disconnected');
  readonly mode = signal<VoiceMode>('listening');
  readonly error = signal<string | null>(null);
  readonly transcript = signal('');

  // Push-to-Talk
  readonly pushToTalk = signal(true);
  readonly isTalking = signal(false);

  setPushToTalk(enabled: boolean): void {
    this.pushToTalk.set(enabled);
    this.isTalking.set(false);

    this.conversation?.setMicMuted(enabled);
  }

  startTalking(): void {
    if (
      this.status() !== 'connected' ||
      !this.conversation ||
      !this.pushToTalk() ||
      this.isTalking()
    ) {
      return;
    }

    this.conversation.setMicMuted(false);
    this.isTalking.set(true);
  }

  stopTalking(): void {
    this.isTalking.set(false);

    if (this.pushToTalk()) {
      this.conversation?.setMicMuted(true);
    }
  }

  async start(): Promise<void> {
  if (
    this.starting ||
    this.preferences.onboardingOpen() ||
    this.status() !== 'disconnected'
  ) {
    return;
  }

  if (!environment.elevenLabsAgentId.trim()) {
    this.error.set(
      'Asystent głosowy nie jest skonfigurowany. Uzupełnij AGENT_ID w frontend/.env i uruchom frontend ponownie.'
    );
    return;
  }

  this.starting = true;
  this.cancelStart = false;
  this.status.set('connecting');
  this.error.set(null);
  this.transcript.set('');
  this.isTalking.set(false);

  try {
    const stream =
      await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

    stream.getTracks().forEach(track => track.stop());

    if (this.cancelStart || this.preferences.onboardingOpen()) {
      this.status.set('disconnected');
      return;
    }

    // Selected application language.
    const language = this.accessibility.language();

    const agentLanguage = {
      pl: 'pl',
      en: 'en',
      ua: 'uk',
    } as const;

    const firstMessages = {
      pl: 'Cześć! Jak mogę pomóc Ci zaplanować dzień w Gdańsku?',
      en: 'Hello! How can I help you plan your day in Gdańsk?',
      ua: 'Привіт! Як я можу допомогти вам спланувати день у Гданську?',
    } as const;

    this.conversation = await Conversation.startSession({
      agentId: environment.elevenLabsAgentId,
      connectionType: 'webrtc',

      overrides: {
        agent: {
          language: agentLanguage[language],
          firstMessage: firstMessages[language],
        },
      },

      onDisconnect: () => {
        this.zone.run(() => {
          this.conversation = null;
          this.status.set('disconnected');
          this.mode.set('listening');
          this.isTalking.set(false);
        });
      },

      onModeChange: ({ mode }) => {
        this.zone.run(() => this.mode.set(mode));
      },

      onMessage: ({ message }) => {
        this.zone.run(() => this.transcript.set(message));
      },

      onError: message => {
        console.error('[ElevenLabs]', message);

        this.zone.run(() =>
          this.error.set(String(message))
        );
      },

      clientTools: {
        generate_plan: parameters =>
          this.zone.run(() =>
            this.generatePlan(parameters)
          ),

        modify_plan: parameters =>
          this.zone.run(() =>
            this.modifyPlan(parameters)
          ),

        get_current_plan: () =>
          this.zone.run(() =>
            this.getCurrentPlan()
          ),

        set_accessibility_mode: parameters =>
          this.zone.run(() =>
            this.setAccessibilityMode(parameters)
          ),
      },
    });

    this.isTalking.set(false);
    this.conversation.setMicMuted(this.pushToTalk());

    this.status.set('connected');

    if (this.cancelStart || this.preferences.onboardingOpen()) {
      await this.stop();
    }
  } catch (error: unknown) {
    this.conversation = null;
    this.status.set('disconnected');
    this.isTalking.set(false);

    this.error.set(
      error instanceof Error
        ? error.message
        : 'Nie udało się rozpocząć rozmowy.'
    );

    console.error('[ElevenLabs]', error);
  } finally {
    this.starting = false;
  }
}

  async stop(): Promise<void> {
    this.stopTalking();

    if (this.starting) this.cancelStart = true;
    if (!this.conversation || this.status() === 'disconnecting') {
      return;
    }

    this.status.set('disconnecting');

    try {
      await this.conversation.endSession();

      this.conversation = null;
      this.status.set('disconnected');
      this.mode.set('listening');
      this.isTalking.set(false);
    } catch (error: unknown) {
      this.status.set('connected');

      this.error.set(
        error instanceof Error
          ? error.message
          : 'Nie udało się zakończyć rozmowy.'
      );
    }
  }

  private async generatePlan(
    raw: unknown
  ): Promise<string> {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    if (!this.isRecord(raw)) {
      return this.failure('Nieprawidłowe parametry.');
    }

    const selected = this.store.draftOrigin();
    const date = raw['date'];
    const start = raw['start_time'];
    const end = raw['end_time'];
    const budget = raw['budget_pln'];

    if (!selected || this.store.pickingOrigin() || this.store.resolvingOrigin()) {
      return this.failure('Najpierw wybierz i zatwierdź punkt startowy na mapie.');
    }

    if (
      typeof date !== 'string' ||
      !this.isValidDate(date)
    ) {
      return this.failure(
        'Podaj poprawną datę w formacie YYYY-MM-DD.'
      );
    }

    if (
      typeof start !== 'string' ||
      typeof end !== 'string' ||
      !this.isValidTime(start) ||
      !this.isValidTime(end) ||
      start >= end
    ) {
      return this.failure(
        'Podaj poprawny przedział godzin.'
      );
    }

    if (
      typeof budget !== 'number' ||
      !Number.isFinite(budget) ||
      budget < 0
    ) {
      return this.failure(
        'Budżet musi być liczbą nieujemną.'
      );
    }

    const booleanFields = [
      'avoid_stairs',
      'avoid_transfers',
      'stroller_friendly',
      'induction_loop',
      'car_available',
      'has_transit_pass',
      'has_bike_or_scooter',
      'scooter/bike available',
      'indoor_only',
    ] as const;

    for (const field of booleanFields) {
      if (
        raw[field] !== undefined &&
        typeof raw[field] !== 'boolean'
      ) {
        return this.failure(
          `Nieprawidłowy parametr: ${field}.`
        );
      }
    }

    const previous =
      this.store.lastRequest()?.user_context;

    const request: PlanRequest = {
      ...(this.store.lastRequest()?.planner_options && budget > 0
        ? { planner_options: this.store.lastRequest()?.planner_options } : {}),
      user_context: {
        language: this.accessibility.language(),

        // The user-selected map point is authoritative, not a guessed voice location.
        start_location: { ...selected },

        date,

        time_window: {
          start,
          end,
        },

        budget_pln: budget,

        tags: previous?.tags.length === 0 ? [] : [...this.preferences.active().interests],

        accessibility_needs: {
          avoid_stairs: this.readBoolean(
            raw,
            'avoid_stairs',
            previous?.accessibility_needs.avoid_stairs
          ),

          avoid_transfers: this.readBoolean(
            raw,
            'avoid_transfers',
            previous?.accessibility_needs.avoid_transfers
          ),

          stroller_friendly: this.readBoolean(
            raw,
            'stroller_friendly',
            previous?.accessibility_needs.stroller_friendly
          ),

          induction_loop: this.readBoolean(
            raw,
            'induction_loop',
            previous?.accessibility_needs.induction_loop
          ),
        },

        transport_preferences: raw['car_available'] === true ? { modes: ['walk', 'transit', 'car'], car_available: true } : previous?.transport_preferences,
        car_available: this.readBoolean(raw, 'car_available', previous?.car_available),
        has_transit_pass: this.readBoolean(raw, 'has_transit_pass', previous?.has_transit_pass),
        has_bike_or_scooter: this.readBoolean(raw, 'scooter/bike available', this.readBoolean(raw, 'has_bike_or_scooter', previous?.has_bike_or_scooter)),
        indoor_only: this.readBoolean(
          raw,
          'indoor_only',
          previous?.indoor_only
        ),
      },
    };

    const plan = await this.store.generate(request);

    if (!plan) {
      return this.failure(
        this.store.error() ?? 'Nie udało się wygenerować planu lub trwa inne żądanie.'
      );
    }

    return JSON.stringify({
      success: true,
      start_location: selected,
      plan,
    });
  }

  private async modifyPlan(
    raw: unknown
  ): Promise<string> {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    if (!this.isRecord(raw)) {
      return this.failure('Nieprawidłowe parametry.');
    }

    const kind = raw['kind'];

    if (
      kind !== 'early' &&
      kind !== 'indoor'
    ) {
      return this.failure(
        'Dozwolone modyfikacje: early, indoor.'
      );
    }

    if (!this.store.lastRequest()) {
      return this.failure(
        'Najpierw należy wygenerować plan.'
      );
    }

    const modification: Modification = kind;

    const plan = await this.store.modify(modification);

    if (!plan) {
      return this.failure(
        'Nie udało się zmodyfikować planu. Sprawdź ograniczenia czasowe.'
      );
    }

    return JSON.stringify({
      success: true,
      modification,
      plan,
    });
  }

  private getCurrentPlan(): string {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    const plan = this.store.planSignal();

    if (!plan) {
      return this.failure(
        'Nie wygenerowano jeszcze planu.'
      );
    }

    return JSON.stringify({
      success: true,
      plan,
      request: this.store.lastRequest(),
    });
  }

  private setAccessibilityMode(
    raw: unknown
  ): string {
    if (
      !this.isRecord(raw) ||
      typeof raw['enabled'] !== 'boolean'
    ) {
      return this.failure(
        'Parametr enabled musi być wartością boolean.'
      );
    }

    // Appearance is controlled by the saved onboarding profile.
    // Keep the tool name for compatibility with the current agent.
    return this.failure(
      'Wygląd aplikacji zmienisz w sekcji Moje preferencje.'
    );
  }

  private isRecord(
    value: unknown
  ): value is Record<string, unknown> {
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    );
  }

  private isValidTime(value: string): boolean {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  private isValidDate(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const date = new Date(`${value}T00:00:00Z`);

    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  }

  private readBoolean(
    record: Record<string, unknown>,
    key: string,
    fallback = false
  ): boolean {
    const value = record[key];

    return typeof value === 'boolean'
      ? value
      : fallback;
  }

  private failure(message: string): string {
    return JSON.stringify({
      success: false,
      message,
    });
  }
}
