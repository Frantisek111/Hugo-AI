interface Porty {
  readonly web: number;
  readonly api: number;
  readonly brana: number;
}
export function porty(prvni?: string): Porty;
export const PORTY: Porty;
export function overitPorty(cile: Porty): Promise<void>;
