import { useEffect, useRef, useState, type RefObject } from 'react';
import type { CaptureFrame } from '../lib/jarvis-capture';
import { savedMicrophone, waveFile } from './use-voice-recorder';

export type JarvisEngine = 'browser' | 'local';
export type ListenerState = 'off' | 'starting' | 'listening' | 'hearing';

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  abort(): void;
  onresult:
    ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export interface JarvisListenerEvents {
  speech(): void;
  phrase(file: File): void;
  interim(text: string): void;
  final(text: string): void;
  engineFailed(reason: string): void;
}

const transcriptionRate = 16_000;
const speechStartMs = 140;
const typingSpeechStartMs = 320;
const typingGuardMs = 450;
const phraseEndMs = 750;
const minimumSpeechMs = 300;
const prerollMs = 300;
const phraseLimitMs = 30_000;
const recognitionLanguage = 'es-CO';
const fatalRecognition = new Set([
  'not-allowed',
  'service-not-allowed',
  'network',
  'language-not-supported',
  'audio-capture',
]);

export function browserRecognition() {
  const scope = window as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

function microphoneError(cause: unknown) {
  if (cause instanceof DOMException) {
    if (cause.name === 'NotAllowedError' || cause.name === 'SecurityError')
      return 'Permite el acceso al micrófono en el navegador o en los ajustes del sistema y vuelve a intentarlo.';
    if (cause.name === 'NotFoundError') return 'Conecta un micrófono y vuelve a intentarlo.';
    if (cause.name === 'NotReadableError')
      return 'El micrófono no está disponible. Revisa que otra app no lo esté usando y vuelve a intentarlo.';
  }
  return `No se pudo abrir el micrófono: ${cause instanceof Error ? cause.message : String(cause)}`;
}

export async function utteranceFile(chunks: Float32Array[], rate: number) {
  const samples = new Float32Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    samples.set(chunk, offset);
    offset += chunk.length;
  }
  const offline = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil((samples.length * transcriptionRate) / rate)),
    transcriptionRate,
  );
  const buffer = offline.createBuffer(1, Math.max(1, samples.length), rate);
  buffer.copyToChannel(samples, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return waveFile((await offline.startRendering()).getChannelData(0));
}

