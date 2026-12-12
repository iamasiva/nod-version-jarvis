// Modified for Nod versión Jarvis. Original: https://github.com/n8n-io/nod
import type {
  LocalSpeechControls,
  SpeechProvider,
  SpeechTranscriptionOptions,
} from '../ports/speech.ts';
import type { ProviderUsageEvent } from '../ports/provider-usage.ts';

export interface SpeechRouterInput {
  openAISpeech: SpeechProvider;
  openRouterSpeech: SpeechProvider;
  openRouterTranscription: {
    configured: boolean;
    transcribe(
      audio: { bytes: Uint8Array; mimeType: string; name: string },
      signal?: AbortSignal,
      report?: (usage: ProviderUsageEvent) => void,
      options?: SpeechTranscriptionOptions,
    ): Promise<string>;
  };
  elevenLabsSpeech: SpeechProvider;
  localSpeech: SpeechProvider & LocalSpeechControls;
  selectedVoice(): Promise<string | null>;
}

export function createSpeechRouter({
  openAISpeech,
  openRouterSpeech,
  openRouterTranscription,
  elevenLabsSpeech,
  localSpeech,
  selectedVoice,
}: SpeechRouterInput): SpeechProvider {
  const voices = () => [
    ...(elevenLabsSpeech.configured ? (elevenLabsSpeech.voices ?? []) : []),
    ...(openRouterSpeech.configured ? (openRouterSpeech.voices ?? []) : []),
    ...(openAISpeech.configured ? (openAISpeech.voices ?? []) : []),
    ...(localSpeech.configured ? (localSpeech.voices ?? []) : []),
  ];
  return {
    ...openAISpeech,
    get defaultVoice() {
      return openRouterSpeech.configured
        ? openRouterSpeech.defaultVoice
        : openAISpeech.configured
          ? openAISpeech.defaultVoice
          : elevenLabsSpeech.configured
            ? elevenLabsSpeech.defaultVoice
            : localSpeech.defaultVoice;
    },
    get configured() {
      return (
        openRouterSpeech.configured ||
        openAISpeech.configured ||
        elevenLabsSpeech.configured ||
        localSpeech.configured
      );
    },
    get transcriptionConfigured() {
      return (
        openAISpeech.configured ||
        openRouterTranscription.configured ||
        elevenLabsSpeech.configured ||
        localSpeech.transcriptionConfigured === true
      );
    },
    get voices() {
      return voices();
    },
    refreshVoices: (signal, force) => elevenLabsSpeech.refreshVoices!(signal, force),
    synthesize: (text, signal, report, options) => {
      const selected = options?.voice?.startsWith('local:')
        ? localSpeech
        : options?.voice?.startsWith('elevenlabs-direct:')
          ? elevenLabsSpeech
          : options?.voice?.startsWith('openai:')
            ? openAISpeech
            : options?.voice
              ? openRouterSpeech
              : openRouterSpeech.configured
                ? openRouterSpeech
                : openAISpeech.configured
                  ? openAISpeech
                  : elevenLabsSpeech.configured
                    ? elevenLabsSpeech
                    : localSpeech;
      return selected.synthesize(text, signal, report, options);
    },
    async transcribe(audio, signal, report, options) {
      const voice = await selectedVoice();
      const local = voice?.startsWith('local:');
      signal?.throwIfAborted();
      const spoken = options?.voiceLanguage
        ? voices().find((choice) => choice.id === voice)?.language
        : undefined;
      const language = spoken ? new Intl.Locale(spoken).language : options?.language;
      const settings = language ? { language } : undefined;
      return local
        ? localSpeech.transcribe!(audio, signal, report, settings)
        : voice?.startsWith('elevenlabs-direct:')
          ? elevenLabsSpeech.transcribe!(audio, signal, report, settings)
          : openAISpeech.configured
            ? openAISpeech.transcribe!(audio, signal, report, settings)
            : openRouterTranscription.configured
              ? openRouterTranscription.transcribe(audio, signal, report, settings)
              : elevenLabsSpeech.configured
                ? elevenLabsSpeech.transcribe!(audio, signal, report, settings)
                : localSpeech.transcribe!(audio, signal, report, settings);
    },
  };
}
