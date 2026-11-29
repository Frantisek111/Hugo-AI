/**
 * Obsah všech lekcí. Jediné místo, kde se mění texty o vyšetřeních.
 * Texty pro dítě odpovídají tomu, co říká medvídek HUGO (PROTOCOL.md, oddíl 7 a 8).
 * Pravidla: pravdivě, nikdy neslibovat, že to nebude bolet, žádné časy v minutách, žádné jehly ani krev v obrázcích.
 * ZDRAVOTNICKÉ FORMULACE PŘED POUŽITÍM ZKONTROLUJÍ SESTRY FN BRNO (viz README.md).
 */
import type { SpriteId } from '../components/sprites';

export type Vysetreni = 'odber' | 'ekg' | 'uzv';

export type HraId =
  | 'kdoSedi'
  | 'pest'
  | 'kapky'
  | 'balonek'
  | 'naplast'
  | 'nalepkyEkg'
  | 'socha'
  | 'sundatNalepky'
  | 'gel'
  | 'ultrazvuk'
  | 'utritGel';

export interface Odpoved {
  text: string;
  ikona: SpriteId;
  spravne?: boolean;
}

export interface Krok {
  id: string;
  /** krátký název na mapě a ve stepperu rodiče */
  nazev: string;
  ikona: SpriteId;
  dite: {
    /** „Co se stane“: přesné znění Huga */
    co: string;
    vidis: string;
    slysis: string;
    citis: string;
    hra: HraId;
    /** co Hugo řekne před hrou */
    hraUvod: string;
  };
  otazka: { text: string; odpovedi: Odpoved[] };
  rodic: {
    co: string;
    jakDlouho: 'chvilku' | 'pár minut';
    tipy: string[];
  };
  /** nálepka do sbírky za dokončený krok */
  nalepka: { nazev: string; ikona: SpriteId };
}

export interface Postup {
  id: Vysetreni;
  nazev: string;
  /** jak o vyšetření mluví dítě: „jdu na …“ */
  kratce: string;
  ikona: SpriteId;
  popisDite: string;
  popisRodic: string;
  kroky: Krok[];
}

