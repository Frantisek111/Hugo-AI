/** Revize pouze v paměti karty. Cookie patří prohlížeči a po přepnutí v jiné kartě už může být jiná. */
let revize: string | undefined;

export function nastavitPohled(hodnota: string | undefined): void {
  revize = hodnota;
}

export const revizePohledu = () => revize;

export function hlavickyPohledu(puvodni?: HeadersInit): HeadersInit | undefined {
  if (!revize) return puvodni;
  const hlavicky = new Headers(puvodni);
  hlavicky.set('X-Hugo-Pohled', revize);
  return hlavicky;
}

export const jinyPohled = (odpoved: Response) =>
  odpoved.status === 409 && odpoved.headers?.get('X-Hugo-Obnovit-Ucet') === '1';
