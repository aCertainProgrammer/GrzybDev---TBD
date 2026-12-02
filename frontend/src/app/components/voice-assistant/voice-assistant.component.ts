
import {
  Component,
  ChangeDetectionStrategy,
  inject,
  computed,
  OnDestroy
} from '@angular/core';

import { ElevenLabsService } from '../../services/elevenlabs.service';
import { AccessibilityService } from '../../services/accessibility.service';

const translations = {
  pl: {
    title: 'Asystent głosowy',
    description: 'Zaplanuj dzień, rozmawiając z przewodnikiem.',
    ready: 'Gotowy do rozmowy',
    connecting: 'Łączenie z asystentem…',
    disconnecting: 'Zamykanie rozmowy…',
    speaking: 'Asystent mówi',
    listening: 'Asystent słucha',
    start: 'Porozmawiaj z asystentem',
    stop: 'Zakończ rozmowę',
    privacy: 'Rozmowa wymaga dostępu do mikrofonu. Głos jest przetwarzany przez ElevenLabs.',
    transcript: 'Ostatnia wypowiedź:',
    error: 'Wystąpił błąd asystenta głosowego.',
  },

  en: {
    title: 'Voice assistant',
    description: 'Plan your day by talking to your guide.',
    ready: 'Ready to talk',
    connecting: 'Connecting to the assistant…',
    disconnecting: 'Ending the conversation…',
    speaking: 'Assistant is speaking',
    listening: 'Assistant is listening',
    start: 'Talk to the assistant',
    stop: 'End conversation',
    privacy: 'The conversation requires microphone access. Voice is processed by ElevenLabs.',
    transcript: 'Last message:',
    error: 'A voice assistant error occurred.',
  },

  ua: {
    title: 'Голосовий помічник',
    description: 'Сплануйте свій день, спілкуючись із гідом.',
    ready: 'Готовий до розмови',
    connecting: 'Підключення до помічника…',
    disconnecting: 'Завершення розмови…',
    speaking: 'Помічник говорить',
    listening: 'Помічник слухає',
    start: 'Поговорити з помічником',
    stop: 'Завершити розмову',
    privacy: 'Для розмови потрібен доступ до мікрофона. Голос обробляється ElevenLabs.',
    transcript: 'Останнє повідомлення:',
    error: 'Сталася помилка голосового помічника.',
  },
} as const;

@Component({
  selector: 'app-voice-assistant',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,

  template: `
    <section class="panel voice-panel">

      <div class="voice-heading">
        <h2>{{ labels().title }}</h2>

        <p>{{ labels().description }}</p>
      </div>

      <div class="voice-main">
        <div
          class="voice-orb"
          [class.connected]="voice.status() === 'connected'"
          [class.speaking]="
            voice.status() === 'connected' &&
            voice.mode() === 'speaking'
          "
          aria-hidden="true">

          <svg
            width="36"
            height="36"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8">

            <rect x="9" y="2" width="6" height="12" rx="3"/>
            <path d="M5 10v2a7 7 0 0 0 14 0v-2"/>
            <path d="M12 19v3M8 22h8"/>

          </svg>

        </div>

        <p class="status" role="status" aria-live="polite">
          {{ statusLabel() }}
        </p>
      </div>

      @if (voice.transcript()) {

        <div class="transcript" tabindex="0" role="region" [attr.aria-label]="labels().transcript">

          <strong>{{ labels().transcript }}</strong>

          <p>{{ voice.transcript() }}</p>

        </div>

      }

      @if (voice.error()) {

        <p class="error" role="alert">
          {{ labels().error }}
        </p>

      }

      <div class="voice-actions">
        @switch (voice.status()) {

          @case ('disconnected') {

            <p class="hint">
              {{ labels().privacy }}
            </p>

            <button
              type="button"
              class="primary"
              (click)="voice.start()">

              {{ labels().start }}

            </button>

          }

          @case ('connecting') {

            <button type="button" disabled>
              {{ labels().connecting }}
            </button>

          }

          @case ('connected') {

            <button
              type="button"
              class="stop-button"
              (click)="voice.stop()">

              {{ labels().stop }}

            </button>

          }

          @case ('disconnecting') {

            <button type="button" disabled>
              {{ labels().disconnecting }}
            </button>

          }
        }
      </div>

    </section>
  `,

  styles: [`
    :host {
      display: block;
      min-width: 0;
    }

    .voice-panel {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      text-align: center;
      min-width: 0;
    }

    .voice-heading, .voice-main, .voice-actions, .error {
      flex: 0 0 auto;
      min-width: 0;
    }

    .voice-heading h2 { margin: 0 0 0.5rem; }
    .voice-heading p { margin: 0; }

    .voice-main {
      flex: 1 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      padding-block: 0.75rem;
    }

    .voice-orb {
      width: clamp(4rem, 12vh, 6rem);
      max-width: 100%;
      aspect-ratio: 1;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: var(--bg);
      color: var(--accent);
      border: 2px solid var(--border);
      transition: background 180ms ease;
    }

    .voice-orb svg { width: 42%; height: auto; }

    .voice-orb.connected {
      background: #dcfce7;
      color: #166534;
    }

    .voice-orb.speaking {
      background: var(--accent);
      color: white;
      animation: pulse 1.3s infinite;
    }

    .status {
      font-weight: 700;
      margin: 0;
    }

    .voice-actions {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .voice-actions button {
      width: 100%;
      min-width: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .hint {
      font-size: 0.9rem;
      margin: 0;
    }

    .stop-button {
      color: #991b1b;
      border-color: #991b1b;
    }

    .transcript {
      flex: 0 1 auto;
      min-height: 3rem;
      max-height: 8rem;
      overflow: auto;
      padding: 0.75rem;
      background: var(--bg);
      border-radius: 0.5rem;
      text-align: left;
      overflow-wrap: anywhere;
    }

    .transcript p { margin: 0.35rem 0 0; }

    .error {
      color: #991b1b;
      font-weight: 600;
      margin: 0;
    }

    :host-context(.high-contrast) .voice-orb.connected:not(.speaking),
    :host-context(.high-contrast) .stop-button,
    :host-context(.high-contrast) .error {
      color: var(--ink);
      border-color: var(--border);
      background: var(--surface);
    }

    @keyframes pulse {
      0%, 100% {
        box-shadow: 0 0 0 0 #17665c30;
      }

      50% {
        box-shadow: 0 0 0 12px #17665c10;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .voice-orb {
        animation: none !important;
        transition: none;
      }
    }
  `]
})
export class VoiceAssistantComponent implements OnDestroy {

  readonly voice = inject(ElevenLabsService);

  private readonly accessibility = inject(AccessibilityService);

  readonly labels = computed(() =>
    translations[this.accessibility.language()]
  );

  readonly statusLabel = computed(() => {
    const labels = this.labels();

    switch (this.voice.status()) {

      case 'connecting':
        return labels.connecting;

      case 'disconnecting':
        return labels.disconnecting;

      case 'connected':
        return this.voice.mode() === 'speaking'
          ? labels.speaking
          : labels.listening;

      default:
        return labels.ready;
    }
  });

  ngOnDestroy(): void {
    void this.voice.stop();
  }
}