export const postupy: Record<Vysetreni, Postup> = {
  odber: {
    id: 'odber',
    nazev: 'Odběr krve',
    kratce: 'odběr krve',
    ikona: 'gumicka',
    popisDite: 'Sestřička si vezme trošku krve z ruky. Krev pak řekne doktorům, jak se máš.',
    popisRodic: 'Odběr krve ze žíly na paži. Dítě sedí na židli nebo u vás na klíně.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'zidle',
        dite: {
          co: 'Sedneš si na židli nebo mamince na klín. Sestřička si prohlédne ruku.',
          vidis: 'Sestřičku a židli',
          slysis: 'Jak ti sestřička řekne ahoj',
          citis: 'Jak si prohlíží tvoji ruku',
          hra: 'kdoSedi',
          hraUvod: 'Kdo bude sedět s tebou? Vyber si.',
        },
        otazka: {
          text: 'Kam si sedneš?',
          odpovedi: [
            { text: 'Na židli nebo na klín', ikona: 'zidle', spravne: true },
            { text: 'Na balónek', ikona: 'balonek' },
          ],
        },
        rodic: {
          co: 'Dítě si sedne na židli nebo k vám na klín. Sestra si prohlédne paži a vybere místo.',
          jakDlouho: 'chvilku',
          tipy: [
            'Mluvte klidně a normálně, dítě čte váš hlas víc než slova.',
            'Nabídněte klín: pevné objetí zezadu dává jistotu.',
            'Řekněte pravdu, kdy to bude: „Teď se jen dívá, píchne to až za chvilku.“',
          ],
        },
        nalepka: { nazev: 'Židlička', ikona: 'zidle' },
      },
      {
        id: 'gumicka',
        nazev: 'Gumička',
        ikona: 'gumicka',
        dite: {
          co: 'Na ruku dostaneš gumičku. Pevně ruku obejme, jako silák. Zatneš pěst.',
          vidis: 'Barevnou gumičku',
          slysis: '„Zatni pěst“',
          citis: 'Ruka je pevně obejmutá',
          hra: 'pest',
          hraUvod: 'Zkus zatnout pěst jako silák. Drž tlačítko, dokud se svaly nenaplní.',
        },
        otazka: {
          text: 'Co uděláš, když dostaneš gumičku?',
          odpovedi: [
            { text: 'Zatnu pěst', ikona: 'pest', spravne: true },
            { text: 'Zamávám', ikona: 'ruka' },
          ],
        },
        rodic: {
          co: 'Sestra stáhne paži nad loktem gumovým škrtidlem a dítě zatne pěst. Tlak je nepříjemný, ale nebolí.',
          jakDlouho: 'chvilku',
          tipy: [
            'Pochvalte sílu: „Jakou máš pevnou pěst!“',
            'Mluvte o něčem hezkém: co bude k svačině, kam půjdete potom.',
          ],
        },
        nalepka: { nazev: 'Silák', ikona: 'pest' },
      },
      {
        id: 'dezinfekce',
        nazev: 'Potření',
        ikona: 'vlocka',
        dite: {
          co: 'Sestřička ruku potře. Je to studené a mokré, trochu to voní jako nemocnice.',
          vidis: 'Tampónek',
          slysis: 'Skoro nic, je to potichu',
          citis: 'Studené a mokré, voní to jako nemocnice',
          hra: 'kapky',
          hraUvod: 'Chytej studené kapičky a vločky! Ťukni na ně.',
        },
        otazka: {
          text: 'Jaké je potření ruky?',
          odpovedi: [
            { text: 'Horké', ikona: 'slunce' },
            { text: 'Studené a mokré', ikona: 'vlocka', spravne: true },
          ],
        },
        rodic: {
          co: 'Sestra místo dezinfikuje. Dezinfekce je studená a výrazně voní.',
          jakDlouho: 'chvilku',
          tipy: [
            'Pojmenujte pocit předem: „Teď to bude studené.“ Překvapení straší víc než chlad.',
            'Držte dítě nebo ho mějte na klíně, ať cítí, že jste u něj.',
          ],
        },
        nalepka: { nazev: 'Vločka', ikona: 'vlocka' },
      },
      {
        id: 'vpich',
        nazev: 'Píchnutí',
        ikona: 'komar',
        dite: {
          co: 'Krátce to píchne, jako komár. Chvilku teče krev do malé zkumavky. Vydržíš bez hnutí a dýcháš s Hugem.',
          vidis: 'Můžeš koukat jinam, třeba na Huga',
          slysis: 'Hugo s tebou dýchá',
          citis: 'Krátké píchnutí, jako komár',
          hra: 'balonek',
          hraUvod: 'Budeme dýchat spolu. Drž prst a nadechuj, balónek roste. Pusť a foukej fůůů.',
        },
        otazka: {
          text: 'Co ti pomůže, když to píchne?',
          odpovedi: [
            { text: 'Dýchat s Hugem', ikona: 'srdce', spravne: true },
            { text: 'Mávat rukou', ikona: 'ruka' },
          ],
        },
        rodic: {
          co: 'Krátký vpich do žíly a odběr do zkumavek. Je důležité, aby dítě drželo ruku v klidu.',
          jakDlouho: 'chvilku',
          tipy: [
            'Neříkejte „nebude to bolet“. Řekněte: „Píchne to jako komár a hned je to pryč.“',
            'Dýchejte s dítětem pomalu nahlas: nádech, výdech „fůůů“.',
            'Pomozte dítěti koukat jinam, pokud si to tak vybralo v plánu.',
            'Nevyhrožujte injekcí ani doktorem, ani teď, ani doma.',
          ],
        },
        nalepka: { nazev: 'Dýchač', ikona: 'balonek' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Náplast a je hotovo! Zasloužíš si medaili.',
          vidis: 'Náplast a medaili',
          slysis: 'Pochvalu od sestřičky',
          citis: 'Náplast na ruce',
          hra: 'naplast',
          hraUvod: 'Nalep náplast na ruku. Chyť ji prstem a přetáhni.',
        },
        otazka: {
          text: 'Co dostaneš na konci?',
          odpovedi: [
            { text: 'Sněhovou kouli', ikona: 'vlocka' },
            { text: 'Náplast', ikona: 'naplast', spravne: true },
          ],
        },
        rodic: {
          co: 'Sestra přitlačí tampon a nalepí náplast. Hotovo.',
          jakDlouho: 'chvilku',
          tipy: [
            'Pochvalte konkrétně: „Moc hezky jsi dýchal/a a držel/a ruku v klidu.“',
            'Připomeňte si, co dítěti pomohlo, a použijte to příště.',
          ],
        },
        nalepka: { nazev: 'Medaile', ikona: 'medaile' },
      },
    ],
  },

  ekg: {
    id: 'ekg',
    nazev: 'EKG',
    kratce: 'EKG',
    ikona: 'vlnka',
    popisDite: 'Přístroj si poslechne tvoje srdíčko a nakreslí jeho vlnky. Nepíchá to.',
    popisRodic: 'Záznam elektrické činnosti srdce. Nebolí, je potřeba hlavně klidně ležet.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'tricko',
        dite: {
          co: 'Sundáš tričko a lehneš si na lehátko.',
          vidis: 'Lehátko a přístroj',
          slysis: 'Sestřička ti řekne, co bude',
          citis: 'Lehátko pod zády',
          hra: 'kdoSedi',
          hraUvod: 'Kdo bude u tebe, až budeš ležet? Vyber si.',
        },
        otazka: {
          text: 'Kam si lehneš?',
          odpovedi: [
            { text: 'Do rakety', ikona: 'raketa' },
            { text: 'Na lehátko', ikona: 'lehatko', spravne: true },
          ],
        },
        rodic: {
          co: 'Dítě se svlékne do půl těla a lehne si na lehátko.',
          jakDlouho: 'chvilku',
          tipy: [
            'Oblečte dítě do trička, které se snadno sundává.',
            'Zůstaňte u hlavy dítěte, ať vás vidí.',
          ],
        },
        nalepka: { nazev: 'Tričko', ikona: 'tricko' },
      },
      {
        id: 'nalepky',
        nazev: 'Nálepky',
        ikona: 'nalepka',
        dite: {
          co: 'Sestřička ti nalepí studené nálepky s kabílky. Na hrudník, ruce a nohy. Nebolí to.',
          vidis: 'Nálepky s kabílky',
          slysis: 'Cvakání kabílků',
          citis: 'Studené nálepky na kůži',
          hra: 'nalepkyEkg',
          hraUvod: 'Pomoz sestřičce. Přetáhni nálepky na kroužky.',
        },
        otazka: {
          text: 'Bolí nálepky?',
          odpovedi: [
            { text: 'Nebolí, jen studí', ikona: 'vlocka', spravne: true },
            { text: 'Pálí', ikona: 'slunce' },
          ],
        },
        rodic: {
          co: 'Sestra nalepí elektrody na hrudník, zápěstí a kotníky a připojí kabely. Nebolí to.',
          jakDlouho: 'chvilku',
          tipy: [
            'Řekněte dopředu, že nálepky studí. Pak dítě nepřekvapí.',
            'Nechte dítě kabílky spočítat, odvede to pozornost.',
          ],
        },
        nalepka: { nazev: 'Nálepkář', ikona: 'nalepka' },
      },
      {
        id: 'lezet',
        nazev: 'Socha',
        ikona: 'vlnka',
        dite: {
          co: 'Chvilku ležíš úplně bez hnutí jako socha. Přístroj kreslí vlnky srdíčka.',
          vidis: 'Vlnky srdíčka na obrazovce',
          slysis: 'Ticho a tichý přístroj',
          citis: 'Ležíš v klidu jako socha',
          hra: 'socha',
          hraUvod: 'Polož telefon na stůl a nehýbej s ním. Když jsi socha, kreslí se vlnky.',
        },
        otazka: {
          text: 'Jak ležíš, když přístroj kreslí?',
          odpovedi: [
            { text: 'Skáču jako raketa', ikona: 'raketa' },
            { text: 'Bez hnutí jako socha', ikona: 'lehatko', spravne: true },
          ],
        },
        rodic: {
          co: 'Přístroj zaznamenává. Dítě má ležet v klidu a nemluvit, jinak se záznam opakuje.',
          jakDlouho: 'chvilku',
          tipy: [
            'Hrajte si na sochu: kdo vydrží déle bez hnutí.',
            'Držte dítě za ruku nebo za nohu, ať se cítí v bezpečí.',
          ],
        },
        nalepka: { nazev: 'Socha', ikona: 'vlnka' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Nálepky dolů a je hotovo!',
          vidis: 'Jak nálepky jdou dolů',
          slysis: '„Hotovo!“',
          citis: 'Trošku to zatahá, jako náplast',
          hra: 'sundatNalepky',
          hraUvod: 'Sundej nálepky. Ťukni na každou.',
        },
        otazka: {
          text: 'Co se stane s nálepkami?',
          odpovedi: [
            { text: 'Půjdou dolů', ikona: 'nalepka', spravne: true },
            { text: 'Zůstanou navždy', ikona: 'hvezda' },
          ],
        },
        rodic: {
          co: 'Sestra sundá elektrody, dítě se obleče. Hotovo.',
          jakDlouho: 'chvilku',
          tipy: ['Pochvalte konkrétně: „Ležel/a jsi úplně jako socha, to bylo skvělé.“'],
        },
        nalepka: { nazev: 'Medaile', ikona: 'medaile' },
      },
    ],
  },

  uzv: {
    id: 'uzv',
    nazev: 'Ultrazvuk',
    kratce: 'ultrazvuk',
    ikona: 'obrazovka',
    popisDite: 'Doktor se podívá do bříška kouzelnou myškou. Na obrazovce uvidí obrázky zevnitř.',
    popisRodic: 'Ultrazvukové vyšetření břicha. Nebolí, gel je studený.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'lehatko',
        dite: {
          co: 'Lehneš si a ukážeš bříško.',
          vidis: 'Lehátko a obrazovku',
          slysis: 'Doktor ti řekne, co bude',
          citis: 'Měkké lehátko',
          hra: 'kdoSedi',
          hraUvod: 'Kdo bude u tebe? Vyber si.',
        },
        otazka: {
          text: 'Co ukážeš doktorovi?',
          odpovedi: [
            { text: 'Ucho', ikona: 'ucho' },
            { text: 'Bříško', ikona: 'bricho', spravne: true },
          ],
        },
        rodic: {
          co: 'Dítě si lehne na lehátko a odhalí břicho.',
          jakDlouho: 'chvilku',
          tipy: ['Posaďte se k hlavě dítěte, ať vás vidí.', 'Mluvte klidně a normálně.'],
        },
        nalepka: { nazev: 'Lehátko', ikona: 'lehatko' },
      },
      {
        id: 'gel',
        nazev: 'Gel',
        ikona: 'gel',
        dite: {
          co: 'Na bříško dají studený gel. Je jako studený puding.',
          vidis: 'Průhledný gel',
          slysis: 'Žbluňk z lahvičky',
          citis: 'Studený jako puding z lednice',
          hra: 'gel',
          hraUvod: 'Ťukej na bříško a mačkej gel. Žbluňk!',
        },
        otazka: {
          text: 'Jaký je gel?',
          odpovedi: [
            { text: 'Studený jako puding', ikona: 'vlocka', spravne: true },
            { text: 'Horký jako čaj', ikona: 'slunce' },
          ],
        },
        rodic: {
          co: 'Na břicho se nanese gel. Je studený, ale neškodný a snadno se utře.',
          jakDlouho: 'chvilku',
          tipy: ['Řekněte předem, že gel studí. Můžete se spolu zasmát, že je to jako puding.'],
        },
        nalepka: { nazev: 'Puding', ikona: 'gel' },
      },
      {
        id: 'vysetreni',
        nazev: 'Myška',
        ikona: 'mys',
        dite: {
          co: 'Doktor jezdí po bříšku hladkou myškou. Na obrazovce jsou obrázky zevnitř. Nebolí to, může to lechtat.',
          vidis: 'Obrázky zevnitř na obrazovce',
          slysis: 'Doktor popisuje, co vidí',
          citis: 'Hladká myška jezdí, může to lechtat',
          hra: 'ultrazvuk',
          hraUvod: 'Jezdi prstem po bříšku a najdi, co je uvnitř!',
        },
        otazka: {
          text: 'Bolí ultrazvuk?',
          odpovedi: [
            { text: 'Pálí', ikona: 'slunce' },
            { text: 'Nebolí, může lechtat', ikona: 'mys', spravne: true },
          ],
        },
        rodic: {
          co: 'Lékař přejíždí sondou po břiše a někdy mírně zatlačí. Dítě může být požádáno, aby se otočilo nebo zadrželo dech.',
          jakDlouho: 'pár minut',
          tipy: [
            'Ukazujte dítěti obrazovku a ptejte se, co tam vidí.',
            'Když to lechtá, smát se je v pořádku.',
          ],
        },
        nalepka: { nazev: 'Myška', ikona: 'mys' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Utřeme gel a je hotovo!',
          vidis: 'Papírový ručník',
          slysis: '„Hotovo!“',
          citis: 'Bříško je zase suché',
          hra: 'utritGel',
          hraUvod: 'Utři gel z bříška. Jezdi prstem sem a tam.',
        },
        otazka: {
          text: 'Co uděláme s gelem?',
          odpovedi: [
            { text: 'Utřeme ho', ikona: 'rucnik', spravne: true },
            { text: 'Necháme ho tam', ikona: 'gel' },
          ],
        },
        rodic: {
          co: 'Gel se utře papírovým ručníkem, dítě se obleče. Hotovo.',
          jakDlouho: 'chvilku',
          tipy: ['Pochvalte konkrétně: „Krásně jsi ležel/a a ukázal/a bříško.“'],
        },
        nalepka: { nazev: 'Medaile', ikona: 'medaile' },
      },
    ],
  },
};

