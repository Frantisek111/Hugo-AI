import type { HlasEleven } from '@shared/hlas';

// Jméno hlasu zůstává původní. Volný popis od poskytovatele nemá určený jazyk.
const vlastnosti = new Map(Object.entries({
  female: 'Ženský hlas', male: 'Mužský hlas', neutral: 'Neutrální hlas',
  young: 'mladý', middle_aged: 'středního věku', old: 'starší',
  czech: 'český přízvuk', slovak: 'slovenský přízvuk', ukrainian: 'ukrajinský přízvuk',
  american: 'americký přízvuk', british: 'britský přízvuk', australian: 'australský přízvuk',
  indian: 'indický přízvuk', irish: 'irský přízvuk', german: 'německý přízvuk',
  calm: 'klidný', gentle: 'jemný', friendly: 'přátelský', soft: 'měkký', warm: 'vřelý',
  deep: 'hluboký', clear: 'zřetelný', expressive: 'výrazný', soothing: 'uklidňující',
}));

export function detailyHlasu(hlas: HlasEleven): string {
  return [hlas.pohlavi, hlas.vek, hlas.prizvuk, hlas.popis]
    .map((v) => v && vlastnosti.get(v.trim().toLowerCase().replace(/[ -]/g, '_')))
    .filter(Boolean).join(' · ');
}
