/** Barvy, písmo a rozměry. Paleta je přesně z webu HUGO (web/style.css). */
export const barvy = {
  cream: '#fbf4e6',
  plum: '#241930',
  ink: '#2b1f3b',
  lav: '#8a72d8',
  lavLight: '#c9bdf5',
  pink: '#f59ab3',
  pinkDark: '#e0688f',
  mint: '#5fc9a8',
  peach: '#f7b98a',
  sky: '#8fb7ec',
  white: '#ffffff',
  // odvozené: spodní „ret“ 3D tlačítek a tlumené texty
  lavLip: '#6c55b8',
  lavText: '#554098',
  chyba: '#963751',
  potvrzeni: '#1e6857',
  parentButton: 'rgba(251,244,230,0.12)',
  track: 'rgba(43,31,59,0.06)',
  mintLip: '#3fa586',
  pinkLip: '#c4547a',
  peachLip: '#d9925d',
  skyLip: '#6a93cc',
  plumLip: '#120c19',
  creamLip: '#e8dcc4',
  grey: '#e5dfd3',
  greyLip: '#c9c1b2',
  greyText: '#a49b8c',
  fg2: '#66597a',
  line: 'rgba(43,31,59,0.10)',
  mintLight: '#d4f1e7',
  peachLight: '#fde6d3',
  skyLight: '#dbe8f9',
  pinkLight: '#fde0e8',
  lavPale: '#ece6fb',
} as const;

export type Barva = keyof typeof barvy;

/** Každé vyšetření má svou barvu „světa“ (pozadí cesty, štítky). */
export const barvaVysetreni = {
  odber: { hlavni: barvy.pink, ret: barvy.pinkLip, svetla: barvy.pinkLight },
  ekg: { hlavni: barvy.sky, ret: barvy.skyLip, svetla: barvy.skyLight },
  uzv: { hlavni: barvy.peach, ret: barvy.peachLip, svetla: barvy.peachLight },
} as const;

export const pismo = {
  nadpis: 'Geist_800ExtraBold',
  telo: 'Geist_500Medium',
  teloTucne: 'Geist_600SemiBold',
  mono: 'GeistMono_500Medium',
} as const;

/** letter-spacing −0.03em pro nadpisy */
export const proklad = (velikost: number) => -0.03 * velikost;

export const rozmer = {
  radiusTlacitko: 16,
  radiusKarta: 20,
  ret: 4,
  dotyk: 56,
  okraj: 20,
} as const;

/** Pružina (damping ~12), stejná všude. */
/** Pružina bez překmitu: pohyb dojede a zastaví se, nehoupe se. */
export const pruzina = { damping: 26, stiffness: 260, mass: 0.8 } as const;