export const poradiVysetreni: Vysetreni[] = ['odber', 'ekg', 'uzv'];

/* ------------------------------------------------------------------ statečný plán */

export const planOtazky = {
  divat: {
    text: 'Budeš se dívat, nebo koukat jinam?',
    moznosti: [
      { id: 'divat', text: 'Budu se dívat', ikona: 'divat', fraze: 'dívá se' },
      { id: 'jinam', text: 'Budu koukat jinam', ikona: 'jinam', fraze: 'kouká jinam' },
    ],
  },
  pomoc: {
    text: 'Co ti pomůže? Vyber jednu nebo dvě věci.',
    moznosti: [
      { id: 'dychat', text: 'Dýchat s Hugem', ikona: 'srdce', fraze: 'dýchá s Hugem' },
      { id: 'pocitat', text: 'Počítat do deseti', ikona: 'deset', fraze: 'počítá do deseti' },
      { id: 'pohadka', text: 'Poslouchat pohádku', ikona: 'kniha', fraze: 'poslouchá pohádku' },
      { id: 'medvidek', text: 'Mačkat medvídka', ikona: 'medvidek', fraze: 'mačká medvídka' },
    ],
  },
  ruka: {
    text: 'Kdo tě bude držet za ruku?',
    moznosti: [
      { id: 'maminka', text: 'Maminka', ikona: 'maminka', fraze: 'maminka drží ruku' },
      { id: 'tatinek', text: 'Tatínek', ikona: 'tatinek', fraze: 'tatínek drží ruku' },
      { id: 'babicka', text: 'Babička', ikona: 'babicka', fraze: 'babička drží ruku' },
      { id: 'dedecek', text: 'Dědeček', ikona: 'dedecek', fraze: 'dědeček drží ruku' },
    ],
  },
} as const satisfies Record<string, { text: string; moznosti: readonly { id: string; text: string; ikona: SpriteId; fraze: string }[] }>;