export function useJarvisListener({
  open,
  paused,
  engine,
  dictation,
  typingAt,
  events,
}: {
  open: boolean;
  paused: boolean;
  engine: JarvisEngine;
  dictation: boolean;
  typingAt: RefObject<number>;
  events: JarvisListenerEvents;
}) {
  const [state, setState] = useState<ListenerState>('off');
  const [error, setError] = useState('');
  const level = useRef(0);
  const lastVoiceAt = useRef(0);
  const pausedRef = useRef(paused);
  const openRef = useRef(open);
  const dictationRef = useRef(dictation);
  const handlers = useRef(events);
  pausedRef.current = paused;
  openRef.current = open;
  dictationRef.current = dictation;
  handlers.current = events;

  useEffect(() => {
    level.current = 0;
    if (!open) {
      setState('off');
      return;
    }
    let stopped = false;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let node: AudioWorkletNode | undefined;
    let flush = () => {};
    setState('starting');
    setError('');
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined')
        throw new Error(
          'este navegador no puede escuchar de forma continua. Usa un navegador actual.',
        );
      const device = savedMicrophone();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(device ? { deviceId: { ideal: device } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (stopped) return;
      context = new AudioContext();
      const { default: captureModule } = await import('../lib/jarvis-capture.ts?worker&url');
      if (stopped) return;
      await context.audioWorklet.addModule(captureModule);
      if (stopped) return;
      const rate = context.sampleRate;
      const input = context.createMediaStreamSource(stream);
      node = new AudioWorkletNode(context, 'jarvis-capture', { numberOfOutputs: 0 });
      let noise = 0.004;
      let capturing = false;
      let voicedMs = 0;
      let heardMs = 0;
      let silentMs = 0;
      let lengthMs = 0;
      let preroll: Float32Array[] = [];
      let phrase: Float32Array[] = [];
      const reset = () => {
        capturing = false;
        voicedMs = 0;
        heardMs = 0;
        silentMs = 0;
        lengthMs = 0;
        preroll = [];
        phrase = [];
        setState('listening');
      };
      const finish = (closing = false) => {
        const chunks = phrase;
        const heard = heardMs;
        reset();
        if (heard < minimumSpeechMs) return;
        utteranceFile(chunks, rate).then(
          (file) => {
            if (closing || !stopped) handlers.current.phrase(file);
          },
          () => {
            if (closing || !stopped) setError('No se pudo preparar la grabación. Vuelve a hablar.');
          },
        );
      };
      flush = () => {
        if (capturing && !pausedRef.current) finish(true);
      };
      node.port.addEventListener('message', (event: MessageEvent<CaptureFrame>) => {
        const frame = event.data;
        const frameMs = (frame.length / rate) * 1000;
        if (pausedRef.current) {
          level.current = 0;
          if (capturing || voicedMs) reset();
          return;
        }
        let power = 0;
        for (const sample of frame) power += sample * sample;
        const loudness = Math.sqrt(power / frame.length);
        level.current = Math.min(1, loudness * 14);
        const typing = performance.now() - (typingAt.current ?? 0) < typingGuardMs;
        const loud = loudness > Math.max(0.012, noise * 3) && !(typing && !capturing);
        if (!capturing) {
          preroll.push(frame);
          while (preroll.length * frameMs > prerollMs + frameMs) preroll.shift();
          if (!loud) {
            voicedMs = 0;
            if (!typing) noise = noise * 0.95 + loudness * 0.05;
            return;
          }
          voicedMs += frameMs;
          if (voicedMs < (dictationRef.current ? typingSpeechStartMs : speechStartMs)) return;
          capturing = true;
          phrase = preroll;
          preroll = [];
          lengthMs = phrase.length * frameMs;
          heardMs = voicedMs;
          silentMs = 0;
          lastVoiceAt.current = performance.now();
          setState('hearing');
          handlers.current.speech();
          return;
        }
        phrase.push(frame);
        lengthMs += frameMs;
        if (loud) {
          heardMs += frameMs;
          silentMs = 0;
          lastVoiceAt.current = performance.now();
        } else silentMs += frameMs;
        if (silentMs >= phraseEndMs || lengthMs >= phraseLimitMs) finish();
      });
      node.port.start();
      input.connect(node);
      setState('listening');
    };
    start().catch((cause: unknown) => {
      if (stopped) return;
      setError(microphoneError(cause));
      setState('off');
    });
    return () => {
      if (!openRef.current) flush();
      stopped = true;
      level.current = 0;
      node?.port.close();
      node?.disconnect();
      for (const track of stream?.getTracks() ?? []) track.stop();
      void context?.close().catch(() => {});
    };
  }, [open, typingAt]);

  useEffect(() => {
    const Engine = browserRecognition();
    if (!open || paused || engine !== 'browser' || !Engine) return;
    let active = true;
    let restart = 0;
    let recognition: Recognition | undefined;
    let lastFinal = { text: '', at: 0 };
    const begin = () => {
      if (!active) return;
      recognition = new Engine();
      recognition.lang = recognitionLanguage;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      /* Chrome a veces vuelve a entregar como finales resultados que ya dio
         (o el mismo fragmento corto en cada reinicio): «Jar Jar Jar…». Cada
         índice final se acepta una sola vez y se descarta el fragmento que
         repite exactamente al anterior en menos de 2 s. */
      const done = new Set<number>();
      recognition.onresult = (event) => {
        let interim = '';
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index];
          const text = result[0].transcript.trim();
          if (!text) continue;
          if (result.isFinal) {
            if (done.has(index)) continue;
            done.add(index);
            const now = performance.now();
            const same = text.toLowerCase() === lastFinal.text && now - lastFinal.at < 2000;
            lastFinal = { text: text.toLowerCase(), at: now };
            if (!same) handlers.current.final(text);
          } else interim += `${interim ? ' ' : ''}${text}`;
        }
        handlers.current.interim(interim);
      };
      recognition.onerror = (event) => {
        if (!fatalRecognition.has(event.error)) return;
        active = false;
        handlers.current.engineFailed(event.error);
      };
      recognition.onend = () => {
        handlers.current.interim('');
        if (active) restart = window.setTimeout(begin, 150);
      };
      try {
        recognition.start();
      } catch {
        restart = window.setTimeout(begin, 400);
      }
    };
    begin();
    return () => {
      active = false;
      window.clearTimeout(restart);
      if (recognition) {
        recognition.onend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.abort();
      }
      handlers.current.interim('');
    };
  }, [open, paused, engine]);

  return { state, error, level, lastVoiceAt };
}
