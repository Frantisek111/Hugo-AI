import type { ComponentType } from 'react';
import type { HraId } from '../content/procedures';
import type { HraProps } from './spolecne';
import { KdoSedi } from './Vyber';
import { Pest } from './Pest';
import { Kapky } from './Kapky';
import { Balonek } from './Balonek';
import { Naplast, NalepkyEkg } from './Tahani';
import { Socha } from './Socha';
import { Gel, SundatNalepky } from './Tukani';
import { Ultrazvuk, UtritGel } from './Odkryvani';

export const hry: Record<HraId, ComponentType<HraProps>> = {
  kdoSedi: KdoSedi,
  pest: Pest,
  kapky: Kapky,
  balonek: Balonek,
  naplast: Naplast,
  nalepkyEkg: NalepkyEkg,
  socha: Socha,
  sundatNalepky: SundatNalepky,
  gel: Gel,
  ultrazvuk: Ultrazvuk,
  utritGel: UtritGel,
};
