import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type {
  AppState,
  Configuration,
  Connection,
  Schedule,
  SubmitMessageResponse,
  Task,
} from '../../shared/contracts';
import type { TrustView } from '../../shared/trust';
import { api, apiResponse, errorMessage } from '../lib/api';
import type { ActiveStream } from '../lib/streams';
import { usePageData } from '../hooks/use-page-data';
import {
  browserRecognition,
  useJarvisListener,
  type JarvisEngine,
} from '../hooks/use-jarvis-listener';
import { formatDateTime, formatTime, useDateFormat, type DateFormat } from '../lib/date-format';
import { createJarvisOrb, type JarvisOrb, type OrbMode } from '../lib/jarvis-orb';
import {
  joinDraft,
  readCommands,
  ringStartMs,
  soundsUnfinished,
  waitBeforeSending,
} from '../lib/jarvis-turn';
import {
  jarvisEngine,
  jarvisEngineChange,
  jarvisSendDelay,
  jarvisSendDelayChange,
} from '../lib/jarvis-settings';
import { plainText } from '../lib/markdown';
import { securityCodeIn } from '../../shared/verification-code';

type WaitKind = 'approval' | 'question' | 'verification' | 'payment';
const affirmative =
  /^\s*(s[ií]\b|dale|adelante|listo|ok(ay)?\b|compra|c[oó]mpral|sigue|contin[uú]a|paga|hazlo|procede)|aprobaci[oó]n|apruebo|autoriz/i;
import { money } from '../lib/money';
import { MessageText } from '../components/message';
import {
  JarvisComposer,
  attachmentIcon,
  useJarvisAttachments,
} from '../components/jarvis-composer';
import { Mic, MicOff, VolumeX } from '../components/icons';
import './jarvis.css';

const BrowserHandoff = lazy(() =>
  import('../components/browser-handoff').then((m) => ({ default: m.BrowserHandoff })),
);
const Payment = lazy(() => import('./payment').then((m) => ({ default: m.Payment })));

interface Request {
  id: string;
  text: string;
  files: { name: string; mimeType: string }[];
  appended: boolean;
}

interface Exchange {
  turnIds: string[];
  requests: Request[];
  sentAt: number;
}

interface Playback {
  context: AudioContext;
  analyser: AnalyserNode;
  element: HTMLAudioElement;
  samples: Uint8Array<ArrayBuffer>;
}

interface Speech {
  transcription: boolean;
  synthesis: boolean;
  speechVoice?: string | null;
  defaultVoice?: string;
}

interface Clip {
  url: string;
  text: string;
}

interface Link {
  id: string;
  d: string;
  active: boolean;
}

const orbLabels: Record<OrbMode, string> = {
  standby: 'En espera',
  listening: 'Escuchando',
  thinking: 'Pensando',
  speaking: 'Hablando',
};
const settleMs = 400;
const unseenTurnMs = 20_000;
const cueCount = 4;
const approvalCue = cueCount;
const approvalNotice = 'Necesito tu aprobación para continuar.';
const cueDelayMs = 3000;
const wideSize = { width: 1040, height: 700 };
const compactSize = { width: 380, height: 640 };
const smallestWideScale = 0.75;
const spokenCharsPerSecond = 15;

async function joinWaves(files: File[]) {
  const buffers = await Promise.all(files.map((file) => file.arrayBuffer()));
  const pcm = buffers.reduce((total, buffer) => total + Math.max(0, buffer.byteLength - 44), 0);
  const output = new Uint8Array(44 + pcm);
  output.set(new Uint8Array(buffers[0], 0, 44));
  const view = new DataView(output.buffer);
  view.setUint32(4, output.length - 8, true);
  view.setUint32(40, pcm, true);
  let offset = 44;
  for (const buffer of buffers) {
    output.set(new Uint8Array(buffer, 44), offset);
    offset += Math.max(0, buffer.byteLength - 44);
  }
  return new File([output], 'jarvis.wav', { type: 'audio/wav' });
}

function Typed({ text, delay = 0 }: { text: string; delay?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text.length);
      return;
    }
    let timer = 0;
    const start = window.setTimeout(() => {
      timer = window.setInterval(() => {
        setShown((count) => {
          if (count + 1 >= text.length) window.clearInterval(timer);
          return Math.min(text.length, count + 1);
        });
      }, 26);
    }, delay);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [delay, text]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{text.slice(0, shown)}</span>
    </>
  );
}

function Clock({ dateFormat }: { dateFormat: DateFormat }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="jarvis-clock">
      <time dateTime={new Date(now).toISOString()}>
        {formatTime(now, dateFormat, { seconds: true })}
      </time>
      <span className="jarvis-label">
        {new Intl.DateTimeFormat(dateFormat.locale, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: dateFormat.timeZone,
        }).format(now)}
      </span>
    </div>
  );
}

function Card({
  title,
  index,
  link,
  count,
  alert,
  active,
  live,
  pulse,
  className,
  children,
}: {
  title: string;
  index: number;
  link: string;
  count?: number;
  alert?: boolean;
  active?: boolean;
  live?: boolean;
  pulse?: string | number;
  className?: string;
  children: ReactNode;
}) {
  const [flash, setFlash] = useState(0);
  const seen = useRef(pulse);
  useEffect(() => {
    if (pulse === seen.current) return;
    seen.current = pulse;
    if (!active) return;
    setFlash((value) => value + 1);
    const timer = setTimeout(() => setFlash(0), 950);
    return () => clearTimeout(timer);
  }, [pulse, active]);
  return (
    <section
      className={`jarvis-card${alert ? ' jarvis-alert' : ''}${active ? ' jarvis-on' : ''}${live && active ? ' jarvis-live' : ''}${className ? ` ${className}` : ''}`}
      aria-label={title}
      data-link={link}
      style={{ '--i': index } as CSSProperties}
    >
      <h2>
        <span className="jarvis-label">
          <Typed text={title} delay={500 + index * 140} />
        </span>
        {count !== undefined && count > 0 && <em>{count}</em>}
      </h2>
      {children}
      {flash > 0 && <i key={flash} className="jarvis-flash" aria-hidden="true" />}
    </section>
  );
}

function Empty({
  source,
  children,
}: {
  source?: { data: unknown; loading: boolean; error: string };
  children: string;
}) {
  return (
    <p className="jarvis-empty">
      {source && source.data === null
        ? source.error
          ? 'No disponible ahora.'
          : source.loading
            ? 'Cargando…'
            : children
        : children}
    </p>
  );
}

