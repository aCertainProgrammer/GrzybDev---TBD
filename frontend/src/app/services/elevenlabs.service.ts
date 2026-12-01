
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

  async start(): Promise<void> {
    if (this.starting || this.preferences.onboardingOpen() || this.status() !== 'disconnected') {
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

      this.conversation = await Conversation.startSession({
        agentId: environment.elevenLabsAgentId,
        connectionType: 'webrtc',

        onConnect: () => {
          console.log('[ElevenLabs] Connected');
        },

        onDisconnect: () => {
          this.zone.run(() => {
            this.conversation = null;
            this.status.set('disconnected');
            this.mode.set('listening');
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

      this.status.set('connected');
      if (this.cancelStart || this.preferences.onboardingOpen()) {
        await this.stop();
      }
    } catch (error: unknown) {
      this.conversation = null;
      this.status.set('disconnected');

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
    } catch (error: unknown) {
      this.status.set('connected');

      this.error.set(
        error instanceof Error
          ? error.message
          : 'Nie udało się zakończyć rozmowy.'
      );
    }
  }

  // TOOL 1: Generowanie planu

  private async generatePlan(
    raw: unknown
  ): Promise<string> {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    console.log('[ElevenLabs] generate_plan', raw);

    if (!this.isRecord(raw)) {
      return this.failure('Nieprawidłowe parametry.');
    }

    const location = raw['start_location'];
    const date = raw['date'];
    const start = raw['start_time'];
    const end = raw['end_time'];
    const budget = raw['budget_pln'];

    if (
      typeof location !== 'string' ||
      !location.trim()
    ) {
      return this.failure('Podaj punkt startowy.');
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

    const sameLocation =
      previous?.start_location.query
        .trim()
        .toLowerCase() ===
      location.trim().toLowerCase();

    const request: PlanRequest = {
      user_context: {
        language: this.accessibility.language(),

        start_location: {
          query: location.trim(),
          lat: sameLocation
            ? previous?.start_location.lat ?? null
            : null,
          lng: sameLocation
            ? previous?.start_location.lng ?? null
            : null,
        },

        date,

        time_window: {
          start,
          end,
        },

        budget_pln: budget,

        tags: [...this.preferences.active().interests],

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
        'Nie udało się wygenerować planu lub trwa inne żądanie.'
      );
    }

    console.log('[ElevenLabs] Plan generated', plan);

    return JSON.stringify({
      success: true,
      mock: this.store.isMock,
      plan,
    });
  }

  // TOOL 2: Modyfikowanie planu

  private async modifyPlan(
    raw: unknown
  ): Promise<string> {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    console.log('[ElevenLabs] modify_plan', raw);

    if (!this.isRecord(raw)) {
      return this.failure('Nieprawidłowe parametry.');
    }

    const kind = raw['kind'];

    if (
      kind !== 'nearby' &&
      kind !== 'early' &&
      kind !== 'indoor'
    ) {
      return this.failure(
        'Dozwolone modyfikacje: nearby, early, indoor.'
      );
    }

    if (!this.store.lastRequest()) {
      return this.failure(
        'Najpierw należy wygenerować plan.'
      );
    }

    if (kind === 'nearby' && !this.store.isMock) {
      return this.failure(
        'Backend nie obsługuje jeszcze opcji bliżej.'
      );
    }

    const modification: Modification = kind;

    const plan = await this.store.modify(modification);

    if (!plan) {
      return this.failure(
        'Nie udało się zmodyfikować planu. Sprawdź ograniczenia czasowe.'
      );
    }

    console.log('[ElevenLabs] Plan modified', plan);

    return JSON.stringify({
      success: true,
      mock: this.store.isMock,
      modification,
      plan,
    });
  }

  // TOOL 3: Odczytywanie aktualnego planu

  private getCurrentPlan(): string {
    if (this.preferences.onboardingOpen() || this.cancelStart) {
      return this.failure('Zakończ edycję preferencji i rozpocznij rozmowę ponownie.');
    }

    console.log('[ElevenLabs] get_current_plan');

    const plan = this.store.planSignal();

    if (!plan) {
      return this.failure(
        'Nie wygenerowano jeszcze planu.'
      );
    }

    return JSON.stringify({
      success: true,
      mock: this.store.isMock,
      plan,
      request: this.store.lastRequest(),
    });
  }

  // TOOL 4: Tryb seniora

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

  // Metody pomocnicze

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
      mock: this.store.isMock,
      message,
    });
  }
}
