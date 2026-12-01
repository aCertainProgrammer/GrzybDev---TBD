import {
  Component,
  ChangeDetectionStrategy,
  inject,
  computed,
  OnDestroy
} from '@angular/core';

import { ElevenLabsService } from '../../services/elevenlabs.service';

@Component({
  selector: 'app-voice-assistant',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,

  template: `
    <section class="panel voice-panel">

      <h2>Asystent głosowy</h2>

      <p>Zaplanuj dzień, rozmawiając z przewodnikiem.</p>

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

      @switch (voice.status()) {

        @case ('disconnected') {

          <p class="hint">
            Rozmowa wymaga dostępu do mikrofonu.
            Głos jest przetwarzany przez ElevenLabs.
          </p>

          <button
            type="button"
            class="primary"
            (click)="voice.start()">

            Porozmawiaj z asystentem

          </button>

        }

        @case ('connecting') {

          <button type="button" disabled>
            Łączenie…
          </button>

        }

        @case ('connected') {

          <button
            type="button"
            class="stop-button"
            (click)="voice.stop()">

            Zakończ rozmowę

          </button>

          <p class="hint">
            Możesz mówić również podczas
            wypowiedzi asystenta.
          </p>

        }

        @case ('disconnecting') {

          <button type="button" disabled>
            Zamykanie rozmowy…
          </button>

        }
      }

      @if (voice.transcript()) {

        <div class="transcript">

          <strong>Ostatnia wypowiedź:</strong>

          <p>{{ voice.transcript() }}</p>

        </div>

      }

      @if (voice.error()) {

        <p class="error" role="alert">
          {{ voice.error() }}
        </p>

      }

    </section>
  `,

  styles: [`
    .voice-panel {
      text-align: center;
    }

    .voice-orb {
      width: 90px;
      height: 90px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      margin: 20px auto;
      background: var(--bg);
      color: var(--accent);
      border: 2px solid var(--border);
      transition: background 180ms ease;
    }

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
      margin-bottom: 16px;
    }

    .hint {
      font-size: 0.9rem;
      margin: 12px 0;
    }

    .stop-button {
      width: 100%;
      color: #991b1b;
      border-color: #991b1b;
    }

    .transcript {
      margin-top: 16px;
      padding: 12px;
      background: var(--bg);
      border-radius: 8px;
      text-align: left;
      overflow-wrap: anywhere;
    }

    .error {
      color: #991b1b;
      font-weight: 600;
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

  readonly statusLabel = computed(() => {

    switch (this.voice.status()) {

      case 'connecting':
        return 'Łączenie z asystentem…';

      case 'disconnecting':
        return 'Zamykanie rozmowy…';

      case 'connected':
        return this.voice.mode() === 'speaking'
          ? 'Asystent mówi'
          : 'Asystent słucha';

      default:
        return 'Gotowy do rozmowy';
    }
  });

  ngOnDestroy(): void {
    void this.voice.stop();
  }
}