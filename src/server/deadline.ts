export function deadline(milliseconds: number, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(milliseconds);
  const limit = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return {
    signal: limit,
    get expired() {
      return timeout.aborted && !signal?.aborted;
    },
    race<T>(work: Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const stop = () => reject(limit.reason);
        if (limit.aborted) {
          work.catch(() => {});
          stop();
          return;
        }
        limit.addEventListener('abort', stop, { once: true });
        work.then(resolve, reject).finally(() => limit.removeEventListener('abort', stop));
      });
    },
  };
}
