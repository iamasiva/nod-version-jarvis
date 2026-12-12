import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import type { Artifact } from '../../shared/contracts';
import { fileBytes } from '../../shared/files';
import { api, errorMessage } from '../lib/api';
import {
  File as FileIcon,
  FileAudio,
  FileImage,
  FileText,
  FileVideo,
  LoaderCircle,
  Paperclip,
  Send,
  X,
} from './icons';

export interface JarvisAttachment {
  id: string;
  name: string;
  mimeType: string;
  state: 'uploading' | 'ready' | 'failed';
  artifact?: Artifact;
  error?: string;
  controller?: AbortController;
}

export function attachmentIcon(mimeType: string) {
  if (mimeType.startsWith('image/')) return FileImage;
  if (mimeType.startsWith('audio/')) return FileAudio;
  if (mimeType.startsWith('video/')) return FileVideo;
  if (mimeType.startsWith('text/') || mimeType.includes('pdf') || mimeType.includes('document'))
    return FileText;
  return FileIcon;
}

export function useJarvisAttachments(onNotice: (message: string) => void) {
  const [attachments, setAttachments] = useState<JarvisAttachment[]>([]);
  const current = useRef(attachments);
  current.current = attachments;
  const queue = useRef(Promise.resolve());
  const change = useCallback((next: JarvisAttachment[]) => {
    current.current = next;
    setAttachments(next);
  }, []);
  const add = useCallback(
    (files: File[]) => {
      const tooLarge = files.filter((file) => file.size > fileBytes);
      if (tooLarge.length)
        onNotice(
          `${tooLarge.map((file) => file.name).join(', ')} supera los ${fileBytes / 1024 / 1024} MB.`,
        );
      const items = files
        .filter((file) => file.size <= fileBytes)
        .map((file) => ({
          file,
          item: {
            id: crypto.randomUUID(),
            name: file.name || 'Archivo',
            mimeType: file.type || 'application/octet-stream',
            state: 'uploading' as const,
            controller: new AbortController(),
          },
        }));
      if (!items.length) return;
      change([...current.current, ...items.map(({ item }) => item)]);
      for (const { file, item } of items)
        queue.current = queue.current.then(async () => {
          if (item.controller.signal.aborted) return;
          try {
            const body = new FormData();
            body.append('file', file);
            const artifact = await api<Artifact>('/api/uploads', {
              method: 'POST',
              body,
              signal: item.controller.signal,
            });
            change(
              current.current.map((value) =>
                value.id === item.id
                  ? { ...value, artifact, state: 'ready', controller: undefined }
                  : value,
              ),
            );
          } catch (cause) {
            if (item.controller.signal.aborted) return;
            change(
              current.current.map((value) =>
                value.id === item.id
                  ? { ...value, state: 'failed', error: errorMessage(cause), controller: undefined }
                  : value,
              ),
            );
          }
        });
    },
    [change, onNotice],
  );
  const remove = useCallback(
    (id: string) => {
      current.current.find((value) => value.id === id)?.controller?.abort();
      change(current.current.filter((value) => value.id !== id));
    },
    [change],
  );
  const clear = useCallback(() => change([]), [change]);
  useEffect(
    () => () => {
      for (const item of current.current) item.controller?.abort();
    },
    [],
  );
  return { attachments, add, remove, clear };
}

export function JarvisComposer({
  text,
  attachments,
  dictation,
  compact,
  index,
  onType,
  onPaste,
  onFiles,
  onRemove,
  onSend,
}: {
  text: string;
  attachments: JarvisAttachment[];
  dictation: boolean;
  compact: boolean;
  index: number;
  onType(text: string): void;
  onPaste(): void;
  onFiles(files: File[]): void;
  onRemove(id: string): void;
  onSend(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const uploading = attachments.some((item) => item.state === 'uploading');
  const ready = Boolean(text.trim()) || attachments.some((item) => item.state === 'ready');
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (ready && !uploading) onSend();
  };
  return (
    <section
      className="jarvis-card jarvis-composer"
      aria-label="Escribir o adjuntar"
      data-link="composer"
      data-dragging={dragging}
      data-compact={compact}
      style={{ '--i': index } as CSSProperties}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        event.stopPropagation();
        setDragging(false);
        onFiles([...event.dataTransfer.files]);
      }}
    >
      <h2>
        <span className="jarvis-label">{dictation ? 'Dictado' : 'Escribir o adjuntar'}</span>
      </h2>
      <textarea
        value={text}
        rows={compact ? 1 : 3}
        placeholder={
          compact ? 'Escribe o arrastra archivos…' : 'Escribe, pega o arrastra archivos aquí…'
        }
        aria-label="Mensaje para Jarvis"
        onChange={(event) => onType(event.target.value)}
        onPaste={(event) => {
          const files = [...event.clipboardData.files];
          if (files.length) {
            event.preventDefault();
            onFiles(files);
          } else onPaste();
        }}
        onKeyDown={keyDown}
      />
      {attachments.length > 0 && (
        <ul className="jarvis-files">
          {attachments.map((item) => {
            const Icon = item.state === 'uploading' ? LoaderCircle : attachmentIcon(item.mimeType);
            return (
              <li key={item.id} data-state={item.state} title={item.error ?? item.name}>
                <Icon size={14} aria-hidden="true" />
                <span>{item.name}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${item.name}`}
                  onClick={() => onRemove(item.id)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="jarvis-composer-actions">
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            onFiles([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          className="jarvis-icon-button"
          aria-label="Adjuntar archivos"
          onClick={() => input.current?.click()}
        >
          <Paperclip size={16} aria-hidden="true" />
        </button>
        <span className="jarvis-hint">Enter envía · Shift+Enter, nueva línea</span>
        <button
          type="button"
          className="jarvis-icon-button jarvis-send"
          aria-label="Enviar"
          disabled={!ready || uploading}
          onClick={onSend}
        >
          <Send size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
