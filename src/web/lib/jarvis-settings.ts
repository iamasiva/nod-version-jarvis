import type { JarvisEngine } from '../hooks/use-jarvis-listener';
import { sendDelayMs, sendDelaySeconds } from './jarvis-turn';

const engineKey = 'nod.jarvisTranscription';
const engineEvent = 'nod:jarvis-transcription';

export function jarvisEngine(): JarvisEngine {
  try {
    return window.localStorage.getItem(engineKey) === 'local' ? 'local' : 'browser';
  } catch {
    return 'browser';
  }
}

export function saveJarvisEngine(engine: JarvisEngine) {
  try {
    window.localStorage.setItem(engineKey, engine);
  } catch {}
  window.dispatchEvent(new CustomEvent(engineEvent, { detail: engine }));
}

export function jarvisEngineChange(listener: (engine: JarvisEngine) => void) {
  const changed = () => listener(jarvisEngine());
  window.addEventListener(engineEvent, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(engineEvent, changed);
    window.removeEventListener('storage', changed);
  };
}

const delayKey = 'nod.jarvisSendDelay';

export function jarvisSendDelay() {
  try {
    const seconds = Number(window.localStorage.getItem(delayKey));
    return sendDelaySeconds.some((value) => value === seconds) ? seconds * 1000 : sendDelayMs;
  } catch {
    return sendDelayMs;
  }
}

export function saveJarvisSendDelay(seconds: number) {
  try {
    window.localStorage.setItem(delayKey, String(seconds));
  } catch {}
  window.dispatchEvent(new CustomEvent(engineEvent));
}

export function jarvisSendDelayChange(listener: (milliseconds: number) => void) {
  const changed = () => listener(jarvisSendDelay());
  window.addEventListener(engineEvent, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(engineEvent, changed);
    window.removeEventListener('storage', changed);
  };
}