export interface Plan {
  divat: 'divat' | 'jinam';
  pomoc: string[];
  ruka: string;
}

/** „kouká jinam, dýchá s Hugem, maminka drží ruku“ (max 200 znaků, posílá se medvídkovi) */
export function textPlanu(p: Plan): string {
  const casti = [
    planOtazky.divat.moznosti.find((m) => m.id === p.divat)?.fraze,
    ...p.pomoc.map((id) => planOtazky.pomoc.moznosti.find((m) => m.id === id)?.fraze),
    planOtazky.ruka.moznosti.find((m) => m.id === p.ruka)?.fraze,
  ].filter(Boolean) as string[];
  return casti.join(', ').slice(0, 200);
}

/* ------------------------------------------------------------------ pro rodiče: před návštěvou */

export const predNavstevou = [
  'Oblíbená hračka nebo plyšák',
  'Pití a svačina na potom',
  'Pohodlné triko s krátkým rukávem',
  'Kartička pojišťovny a doporučení od lékaře',
  'Něco na zabavení při čekání (knížka, omalovánky)',
  'Promluvte si doma o tom, co se bude dít, ne až v čekárně',
];

export const obecneTipy = [
  'Zůstaňte v klidu a mluvte normálně.',
  'Držte dítě nebo ho mějte na klíně.',
  'Neříkejte „nebude to bolet“. Řekněte „píchne to jako komár a hned je to pryč“.',
  'Mluvte o něčem hezkém.',
  'Potom chvalte konkrétně, co dítě zvládlo.',
  'Nevyhrožujte injekcí ani doktorem.',
  'Řekněte pravdu, kdy to bude, ne „až potom“, když to je teď.',
];

/** Lačnění, léky, znecitlivující masti: nic nevymýšlíme, jen odkaz na pokyny. */
export const lekarskyPokyn =
  'Lačnění, léky a znecitlivující mast: řiďte se pokyny od lékaře / FN Brno. Když si nejste jistí, zavolejte na pracoviště, kam jdete.';
