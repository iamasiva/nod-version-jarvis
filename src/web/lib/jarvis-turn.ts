export const sendDelaySeconds = [2, 3, 4, 5, 7, 10] as const;
export const sendDelayMs = 3000;
export const unfinishedExtraMs = 4000;
export const ringStartMs = 500;

const holdEnd =
  /(^|[\s,.;:¡!¿?])(esp[eé]ra(me)?|un momento|un segundo|dame un (momento|segundo))[\s.,;:!?…]*$/i;
const holdStart =
  /^[\s¡]*(esp[eé]ra(me)?|un momento|un segundo)(?=$|[.,;:!?…]|\s+(?!(a|al|que|el|la|los|las|un|una|por|hasta|mi|tu|su|me|te|se|lo|le)\s))[\s.,;:!?…]*/i;
const sendWord = /(^|[\s,.;:¡!¿?])env[ií]a(lo|melo)?(\s+ya)?[\s.,;:!?…]*$/i;
const trailing =
  /\b(este|esta|estos|estas|ese|esa|esos|esas|esto|eso|aquello|lo siguiente|siguiente|y|o|pero|que|de|del|para|con|en|el|la|los|las|un|una|unos|unas|mi|mis|tu|tus|su|sus|por|como|cuando|si|porque|entonces|además|primero|luego|también|es decir|o sea)$/;
const demonstrative =
  /\b(este|esta|ese|esa|aquel|aquella)\s+(video|vídeo|archivo|documento|texto|guion|guión|correo|mensaje|enlace|link|audio|foto|imagen|tema|proyecto)$/;
const announcement =
  /\b(te\s+)?(voy|vamos)\s+a\s+(pasar|mandar|enviar|leer|dictar|mostrar|decir|contar|explicar|grabar|compartir)\b|\bte\s+(paso|mando|envío|envio|leo|dicto|cuento|explico|comparto)\b|\b(escucha|mira|fíjate|fijate)\b/;

export function readCommands(phrase: string) {
  let text = phrase.trim();
  let hold = false;
  let send = false;
  if (sendWord.test(text)) {
    send = true;
    text = text.replace(sendWord, '$1').trim();
  }
  if (holdEnd.test(text)) {
    hold = true;
    text = text.replace(holdEnd, '$1').trim();
  }
  if (holdStart.test(text)) {
    hold = true;
    text = text.replace(holdStart, '').trim();
  }
  return { text: text.replace(/[\s,;:]+$/, ''), hold, send };
}

export function soundsUnfinished(draft: string) {
  const text = draft.trim();
  if (!text) return false;
  if (/[,;:]$|\.\.\.$|…$/.test(text)) return true;
  const last = (text.split(/[.!?]\s+/).at(-1) ?? text)
    .toLowerCase()
    .replace(/[.!?…"»”)]+$/, '')
    .trim();
  if (!last) return false;
  if (trailing.test(last) || demonstrative.test(last)) return true;
  const words = last.split(/\s+/);
  return announcement.test(last) && words.length <= 14;
}

export function waitBeforeSending(draft: string, delayMs = sendDelayMs) {
  return delayMs + (soundsUnfinished(draft) ? unfinishedExtraMs : 0);
}

/* Una palabra repetida más de 3 veces seguidas es un fallo del dictado,
   no algo que alguien diga: «Jar Jar Jar Jar Jar» queda en «Jar». */
export function collapseStutter(text: string) {
  return text.replace(/(^|\s)(\S+)(?:\s+\2){3,}(?=\s|$)/giu, '$1$2');
}

export function joinDraft(current: string, addition: string) {
  const next = collapseStutter(addition.trim());
  if (!next) return current;
  if (!current.trim()) return next;
  if (/\n[ \t]*$/.test(current)) return `${current.replace(/[ \t]+$/, '')}${next}`;
  return collapseStutter(`${current.replace(/\s+$/, '')} ${next}`);
}