function FileChips({ files }: { files: { name: string; mimeType: string }[] }) {
  if (!files.length) return null;
  return (
    <ul className="jarvis-files">
      {files.map((file, index) => {
        const Icon = attachmentIcon(file.mimeType);
        return (
          <li key={`${file.name}-${index}`}>
            <Icon size={14} aria-hidden="true" />
            <span>{file.name}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function Jarvis({
  state,
  streams,
  connected,
  refresh,
}: {
  state: AppState;
  streams: Record<string, ActiveStream>;
  connected: boolean;
  refresh(): Promise<void>;
}) {
  const userFormat = useDateFormat();
  const dateFormat = useMemo(() => ({ ...userFormat, locale: 'es' }), [userFormat]);
  const [micOpen, setMicOpen] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [settling, setSettling] = useState(false);
  const [sending, setSending] = useState(0);
  const [exchange, setExchange] = useState<Exchange>();
  const [notice, setNotice] = useState('');
  const [speech, setSpeech] = useState<Speech>();
  const [spoken, setSpoken] = useState('');
  const [latency, setLatency] = useState<number>();
  const [unseenExpired, setUnseenExpired] = useState(false);
  const [links, setLinks] = useState<Link[]>([]);
  const [webgl, setWebgl] = useState(true);
  const [draft, setDraft] = useState('');
  const [interim, setInterim] = useState('');
  const [hold, setHold] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [transcribing, setTranscribing] = useState(0);
  const [enginePreference, setEnginePreference] = useState<JarvisEngine>(jarvisEngine);
  const [sendDelay, setSendDelay] = useState(jarvisSendDelay);
  const [fit, setFit] = useState({ compact: false, scale: 1, width: 0, height: 0 });
  const [engineFailure, setEngineFailure] = useState('');
  const tasks = usePageData<Task[]>('/api/tasks');
  const schedules = usePageData<Schedule[]>('/api/schedules');
  const apps = usePageData<Connection[]>('/api/apps');
  const trust = usePageData<TrustView>('/api/trust');
  const configuration = usePageData<Configuration>('/api/configuration');
  const files = useJarvisAttachments(setNotice);
  const playback = useRef<Playback | null>(null);
  const queue = useRef<Clip[]>([]);
  const queued = useRef(new Set<string>());
  const cues = useRef<string[]>([]);
  const cueLoad = useRef<AbortController | null>(null);
  const cueTimer = useRef(0);
  const lastCue = useRef(-1);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const orbButton = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const renderer = useRef<JarvisOrb | null>(null);
  const spokenText = useRef<HTMLSpanElement>(null);
  const sentAt = useRef<number | null>(null);
  const announced = useRef<Set<string> | null>(null);
  const tilt = useRef(0);
  const typingAt = useRef(0);
  const ended = useRef(() => {});
  const readLevel = useRef<() => number>(() => 0);
  const draftRef = useRef('');
  const composerRef = useRef('');
  const pastePrefix = useRef('');
  const phraseAudio = useRef<File[]>([]);
  const transcripts = useRef(Promise.resolve());
  const threadRef = useRef(state);
  threadRef.current = state;
  draftRef.current = draft;
  composerRef.current = composerText;
  const dictation = Boolean(composerText.trim()) || files.attachments.length > 0;
  const dictationRef = useRef(dictation);
  dictationRef.current = dictation;
  const engine: JarvisEngine =
    enginePreference === 'browser' && browserRecognition() && !engineFailure ? 'browser' : 'local';

  useEffect(() => {
    const controller = new AbortController();
    api<Speech>('/api/speech', { signal: controller.signal })
      .then(setSpeech)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setNotice(`No se pudo leer la configuración de voz: ${errorMessage(cause)}`);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => jarvisEngineChange(setEnginePreference), []);
  useEffect(() => jarvisSendDelayChange(setSendDelay), []);

  useLayoutEffect(() => {
    const frame = root.current;
    if (!frame) return;
    const measure = () => {
      const { width, height } = frame.getBoundingClientRect();
      if (!width || !height) return;
      const wide = Math.min(1, width / wideSize.width, height / wideSize.height);
      const compact = wide < smallestWideScale;
      const scale = compact
        ? Math.min(1, width / compactSize.width, height / compactSize.height)
        : wide;
      setFit((current) =>
        current.compact === compact &&
        current.scale === scale &&
        current.width === width &&
        current.height === height
          ? current
          : { compact, scale, width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const ensurePlayback = useCallback(() => {
    if (playback.current) {
      void playback.current.context.resume().catch(() => {});
      return playback.current;
    }
    const element = new Audio();
    element.addEventListener('ended', () => ended.current());
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaElementSource(element).connect(analyser);
    analyser.connect(context.destination);
    playback.current = {
      context,
      analyser,
      element,
      samples: new Uint8Array(new ArrayBuffer(analyser.fftSize)),
    };
    return playback.current;
  }, []);

  const finishSpeaking = useCallback(() => {
    setSpeaking(false);
    setSettling(true);
  }, []);

  const playNext = useCallback(() => {
    const clip = queue.current.shift();
    if (!clip) {
      finishSpeaking();
      return;
    }
    const player = ensurePlayback();
    player.element.src = clip.url;
    if (clip.text) setSpoken(clip.text);
    setSpeaking(true);
    player.element.play().catch((cause: unknown) => {
      setNotice(`No se pudo reproducir la respuesta: ${errorMessage(cause)}`);
      queue.current = [];
      finishSpeaking();
    });
  }, [ensurePlayback, finishSpeaking]);

  const silence = useCallback(() => {
    queue.current = [];
    playback.current?.element.pause();
    finishSpeaking();
  }, [finishSpeaking]);

  ended.current = playNext;

  /* Una sola ventana de JARVIS a la vez. Si se abre o se usa otra pestaña con
     JARVIS (por ejemplo la que deja abierta el inicio de sesión de una app),
     la ventana anterior cierra el micrófono, se calla y queda en reposo. */
  const pageId = useRef(crypto.randomUUID());
  const [elsewhere, setElsewhere] = useState(false);
  const claim = useRef<() => void>(() => {});
  useEffect(() => {
    let stopped = false;
    const settle = (activeId: string) => {
      if (stopped) return;
      const mine = activeId === pageId.current;
      setElsewhere(!mine);
      if (!mine) {
        setMicOpen(false);
        silence();
      }
    };
    const call = (path: string) =>
      api<{ active: string }>(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pageId: pageId.current }),
      })
        .then((result) => settle(result.active))
        .catch(() => {});
    claim.current = () => void call('/api/jarvis/claim');
    const onFocus = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) claim.current();
    };
    claim.current();
    const beat = window.setInterval(() => void call('/api/jarvis/beat'), 2500);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      stopped = true;
      window.clearInterval(beat);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [silence]);

  useEffect(() => {
    if (!speech?.synthesis || cueLoad.current) return;
    const controller = new AbortController();
    cueLoad.current = controller;
    void (async () => {
      for (let cue = 0; cue <= approvalCue; cue++) {
        const response = await apiResponse('/api/speech/cue', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cue }),
          signal: controller.signal,
        });
        if (!response.ok) return;
        cues.current.push(URL.createObjectURL(await response.blob()));
      }
    })().catch(() => {});
  }, [speech?.synthesis]);

  const playCue = useCallback(() => {
    const fillers = Math.min(cueCount, cues.current.length);
    if (!fillers || playback.current?.element.paused === false) return;
    let cue = Math.floor(Math.random() * fillers);
    if (cue === lastCue.current) cue = (cue + 1) % fillers;
    lastCue.current = cue;
    queue.current.unshift({ url: cues.current[cue], text: '' });
    playNext();
  }, [playNext]);

  useEffect(
    () => () => {
      window.clearTimeout(cueTimer.current);
      cueLoad.current?.abort();
      for (const url of cues.current) URL.revokeObjectURL(url);
      cues.current = [];
      queue.current = [];
      playback.current?.element.pause();
      void playback.current?.context.close().catch(() => {});
      playback.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), settleMs);
    return () => window.clearTimeout(timer);
  }, [settling]);

  const exchangeMessages = useMemo(
    () =>
      exchange
        ? state.messages.filter(
            (message) =>
              message.role === 'assistant' &&
              message.turnId !== null &&
              exchange.turnIds.includes(message.turnId),
          )
        : [],
    [exchange, state.messages],
  );
  /* Lo que llega después desde una tarea en segundo plano («Listo, ya está
     publicado…») también se dice en voz, sin que haya que preguntar. */
  const openedAt = useRef(Date.now());
  const lateVoiced = useRef(new Set<string>());
  const lateVoice = useRef(Promise.resolve());
  useEffect(() => {
    if (!speech?.synthesis) return;
    /* Solo la ventana que está a la vista habla, y solo lo que llega de una
       tarea en segundo plano: las respuestas a lo que tú dijiste ya tienen
       su voz en la ventana donde lo dijiste. */
    if (document.visibilityState !== 'visible' || elsewhere) return;
    const own = new Set(exchange?.turnIds ?? []);
    const background = new Set(
      state.turns.filter((turn) => turn.source !== 'user').map((turn) => turn.id),
    );
    for (const message of state.messages) {
      if (message.role !== 'assistant' || lateVoiced.current.has(message.id)) continue;
      if (Date.parse(message.createdAt) <= openedAt.current) continue;
      if (!message.turnId || own.has(message.turnId) || !background.has(message.turnId)) continue;
      if (message.attachments.some((file) => file.mimeType.startsWith('audio/'))) continue;
      const full = plainText(message.text).replace(/\s+/g, ' ').trim();
      if (!full) continue;
      lateVoiced.current.add(message.id);
      let text = full;
      if (text.length > 300) {
        const cut = text.slice(0, 300);
        const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
        text = end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}…`;
      }
      lateVoice.current = lateVoice.current
        .then(async () => {
          const response = await apiResponse('/api/jarvis/say', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ text, messageId: message.id }),
          });
          if (!response.ok) return;
          queue.current.push({ url: URL.createObjectURL(await response.blob()), text });
          if (playback.current?.element.paused !== false) playNext();
        })
        .catch(() => {});
    }
  }, [elsewhere, exchange, playNext, speech?.synthesis, state.messages, state.turns]);

  const streaming = exchange
    ? Object.values(streams)
        .filter((stream) => exchange.turnIds.includes(stream.turnId))
        .map((stream) => stream.text)
        .join('\n\n')
    : '';

  useEffect(() => {
    if (sentAt.current === null) return;
    if (
      streaming.trim() ||
      exchangeMessages.some((message) => message.text.trim() || message.attachments.length)
    ) {
      setLatency(Date.now() - sentAt.current);
      sentAt.current = null;
      window.clearTimeout(cueTimer.current);
    }
  }, [exchangeMessages, streaming]);

  useEffect(() => {
    let fresh = false;
    for (const message of exchangeMessages) {
      const clips = message.attachments.filter((file) => file.mimeType.startsWith('audio/'));
      const lines = message.audioCaption?.split('\n') ?? [];
      for (const [index, file] of clips.entries()) {
        if (queued.current.has(file.id)) continue;
        queued.current.add(file.id);
        fresh = true;
        queue.current.push({
          url: file.url,
          text: (lines[index] ?? (clips.length === 1 ? plainText(message.text) : '')).trim(),
        });
      }
    }
    if (fresh && !speaking) playNext();
  }, [exchangeMessages, playNext, speaking]);

  const [deciding, setDeciding] = useState<string | null>(null);
  const [hiddenTakeover, setHiddenTakeover] = useState<string | null>(null);
  const replyTargetRef = useRef<string | null>(null);
  const pendingPaymentRef = useRef<string | null>(null);
  const verificationRef = useRef<string[]>([]);
  verificationRef.current = (state.verificationRequests ?? []).map((request) => request.id);
  const submit = useCallback(
    async (
      text: string,
      attachments: { id: string; name: string; mimeType: string }[],
      extra?: {
        replyToMessageId: string;
        approvalAnswer: { approvalId: string; approved: boolean };
      },
    ) => {
      const message = text.trim();
      if (!message && !attachments.length) return;
      /* Con un pago abierto, un «adelante» no se envía: un mensaje nuevo
         cerraría la solicitud de pago. El pago se aprueba en su formulario. */
      if (!extra && pendingPaymentRef.current && affirmative.test(message) && message.length < 60) {
        setNotice('Para pagar, toca «Revisar pago» en «Esperando por ti».');
        void apiResponse('/api/jarvis/say', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            text: 'Para pagar, toca Revisar pago y escribe el código de seguridad de tu tarjeta.',
            messageId: `pago-${Date.now()}`,
          }),
        })
          .then(async (response) => {
            if (!response.ok) return;
            queue.current.push({ url: URL.createObjectURL(await response.blob()), text: '' });
            if (playback.current?.element.paused !== false) playNext();
          })
          .catch(() => {});
        return;
      }
      const current = threadRef.current;
      const audio = phraseAudio.current;
      phraseAudio.current = [];
      const busy = Boolean(
        current.activity?.length ||
        current.turns.some((turn) => turn.status === 'queued' || turn.status === 'running'),
      );
      const request: Request = {
        id: crypto.randomUUID(),
        text: message,
        files: attachments.map(({ name, mimeType }) => ({ name, mimeType })),
        appended: busy,
      };
      setSending((count) => count + 1);
      setNotice('');
      sentAt.current = Date.now();
      window.clearTimeout(cueTimer.current);
      cueTimer.current = window.setTimeout(() => {
        if (sentAt.current !== null) playCue();
      }, cueDelayMs);
      try {
        const result = await api<SubmitMessageResponse>('/api/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            threadId: current.threadId,
            chatClearedAt: current.chatClearedAt ?? null,
            clientMessageId: request.id,
            text: message,
            attachmentIds: attachments.map((file) => file.id),
            jarvis: true,
            ...(extra
              ? extra
              : replyTargetRef.current && !pendingPaymentRef.current
                ? { replyToMessageId: replyTargetRef.current }
                : {}),
            ...(!extra && securityCodeIn(message) && verificationRef.current.length === 1
              ? { verificationRequestId: verificationRef.current[0] }
              : {}),
          }),
        });
        setUnseenExpired(false);
        setExchange((previous) =>
          busy && previous
            ? {
                turnIds: [...previous.turnIds, result.turnId],
                requests: [...previous.requests, request],
                sentAt: Date.now(),
              }
            : { turnIds: [result.turnId], requests: [request], sentAt: Date.now() },
        );
        void refresh().catch(() => {});
        if (audio.length && message) {
          const body = new FormData();
          body.append('transcript', message);
          body.append('file', await joinWaves(audio));
          void apiResponse('/api/jarvis/samples', { method: 'POST', body }).catch(() => {});
        }
      } catch (cause) {
        sentAt.current = null;
        window.clearTimeout(cueTimer.current);
        setNotice(`No se pudo enviar: ${errorMessage(cause)}`);
      } finally {
        setSending((count) => count - 1);
      }
    },
    [playCue, refresh],
  );

  const sendDraft = useCallback(() => {
    const text = draftRef.current;
    draftRef.current = '';
    setDraft('');
    setInterim('');
    setHold(false);
    void submit(text, []);
  }, [submit]);

  const sendComposer = useCallback(() => {
    const ready = files.attachments.filter((item) => item.state === 'ready' && item.artifact);
    if (files.attachments.some((item) => item.state === 'uploading')) return;
    const text = joinDraft(composerRef.current, draftRef.current);
    if (!text.trim() && !ready.length) return;
    void submit(
      text,
      ready.map((item) => ({ id: item.artifact!.id, name: item.name, mimeType: item.mimeType })),
    );
    composerRef.current = '';
    draftRef.current = '';
    setComposerText('');
    setDraft('');
    setHold(false);
    files.clear();
  }, [files, submit]);

  const acceptPhrase = useCallback(
    (raw: string) => {
      const { text, hold: wait, send } = readCommands(raw);
      if (dictationRef.current) {
        if (text) {
          composerRef.current = joinDraft(composerRef.current, text);
          setComposerText(composerRef.current);
        }
        if (send) sendComposer();
        return;
      }
      if (text) {
        draftRef.current = joinDraft(draftRef.current, text);
        setDraft(draftRef.current);
      }
      if (wait) setHold(true);
      if (send) sendDraft();
    },
    [sendComposer, sendDraft],
  );

  const listener = useJarvisListener({
    open: micOpen,
    paused: speaking || settling,
    engine,
    dictation,
    typingAt,
    events: {
      speech: () => {},
      phrase: (file) => {
        if (engine === 'browser') {
          phraseAudio.current.push(file);
          return;
        }
        setTranscribing((count) => count + 1);
        transcripts.current = transcripts.current.then(async () => {
          try {
            const body = new FormData();
            body.append('file', file);
            const { text } = await api<{ text: string }>('/api/jarvis/transcribe', {
              method: 'POST',
              body,
            });
            acceptPhrase(text);
          } catch (cause) {
            setNotice(`No se pudo transcribir: ${errorMessage(cause)}`);
          } finally {
            setTranscribing((count) => count - 1);
          }
        });
      },
      interim: setInterim,
      final: acceptPhrase,
      engineFailed: (reason) => {
        setEngineFailure(reason);
        setNotice(
          `El reconocimiento de voz de Chrome no está disponible (${reason}); uso Whisper en este computador.`,
        );
      },
    },
  });

  useEffect(() => {
    const circle = ring.current;
    const reset = () => circle?.style.setProperty('--progress', '0');
    if (!micOpen || dictation || hold || !draft.trim()) {
      reset();
      return;
    }
    const wait = waitBeforeSending(draft, sendDelay);
    const timer = window.setInterval(() => {
      const quiet =
        listener.state === 'hearing' || interim || transcribing
          ? 0
          : performance.now() - listener.lastVoiceAt.current;
      const progress = Math.max(0, Math.min(1, (quiet - ringStartMs) / (wait - ringStartMs)));
      circle?.style.setProperty('--progress', progress.toFixed(3));
      if (quiet >= wait) {
        window.clearInterval(timer);
        reset();
        sendDraft();
      }
    }, 100);
    return () => {
      window.clearInterval(timer);
      reset();
    };
  }, [
    dictation,
    draft,
    hold,
    interim,
    listener.lastVoiceAt,
    listener.state,
    micOpen,
    sendDelay,
    sendDraft,
    transcribing,
  ]);

  const moveDraftToComposer = () => {
    if (!draftRef.current && !interim) return '';
    const moved = joinDraft(draftRef.current, interim);
    draftRef.current = '';
    setDraft('');
    setInterim('');
    setHold(false);
    return moved;
  };

  const typeInComposer = (value: string) => {
    typingAt.current = performance.now();
    const prefix = pastePrefix.current || moveDraftToComposer();
    pastePrefix.current = '';
    composerRef.current = prefix ? joinDraft(prefix, value) : value;
    setComposerText(composerRef.current);
  };

  const pasteInComposer = () => {
    typingAt.current = performance.now();
    pastePrefix.current = moveDraftToComposer();
  };

  const addFiles = (incoming: File[]) => {
    if (!incoming.length) return;
    const moved = moveDraftToComposer();
    if (moved) {
      composerRef.current = joinDraft(moved, composerRef.current);
      setComposerText(composerRef.current);
    }
    files.add(incoming);
  };

  const dropOnOrb = (event: DragEvent<HTMLButtonElement>) => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    addFiles([...event.dataTransfer.files]);
  };

  useEffect(() => {
    if (!exchange) return;
    const timer = window.setTimeout(
      () => setUnseenExpired(true),
      Math.max(0, exchange.sentAt + unseenTurnMs - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [exchange]);

  const turnPending = Boolean(
    exchange?.turnIds.some((id) => {
      const turn = state.turns.find((item) => item.id === id);
      if (state.activity?.some((item) => item.turnId === id)) return true;
      if (turn) return turn.status === 'queued' || turn.status === 'running';
      return !unseenExpired;
    }),
  );
  const mode: OrbMode = speaking
    ? 'speaking'
    : sending > 0 || turnPending
      ? 'thinking'
      : micOpen && listener.state !== 'off'
        ? 'listening'
        : 'standby';

  readLevel.current = () => {
    const player = playback.current;
    if (speaking && player) {
      player.analyser.getByteTimeDomainData(player.samples);
      let power = 0;
      for (const sample of player.samples) power += ((sample - 128) / 128) ** 2;
      return Math.min(1, Math.sqrt(power / player.samples.length) * 4);
    }
    return micOpen && listener.state !== 'off'
      ? listener.level.current * 0.6
      : mode === 'thinking'
        ? 0.12
        : 0;
  };

  useEffect(() => {
    if (!canvas.current) return;
    const orb = createJarvisOrb(canvas.current, () => readLevel.current());
    if (!orb) {
      setWebgl(false);
      return;
    }
    renderer.current = orb;
    return () => {
      orb.dispose();
      renderer.current = null;
    };
  }, []);

  useEffect(() => {
    renderer.current?.setMode(mode);
  }, [mode]);

  useEffect(() => {
    const target = spokenText.current;
    if (!target) return;
    if (!speaking || !spoken) {
      target.textContent = spoken;
      return;
    }
    const element = playback.current?.element;
    const started = performance.now();
    let frame = 0;
    let shown = -1;
    const step = () => {
      const duration = element?.duration;
      const progress =
        element && Number.isFinite(duration) && duration! > 0
          ? element.currentTime / duration!
          : ((performance.now() - started) / 1000) * (spokenCharsPerSecond / spoken.length);
      const count = Math.min(spoken.length, Math.ceil(spoken.length * Math.min(1, progress)));
      if (count !== shown) {
        shown = count;
        target.textContent = spoken.slice(0, count);
      }
      if (count < spoken.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      target.textContent = spoken;
    };
  }, [speaking, spoken]);

  const toggleMic = () => {
    claim.current();
    ensurePlayback();
    setMicOpen((open) => !open);
  };

  const answer = exchangeMessages
    .map((message) => message.text.trim())
    .filter(Boolean)
    .join('\n\n');

  const working = [
    ...(state.activity ?? [])
      .filter((item) => !item.background || item.taskId)
      .map((item) => ({
        id: item.turnId,
        title:
          item.title ??
          item.step ??
          (item.doing === 'tool' ? 'Usando una herramienta' : 'Pensando'),
        detail: item.title ? item.step : null,
      })),
    ...(tasks.data ?? [])
      .filter(
        (task) =>
          ['queued', 'working', 'waiting'].includes(task.status) &&
          !state.activity?.some((item) => item.taskId === task.id),
      )
      .map((task) => ({ id: task.id, title: task.title, detail: task.now || null })),
  ].slice(0, 5);

  /* Un pago del Baúl se aprueba en el formulario privado de Nod (/payments/…),
     donde se escribe el código de seguridad. JARVIS lo muestra en su tarjeta. */
  const waitingTurns = new Set(
    state.turns.filter((turn) => turn.status === 'waiting').map((turn) => turn.id),
  );
  const paymentOpen = (state.verificationRequests ?? []).some(
    (request) => request.kind === 'payment',
  );
  const paymentMessage = !paymentOpen
    ? undefined
    : [...state.messages]
        .reverse()
        .find(
          (message) =>
            message.role === 'assistant' &&
            message.turnId !== null &&
            waitingTurns.has(message.turnId) &&
            /\/payments\/[A-Za-z0-9_-]+/.test(message.text),
        );
  const pendingPayment = paymentMessage
    ? {
        messageId: paymentMessage.id,
        url: paymentMessage.text.match(/\/payments\/[A-Za-z0-9_-]+/)![0],
        title: (() => {
          const clean = paymentMessage.text.replace(/\\/g, '');
          const amount = clean.match(/([\d.,]+\s*(USD|COP|EUR|US\$|dólares))/i)?.[1];
          const shop = clean.match(/https?:\/\/(?:www\.)?([a-z0-9-]+)\./i)?.[1];
          return `Pago${amount ? ` de ${amount}` : ''}${shop ? ` a ${shop[0].toUpperCase()}${shop.slice(1)}` : ''}`;
        })(),
      }
    : null;
  pendingPaymentRef.current = pendingPayment?.url ?? null;
  /* Lo que pide tu mano (el navegador de Nod o el pago privado) se abre
     dentro de JARVIS, a pantalla completa, con el micrófono al lado. */
  const handoffTurn = state.turns.find(
    (turn) => turn.handoffMessageId && (turn.status === 'waiting' || turn.status === 'running'),
  );
  const paymentId = pendingPayment?.url.split('/').pop() ?? null;
  const takeover = handoffTurn
    ? { kind: 'browser' as const, id: handoffTurn.id }
    : paymentId
      ? { kind: 'payment' as const, id: paymentId }
      : null;
  const takeoverKey = takeover ? `${takeover.kind}:${takeover.id}` : null;
  const shown = takeoverKey !== null && hiddenTakeover !== takeoverKey;
  const openPayment = (_url: string) => setHiddenTakeover(null);

  const waiting = [
    ...new Map(
      [
        ...state.messages
          .filter((message) => message.approval?.state === 'pending')
          .map((message) => ({
            id: message.id,
            title: message.approval!.title,
            detail: 'Aprobación' as string | null,
            kind: 'approval' as WaitKind,
            messageId: message.id,
            approvalId: message.approval!.id,
          })),
        ...(tasks.data ?? [])
          .filter((task) => task.status === 'needs_you')
          .map((task) => ({
            id: task.id,
            title: task.title,
            detail: task.question,
            kind: 'question' as WaitKind,
            messageId: task.questionMessageId ?? null,
            approvalId: null,
          })),
        ...state.messages
          .filter((message) => state.pendingAnswerChoiceMessageIds?.includes(message.id))
          .map((message) => ({
            id: message.id,
            title: plainText(message.text),
            detail: 'Pregunta',
            kind: 'question' as WaitKind,
            messageId: message.id,
            approvalId: null,
          })),
        ...(pendingPayment
          ? [
              {
                id: pendingPayment.messageId,
                title: pendingPayment.title,
                detail:
                  'Toca «Revisar pago» y escribe el código de seguridad de tu tarjeta. No lo digas en voz alta.',
                kind: 'payment' as WaitKind,
                messageId: pendingPayment.messageId,
                approvalId: null,
              },
            ]
          : (state.verificationRequests ?? []).map((request) => ({
              id: request.id,
              title: 'Verificación de pago',
              detail: 'Escribe el código en el recuadro. No lo digas en voz alta.',
              kind: 'verification' as WaitKind,
              messageId: null,
              approvalId: null,
            }))),
      ].map((item) => [item.id, item] as const),
    ).values(),
  ].slice(0, 5);

  /* «Empezar de cero»: lo mismo que /clear en el chat de Nod. Cancela lo que
     estaba pendiente, limpia la conversación y deja el panel vacío. */
  const startOver = () => {
    silence();
    setHiddenTakeover(null);
    void api('/api/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        threadId: threadRef.current.threadId,
        chatClearedAt: threadRef.current.chatClearedAt ?? null,
        clientMessageId: crypto.randomUUID(),
        text: '/clear',
        attachmentIds: [],
      }),
    })
      .then(() => {
        setExchange(undefined);
        setNotice('');
        return refresh();
      })
      .catch((cause: unknown) => setNotice(`No se pudo empezar de cero: ${errorMessage(cause)}`));
  };
  const focusComposer = () =>
    document.querySelector<HTMLTextAreaElement>('.jarvis textarea')?.focus();
  const decide = (id: string, messageId: string, approvalId: string, approved: boolean) => {
    setDeciding(id);
    void submit(approved ? 'Aprobado' : 'Rechazado', [], {
      replyToMessageId: messageId,
      approvalAnswer: { approvalId, approved },
    }).finally(() => setDeciding((current) => (current === id ? null : current)));
  };
  const waitingIds = waiting
    .filter((item) => item.kind !== 'question')
    .map((item) => item.id)
    .join(' ');
  /* Lo que escribas o digas mientras una tarea te pregunta algo va como
     respuesta a esa pregunta, igual que responderla en el chat. */
  const replyTarget =
    [...waiting].reverse().find((item) => item.kind === 'question' && item.messageId)?.messageId ??
    null;
  replyTargetRef.current = replyTarget;
  useEffect(() => {
    if (!tasks.data) return;
    const ids = waitingIds ? waitingIds.split(' ') : [];
    const seen = announced.current;
    announced.current = new Set(ids);
    if (!seen || !ids.some((id) => !seen.has(id))) return;
    const url = cues.current[approvalCue];
    if (url) {
      queue.current.push({ url, text: approvalNotice });
      if (!speaking) playNext();
    } else setSpoken(approvalNotice);
  }, [playNext, speaking, tasks.data, waitingIds]);

  const upcoming = (schedules.data ?? [])
    .filter((schedule) => schedule.enabled && schedule.nextRun)
    .sort((first, second) => Date.parse(first.nextRun!) - Date.parse(second.nextRun!))
    .slice(0, 4);

  const connectedApps = [
    ...new Set(
      (apps.data ?? [])
        .filter((app) => app.connectionId && app.status === 'connected')
        .map((app) => app.name),
    ),
  ];

  const today = trust.data?.month.daily.at(-1);
  const planToday = trust.data?.month.planDaily?.at(-1) ?? 0;
  const planOnly = !!trust.data && !(today ?? 0) && planToday > 0;
  const monthShare =
    trust.data?.limit && trust.data.limit.monthlyUsd > 0
      ? Math.min(1, trust.data.month.spentUsd / trust.data.limit.monthlyUsd)
      : null;
  const voice = (speech?.speechVoice ?? speech?.defaultVoice)?.split(':').at(-1);
  const model = configuration.data?.llmReady ? configuration.data.model : null;
  const lastRequest = exchange?.requests.at(-1);

  const usageActive = (today ?? 0) > 0 || planToday > 0;
  const activeKey = [
    ...(working.length ? ['working'] : []),
    ...(waiting.length ? ['waiting'] : []),
    ...(upcoming.length ? ['scheduled'] : []),
    ...(usageActive ? ['usage'] : []),
    ...(connectedApps.length ? ['apps'] : []),
    ...(exchange ? ['answer'] : []),
  ].join(',');
  const activeLinks = useMemo(() => new Set(activeKey ? activeKey.split(',') : []), [activeKey]);

  useLayoutEffect(() => {
    const area = stage.current;
    const orb = orbButton.current;
    if (!area || !orb) return;
    if (fit.compact) {
      setLinks((current) => (current.length ? [] : current));
      return;
    }
    const scale = fit.scale;
    const measure = () => {
      const box = area.getBoundingClientRect();
      const circle = orb.getBoundingClientRect();
      const center = {
        x: (circle.left + circle.width / 2 - box.left) / scale,
        y: (circle.top + circle.height / 2 - box.top) / scale,
      };
      const radius = ((circle.width / 2) * 0.86) / scale;
      const next: Link[] = [];
      for (const card of area.querySelectorAll<HTMLElement>('[data-link]')) {
        const rect = card.getBoundingClientRect();
        if (!rect.width) continue;
        const left = rect.right < circle.left;
        const right = rect.left > circle.right;
        if (!left && !right) continue;
        const start = {
          x: ((left ? rect.right : rect.left) - box.left) / scale,
          y: (rect.top - box.top) / scale + 22,
        };
        const elbow = start.x + (left ? 22 : -22);
        const angle = Math.atan2(start.y - center.y, elbow - center.x);
        const end = {
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius,
        };
        next.push({
          id: card.dataset.link!,
          d: `M${start.x.toFixed(1)} ${start.y.toFixed(1)}H${elbow.toFixed(1)}L${end.x.toFixed(1)} ${end.y.toFixed(1)}`,
          active: activeLinks.has(card.dataset.link!),
        });
      }
      setLinks((current) =>
        current.length === next.length &&
        current.every(
          (link, index) =>
            link.d === next[index].d &&
            link.active === next[index].active &&
            link.id === next[index].id,
        )
          ? current
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    for (const card of area.querySelectorAll('[data-link]')) observer.observe(card);
    return () => observer.disconnect();
  }, [
    activeLinks,
    working.length,
    waiting.length,
    upcoming.length,
    connectedApps.length,
    answer,
    dictation,
    fit,
  ]);

  const tiltCards = (event: PointerEvent<HTMLDivElement>) => {
    if (tilt.current) return;
    const { clientX, clientY } = event;
    tilt.current = requestAnimationFrame(() => {
      tilt.current = 0;
      for (const card of root.current?.querySelectorAll<HTMLElement>('.jarvis-card') ?? []) {
        if (card.contains(document.activeElement)) continue;
        const rect = card.getBoundingClientRect();
        const x = (clientX - (rect.left + rect.width / 2)) / window.innerWidth;
        const y = (clientY - (rect.top + rect.height / 2)) / window.innerHeight;
        card.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`);
        card.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`);
      }
    });
  };
  const resetTilt = () => {
    for (const card of root.current?.querySelectorAll<HTMLElement>('.jarvis-card') ?? []) {
      card.style.removeProperty('--rx');
      card.style.removeProperty('--ry');
    }
  };
  useEffect(() => () => cancelAnimationFrame(tilt.current), []);

  const status =
    listener.error ||
    notice ||
    (!connected
      ? 'Reconectando con Nod…'
      : engine === 'local' && speech && !speech.transcription
        ? 'La entrada de voz está desactivada. Configúrala en Settings → Voice & audio.'
        : speech && !speech.synthesis
          ? 'No hay una voz configurada, así que las respuestas quedan escritas.'
          : hold
            ? 'En espera: sigue hablando y di «envíalo» cuando termines.'
            : dictation && micOpen
              ? 'Dictado: lo que digas se agrega al recuadro. Enter o «envíalo» para enviar.'
              : draft && micOpen
                ? soundsUnfinished(draft)
                  ? 'Parece que no has terminado; te espero un poco más.'
                  : 'Si te quedas en silencio, lo envío.'
                : mode === 'listening'
                  ? listener.state === 'hearing'
                    ? 'Te estoy oyendo…'
                    : 'Habla cuando quieras.'
                  : mode === 'thinking'
                    ? 'Nod está trabajando en ello. Puedes seguir hablando.'
                    : mode === 'speaking'
                      ? 'Toca la bola para callarlo.'
                      : 'Abre el micrófono o escribe para hablar con Nod.');

  const composer = (
    <JarvisComposer
      text={composerText}
      attachments={files.attachments}
      dictation={dictation}
      compact={fit.compact}
      index={3}
      onType={typeInComposer}
      onPaste={pasteInComposer}
      onFiles={addFiles}
      onRemove={files.remove}
      onSend={sendComposer}
    />
  );

  return (
    <div
      className="jarvis"
      data-mode={mode}
      data-layout={fit.compact ? 'compact' : 'wide'}
      ref={root}
      onPointerMove={tiltCards}
      onPointerLeave={resetTilt}
    >
      {elsewhere && (
        <div className="jarvis-elsewhere" role="dialog" aria-label="JARVIS en otra ventana">
          <p>JARVIS está abierto en otra ventana.</p>
          <button type="button" onClick={() => claim.current()}>
            Usar JARVIS aquí
          </button>
        </div>
      )}
      {shown && takeover && (
        <div className="jarvis-takeover" role="dialog" aria-label="JARVIS necesita tu mano">
          <div className="jarvis-takeover-main">
            <Suspense fallback={null}>
              {takeover.kind === 'browser' ? (
                <BrowserHandoff key={takeover.id} turnId={takeover.id} />
              ) : (
                <Payment id={takeover.id} embedded onClose={() => setHiddenTakeover(takeoverKey)} />
              )}
            </Suspense>
          </div>
          <aside className="jarvis-takeover-side">
            <span className="jarvis-label">J.A.R.V.I.S.</span>
            <p>
              {takeover.kind === 'browser'
                ? 'Tienes el control del navegador. Cuando termines, toca «Return to Nod» y sigo yo.'
                : 'Revisa el total y escribe el código de seguridad de tu tarjeta. No lo digas en voz alta.'}
            </p>
            <button
              type="button"
              className="jarvis-button"
              data-open={micOpen}
              disabled={engine === 'local' && speech?.transcription === false}
              onClick={toggleMic}
            >
              {micOpen ? (
                <Mic size={16} aria-hidden="true" />
              ) : (
                <MicOff size={16} aria-hidden="true" />
              )}
              {micOpen ? 'Cerrar micrófono' : 'Abrir micrófono'}
            </button>
            {speaking && (
              <button type="button" className="jarvis-button jarvis-ghost" onClick={silence}>
                <VolumeX size={16} aria-hidden="true" />
                Callar
              </button>
            )}
            <button
              type="button"
              className="jarvis-button jarvis-ghost"
              onClick={() => setHiddenTakeover(takeoverKey)}
            >
              Volver a JARVIS
            </button>
          </aside>
        </div>
      )}
      <div
        className="jarvis-board"
        style={
          fit.width
            ? {
                width: fit.width / fit.scale,
                height: fit.height / fit.scale,
                transform: `scale(${fit.scale})`,
              }
            : undefined
        }
      >
        <div className="jarvis-scan" aria-hidden="true" />
        <header className="jarvis-top">
          <div className="jarvis-brand">
            <b>
              <Typed text="J.A.R.V.I.S." delay={120} />
            </b>
            <span className="jarvis-label">sobre Nod</span>
          </div>
          <div className="jarvis-pill" aria-hidden="true">
            <i />
            {orbLabels[mode].toUpperCase()}
            {dictation && <span className="jarvis-dictation">Dictado</span>}
          </div>
          <Clock dateFormat={dateFormat} />
        </header>

        <div className="jarvis-stage" ref={stage}>
          <svg className="jarvis-links" aria-hidden="true">
            {links.map((link, index) => (
              <g
                key={link.id}
                className={
                  link.active ? `is-on${link.id === 'waiting' ? ' is-alert' : ''}` : undefined
                }
                style={{ '--i': index } as CSSProperties}
              >
                <path className="jarvis-link" d={link.d} pathLength={1} />
                {link.active && <path className="jarvis-pulse" d={link.d} pathLength={1} />}
              </g>
            ))}
          </svg>

          <div className="jarvis-column jarvis-left">
            <Card
              title="En curso"
              index={0}
              link="working"
              count={working.length}
              active={working.length > 0}
              live
              pulse={working.map((item) => item.id).join()}
            >
              {working.length > 0 ? (
                <ul>
                  {working.map((item) => (
                    <li key={item.id}>
                      <strong>{item.title}</strong>
                      {item.detail && <span>{item.detail}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty source={tasks}>Sin tareas en curso.</Empty>
              )}
            </Card>
            <Card
              title="Esperando por ti"
              index={1}
              link="waiting"
              count={waiting.length}
              alert={waiting.length > 0}
              active={waiting.length > 0}
              pulse={waiting.map((item) => item.id).join()}
            >
              {waiting.length > 0 ? (
                <ul>
                  {waiting.map((item) => (
                    <li key={item.id}>
                      <strong>{item.title}</strong>
                      {item.detail && <span>{item.detail}</span>}
                      {item.kind === 'approval' && item.messageId && item.approvalId ? (
                        <div className="jarvis-decide">
                          <button
                            type="button"
                            className="jarvis-approve"
                            disabled={deciding === item.id}
                            onClick={() => decide(item.id, item.messageId!, item.approvalId!, true)}
                          >
                            Aprobar
                          </button>
                          <button
                            type="button"
                            disabled={deciding === item.id}
                            onClick={() =>
                              decide(item.id, item.messageId!, item.approvalId!, false)
                            }
                          >
                            Rechazar
                          </button>
                        </div>
                      ) : item.kind === 'payment' && pendingPayment ? (
                        <div className="jarvis-decide">
                          <button
                            type="button"
                            className="jarvis-approve"
                            onClick={() => openPayment(pendingPayment.url)}
                          >
                            Revisar pago
                          </button>
                        </div>
                      ) : (
                        <div className="jarvis-decide">
                          {takeover?.kind === 'browser' && (
                            <button
                              type="button"
                              className="jarvis-approve"
                              onClick={() => setHiddenTakeover(null)}
                            >
                              Abrir navegador
                            </button>
                          )}
                          <button type="button" onClick={focusComposer}>
                            {item.kind === 'verification' ? 'Escribir el código' : 'Responder'}
                          </button>
                          <small>o dímelo por voz</small>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty source={tasks}>Nada esperando tu aprobación.</Empty>
              )}
            </Card>
            <Card
              title="Programadas"
              index={2}
              link="scheduled"
              count={upcoming.length}
              active={upcoming.length > 0}
              pulse={upcoming.map((schedule) => schedule.id).join()}
            >
              {upcoming.length > 0 ? (
                <ul>
                  {upcoming.map((schedule) => (
                    <li key={schedule.id}>
                      <strong>{schedule.title}</strong>
                      <span>
                        {formatDateTime(schedule.nextRun!, dateFormat, { weekday: true })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty source={schedules}>Sin tareas programadas.</Empty>
              )}
            </Card>
            {!fit.compact && composer}
          </div>

          <div className="jarvis-center">
            {fit.compact && waiting[0] && (
              <div className="jarvis-approval">
                <strong>{waiting[0].title}</strong>
                {waiting[0].kind === 'approval' && waiting[0].messageId && waiting[0].approvalId ? (
                  <div className="jarvis-decide">
                    <button
                      type="button"
                      className="jarvis-approve"
                      disabled={deciding === waiting[0].id}
                      onClick={() =>
                        decide(waiting[0].id, waiting[0].messageId!, waiting[0].approvalId!, true)
                      }
                    >
                      Aprobar
                    </button>
                    <button
                      type="button"
                      disabled={deciding === waiting[0].id}
                      onClick={() =>
                        decide(waiting[0].id, waiting[0].messageId!, waiting[0].approvalId!, false)
                      }
                    >
                      Rechazar
                    </button>
                  </div>
                ) : waiting[0].kind === 'payment' && pendingPayment ? (
                  <div className="jarvis-decide">
                    <button
                      type="button"
                      className="jarvis-approve"
                      onClick={() => openPayment(pendingPayment.url)}
                    >
                      Revisar pago
                    </button>
                  </div>
                ) : (
                  <small>Respóndeme por voz o escribe aquí.</small>
                )}
              </div>
            )}
            <button
              type="button"
              className="jarvis-orb"
              ref={orbButton}
              aria-label={speaking ? 'Callar' : `JARVIS: ${orbLabels[mode].toLowerCase()}`}
              aria-disabled={!speaking}
              onClick={() => {
                if (speaking) silence();
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes('Files')) event.preventDefault();
              }}
              onDrop={dropOnOrb}
            >
              <canvas ref={canvas} aria-hidden="true" />
              {!webgl && <span className="jarvis-fallback" aria-hidden="true" />}
              <svg className="jarvis-ring" viewBox="0 0 100 100" aria-hidden="true">
                <circle ref={ring} cx="50" cy="50" r="46" pathLength={1} />
              </svg>
            </button>
            <p className="jarvis-mode" aria-live="polite">
              <Typed key={mode} text={orbLabels[mode].toUpperCase()} />
              {dictation && <span className="jarvis-dictation">Dictado</span>}
            </p>
            <p className="jarvis-status" role="status">
              {status}
            </p>
            <div className="jarvis-talk" aria-live="polite">
              {draft || interim ? (
                <p className="jarvis-heard" data-live="true">
                  <span className="jarvis-label">Tú</span>
                  <span>
                    {draft}
                    {interim && <em>{`${draft ? ' ' : ''}${interim}`}</em>}
                  </span>
                </p>
              ) : lastRequest ? (
                <div className="jarvis-heard">
                  <span className="jarvis-label">Tú</span>
                  {lastRequest.text && <q>{lastRequest.text}</q>}
                  <FileChips files={lastRequest.files} />
                  {lastRequest.appended && (
                    <span className="jarvis-appended">+ agregado a la tarea</span>
                  )}
                </div>
              ) : null}
              {spoken && (
                <p className="jarvis-spoken">
                  <span className="jarvis-label">Jarvis</span>
                  <span className="sr-only">{spoken}</span>
                  <span ref={spokenText} aria-hidden="true" />
                </p>
              )}
            </div>
            <div className="jarvis-controls">
              <button
                type="button"
                className="jarvis-button"
                data-open={micOpen}
                disabled={engine === 'local' && speech?.transcription === false}
                onClick={toggleMic}
              >
                {micOpen ? (
                  <Mic size={16} aria-hidden="true" />
                ) : (
                  <MicOff size={16} aria-hidden="true" />
                )}
                {micOpen ? 'Cerrar micrófono' : 'Abrir micrófono'}
              </button>
              {(exchange || waiting.length > 0) && !speaking && (
                <button
                  type="button"
                  className="jarvis-button jarvis-ghost"
                  onClick={startOver}
                  title="Cancela lo pendiente y limpia la conversación"
                >
                  Empezar de cero
                </button>
              )}
              {(hold || draft) && micOpen && !dictation && (
                <button type="button" className="jarvis-button jarvis-ghost" onClick={sendDraft}>
                  Enviar ya
                </button>
              )}
              {speaking && (
                <button type="button" className="jarvis-button jarvis-ghost" onClick={silence}>
                  <VolumeX size={16} aria-hidden="true" />
                  Callar
                </button>
              )}
            </div>
            {fit.compact && composer}
            <dl className="jarvis-telemetry">
              {model && (
                <div>
                  <dt>Modelo</dt>
                  <dd>{model}</dd>
                </div>
              )}
              {voice && (
                <div>
                  <dt>Voz</dt>
                  <dd>{voice}</dd>
                </div>
              )}
              <div>
                <dt>Oído</dt>
                <dd>{engine === 'browser' ? 'Chrome es-CO' : 'Whisper local'}</dd>
              </div>
              <div>
                <dt>Última respuesta</dt>
                <dd>
                  {latency === undefined
                    ? '—'
                    : `${(latency / 1000).toLocaleString('es', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`}
                </dd>
              </div>
            </dl>
          </div>

          <div className="jarvis-column jarvis-right">
            <Card
              title="Uso de hoy"
              index={4}
              link="usage"
              active={usageActive}
              pulse={Math.round(((today ?? 0) + planToday) * 100)}
            >
              {trust.data ? (
                <>
                  <p className="jarvis-figure">{money(planOnly ? planToday : (today ?? 0))}</p>
                  <span className="jarvis-caption">
                    {planOnly || (!trust.data.month.spentUsd && trust.data.month.planUsd > 0)
                      ? `Cubierto por tu plan de ChatGPT, a precios de API · ${money(trust.data.month.planUsd)} este mes`
                      : `${money(trust.data.month.spentUsd)} este mes${trust.data.limit ? ` de ${money(trust.data.limit.monthlyUsd)}` : ''}`}
                  </span>
                  {monthShare !== null && (
                    <div className="jarvis-bar">
                      <i style={{ width: `${(monthShare * 100).toFixed(1)}%` }} />
                    </div>
                  )}
                </>
              ) : (
                <Empty source={trust}>Sin datos de uso.</Empty>
              )}
            </Card>
            <Card
              title="Apps conectadas"
              index={5}
              link="apps"
              count={connectedApps.length}
              active={connectedApps.length > 0}
              pulse={connectedApps.join()}
            >
              {connectedApps.length > 0 ? (
                <ul className="jarvis-chips">
                  {connectedApps.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              ) : (
                <Empty source={apps}>Ninguna app conectada.</Empty>
              )}
            </Card>
            <Card
              title="Conversación"
              index={6}
              link="answer"
              className="jarvis-conversation"
              active={!!exchange}
              pulse={`${exchange?.requests.at(-1)?.id ?? ''}:${answer ? 'done' : ''}`}
            >
              {exchange ? (
                <div className="jarvis-exchange">
                  <section>
                    <span className="jarvis-tag">Solicitud</span>
                    {exchange.requests.map((request) => (
                      <div key={request.id} className="jarvis-request">
                        {request.text && <p>{request.text}</p>}
                        <FileChips files={request.files} />
                      </div>
                    ))}
                  </section>
                  <section>
                    <span className="jarvis-tag">Jarvis</span>
                    {answer || streaming ? (
                      <div className="jarvis-answer">
                        <MessageText text={answer || streaming} />
                      </div>
                    ) : (
                      <p className="jarvis-empty">Pensando…</p>
                    )}
                  </section>
                </div>
              ) : (
                <Empty>Aún no hay conversación.</Empty>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
