import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { SpeechService } from './speech.ts';

const sampleLimit = 10;
const recordingBytes = 25 * 1024 * 1024;

function invalid(message: string) {
  return Object.assign(new Error(message), { statusCode: 400 });
}

async function readRecording(request: FastifyRequest) {
  let recording: { bytes: Buffer; mimeType: string; name: string } | undefined;
  const fields: Record<string, string> = {};
  for await (const part of request.parts({
    limits: { fileSize: recordingBytes, files: 1, fields: 2, parts: 3, fieldSize: 64 * 1024 },
  })) {
    if (part.type === 'file') {
      if (part.fieldname !== 'file' || !part.mimetype.startsWith('audio/'))
        throw invalid('Choose an audio recording.');
      const bytes = await part.toBuffer();
      if (part.file.truncated || !bytes.length) throw invalid('Choose a shorter recording.');
      recording = { bytes, mimeType: part.mimetype, name: part.filename || 'voice.wav' };
    } else if (typeof part.value === 'string' && !part.valueTruncated)
      fields[part.fieldname] = part.value;
  }
  if (!recording) throw invalid('Choose an audio recording.');
  return { recording, fields };
}

export function registerJarvis(
  app: FastifyInstance,
  options: { speech: SpeechService; directory: string },
) {
  let writing = Promise.resolve();
  let sequence = 0;
  const keep = (
    recording: { bytes: Buffer; mimeType: string },
    engine: 'browser' | 'whisper',
    transcript: string,
  ) => {
    writing = writing
      .then(async () => {
        await mkdir(options.directory, { recursive: true, mode: 0o700 });
        const at = new Date();
        sequence = (sequence + 1) % 10_000;
        const name = `${at.toISOString().replace(/[:.]/g, '-')}-${String(sequence).padStart(4, '0')}-${engine}`;
        await writeFile(
          join(options.directory, `${name}.${recording.mimeType.includes('wav') ? 'wav' : 'webm'}`),
          recording.bytes,
          { mode: 0o600 },
        );
        await writeFile(
          join(options.directory, `${name}.json`),
          `${JSON.stringify({ at: at.toISOString(), engine, transcript }, null, 2)}\n`,
          { mode: 0o600 },
        );
        const entries = await readdir(options.directory);
        const samples = entries.filter((entry) => entry.endsWith('.json')).sort();
        for (const old of samples.slice(0, Math.max(0, samples.length - sampleLimit))) {
          const base = old.slice(0, -'.json'.length);
          for (const entry of entries.filter((item) => item.startsWith(`${base}.`)))
            await rm(join(options.directory, entry), { force: true });
        }
      })
      .catch(() => {});
  };
  /* Una sola ventana de JARVIS a la vez, decidida aquí y no en el navegador:
     así funciona aunque las ventanas estén en perfiles o navegadores distintos.
     La ventana que se abre, se enfoca o abre el micrófono reclama el turno; las
     demás lo ven en su latido y se apagan solas. */
  let active = { id: '', at: 0 };
  const pageInput = z.object({ pageId: z.string().min(8).max(64) }).strict();
  app.post('/api/jarvis/claim', async (request) => {
    const { pageId } = pageInput.parse(request.body);
    active = { id: pageId, at: Date.now() };
    return { active: active.id };
  });
  app.post('/api/jarvis/beat', async (request) => {
    const { pageId } = pageInput.parse(request.body);
    if (!active.id || Date.now() - active.at > 10_000) active = { id: pageId, at: Date.now() };
    else if (active.id === pageId) active.at = Date.now();
    return { active: active.id };
  });
  /* Solo dice si hay una ventana de JARVIS viva; lo usa el lanzador del Dock
     para traerla al frente en vez de abrir otra. */
  app.get('/api/jarvis/alive', async () => ({ alive: Date.now() - active.at < 8_000 }));
  app.post('/api/jarvis/transcribe', async (request) => {
    const { recording } = await readRecording(request);
    const text = await options.speech.transcribe(recording, undefined, undefined, {
      voiceLanguage: true,
    });
    keep(recording, 'whisper', text);
    return { text };
  });
  app.post('/api/jarvis/samples', async (request) => {
    const { recording, fields } = await readRecording(request);
    keep(
      recording,
      'browser',
      z
        .string()
        .max(20_000)
        .parse(fields.transcript ?? ''),
    );
    return { saved: true };
  });
  return { flush: () => writing };
}

export function speakableText(text: string) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/!?\[([^\]]+)\]\([^)]*\)?/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+\.)[ \t]+/gm, '')
    .replace(/(\*\*|__|`)(.*?)\1/g, '$2')
    .replace(/[*_`#|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function spokenSentences(text: string, final: boolean, limit: number) {
  const start = text.replace(/^\s+/, '');
  const breakAt = start.search(/\n\s*\n/);
  const ended = final || breakAt >= 0;
  const paragraph = speakableText(breakAt >= 0 ? start.slice(0, breakAt) : start);
  const parts = paragraph.match(/[^.!?…]+(?:[.!?…]+["»”)]?|$)/g) ?? [];
  const sentences: string[] = [];
  let length = 0;
  for (const [index, raw] of parts.entries()) {
    const sentence = raw.trim();
    if (!sentence) continue;
    const closed = /[.!?…]["»”)]?$/.test(sentence) || (ended && index === parts.length - 1);
    if (!closed) break;
    if (length + sentence.length + (sentences.length ? 1 : 0) > limit) {
      if (!sentences.length) sentences.push(sentence.slice(0, limit).replace(/\s+\S*$/, ''));
      return { sentences, complete: true };
    }
    sentences.push(sentence);
    length += sentence.length + (sentences.length > 1 ? 1 : 0);
  }
  return { sentences, complete: ended };
}
