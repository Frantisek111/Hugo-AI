/** Limit patří čekající obrazovce. Nativní zápis běží dál a další ho nesmí předběhnout. */
export function sLimitem<T>(prace: Promise<T>): Promise<T> {
  let casovac: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, odmitnout) => {
    casovac = setTimeout(() => odmitnout(new Error('Čekání na úložiště vypršelo')), 12_000);
  });
  return Promise.race([prace, limit]).finally(() => clearTimeout(casovac));
}
