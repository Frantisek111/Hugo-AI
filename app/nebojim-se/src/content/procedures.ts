/**
 * České lekce pro děti a jejich doprovod. Hry ukazují příklady.
 * Texty čekají na odbornou kontrolu pracoviště, viz docs/LEKCE.md.
 * V obrázcích nepoužíváme jehly ani krev.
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
    /** Příklad průběhu, který Hugo čte dítěti. */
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
    /** Zachováno pro původní zobrazení bez odhadu délky. */
    jakDlouho: 'podle průběhu';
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
    popisDite: 'V žilách teče krev. Při odběru jí sestra trochu vezme do zkumavky.',
    popisRodic: 'Ukázka odběru krve ze žíly. Místo odběru a postup u vašeho dítěte upřesní personál.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'zidle',
        dite: {
          co: 'Sestra si prohlédne ruku a hledá žílu. Můžeš se zeptat, co bude dál.',
          vidis: 'židli a stolek s pomůckami',
          slysis: 'pozdrav sestry',
          citis: 'dotek na ruce',
          hra: 'kdoSedi',
          hraUvod: 'Koho si přeješ mít u sebe? Vyber si ve hře.',
        },
        otazka: {
          text: 'Co hledá sestra na ruce?',
          odpovedi: [
            { text: 'Žílu', ikona: 'ruka', spravne: true },
            { text: 'Hvězdičku', ikona: 'hvezda' },
          ],
        },
        rodic: {
          co: 'Sestra vybírá vhodné místo pro odběr. Zeptejte se, kdo může být s dítětem a jak mu můžete pomoci.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zkuste se dítěte zeptat, jestli se chce dívat, nebo raději koukat jinam.'],
        },
        nalepka: { nazev: 'Židlička', ikona: 'zidle' },
      },
      {
        id: 'gumicka',
        nazev: 'Pásek',
        ikona: 'gumicka',
        dite: {
          co: 'Někdy dá sestra kolem paže pružný pásek. Pomáhá jí najít žílu. Když tě pásek tlačí, můžeš jí to říct.',
          vidis: 'pásek kolem paže',
          slysis: 'hlas sestry',
          citis: 'tlak pásku',
          hra: 'pest',
          hraUvod: 'Ve hře podrž prst na tlačítku. Sleduj, jak se plní proužek.',
        },
        otazka: {
          text: 'Co pomáhá sestře najít žílu?',
          odpovedi: [
            { text: 'Knížka', ikona: 'kniha' },
            { text: 'Pásek', ikona: 'gumicka', spravne: true },
          ],
        },
        rodic: {
          co: 'Pružný pásek zvýrazní žílu. Sestra může dítě požádat o sevření ruky v pěst.',
          jakDlouho: 'podle průběhu',
          tipy: ['Ve hře dítě drží tlačítko. Při odběru se řiďte tím, co řekne sestra.'],
        },
        nalepka: { nazev: 'Silák', ikona: 'pest' },
      },
      {
        id: 'dezinfekce',
        nazev: 'Očištění',
        ikona: 'tampon',
        dite: {
          co: 'Před odběrem sestra očistí kůži tam, kde bude odebírat krev.',
          vidis: 'malý tampon',
          slysis: 'šustění obalu',
          citis: 'vlhký dotek na kůži',
          hra: 'kapky',
          hraUvod: 'Ve hře chytej kapky a vločky. Ťukni na ně prstem.',
        },
        otazka: {
          text: 'Co sestra před odběrem očistí?',
          odpovedi: [
            { text: 'Kůži', ikona: 'ruka', spravne: true },
            { text: 'Balónek', ikona: 'balonek' },
          ],
        },
        rodic: {
          co: 'Sestra očistí místo vpichu dezinfekcí. Dítě může překvapit její vůně nebo chlad na kůži.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zeptejte se dítěte, čeho si všimlo. Nechte ho popsat vlastní pocit.'],
        },
        nalepka: { nazev: 'Vločka', ikona: 'vlocka' },
      },
      {
        id: 'vpich',
        nazev: 'Píchnutí',
        ikona: 'balonek',
        dite: {
          co: 'Sestra zavede jehlu do žíly a odebere trochu krve do zkumavky. Může to bolet. Můžeš jí říct, jak ti je.',
          vidis: 'zkumavku v ruce sestry',
          slysis: 'hlas sestry',
          citis: 'píchnutí',
          hra: 'balonek',
          hraUvod: 'Podrž prst na obrazovce a balónek poroste. Pak ho pusť. Když chceš, dýchej se mnou.',
        },
        otazka: {
          text: 'Co ve hře nafukuješ?',
          odpovedi: [
            { text: 'Náplast', ikona: 'naplast' },
            { text: 'Balónek', ikona: 'balonek', spravne: true },
          ],
        },
        rodic: {
          co: 'Vpich může bolet. Někdy je potřeba další pokus.',
          jakDlouho: 'podle průběhu',
          tipy: [
            'Pokud se dítě bojí, můžete říct „Vidím, že máš strach. Co by ti teď pomohlo?“',
            'Pláč je v pořádku. Řekněte sestře, co dítěti obvykle pomáhá.',
          ],
        },
        nalepka: { nazev: 'Dýchač', ikona: 'balonek' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Po vytažení jehly může sestra přitlačit na místo vpichu tampon. Někdy přidá i náplast.',
          vidis: 'tampon nebo náplast',
          slysis: 'šustění papíru',
          citis: 'tlak tamponu',
          hra: 'naplast',
          hraUvod: 'Přetáhni náplast na ruku na obrázku.',
        },
        otazka: {
          text: 'Co ve hře lepíš na ruku?',
          odpovedi: [
            { text: 'Náplast', ikona: 'naplast', spravne: true },
            { text: 'Vločku', ikona: 'vlocka' },
          ],
        },
        rodic: {
          co: 'Po vytažení jehly sestra ošetří místo vpichu. Zeptejte se, co bude potřeba po odběru.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zkuste pojmenovat, co dítě zvládlo. Třeba „Líbilo se mi, jak jsme spolu dýchali.“'],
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
    popisDite: 'Když srdce bije, vysílá malé elektrické signály. Přístroj je umí nakreslit jako vlnky.',
    popisRodic: 'Klidové EKG zaznamenává elektrickou činnost srdce. Tady ukazujeme vyšetření s nalepovacími elektrodami.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'tricko',
        dite: {
          co: 'Při EKG se lékař dívá, jak ti bije srdce. Sestra ti může ukázat přístroj a nálepky.',
          vidis: 'lehátko a přístroj s kabely',
          slysis: 'vysvětlení sestry',
          citis: 'povrch lehátka',
          hra: 'kdoSedi',
          hraUvod: 'Koho si přeješ mít u sebe? Vyber si ve hře.',
        },
        otazka: {
          text: 'Co při EKG sledujeme?',
          odpovedi: [
            { text: 'Oči', ikona: 'oko' },
            { text: 'Srdce', ikona: 'srdce', spravne: true },
          ],
        },
        rodic: {
          co: 'Pro přiložení elektrod je potřeba odkrýt některá místa na těle. Personál vysvětlí, která to budou.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zeptejte se, jak zajistit dítěti soukromí a kdo ho může doprovodit.'],
        },
        nalepka: { nazev: 'Tričko', ikona: 'tricko' },
      },
      {
        id: 'nalepky',
        nazev: 'Nálepky',
        ikona: 'nalepka',
        dite: {
          co: 'Sestra přilepí na kůži malé nálepky. Říká se jim elektrody. Kabely je spojí s přístrojem.',
          vidis: 'nálepky a kabely',
          slysis: 'šustění nálepek',
          citis: 'jak nálepka přilne ke kůži',
          hra: 'nalepkyEkg',
          hraUvod: 'Přetáhni nálepky na kroužky na obrázku.',
        },
        otazka: {
          text: 'Co ve hře představuje elektrodu?',
          odpovedi: [
            { text: 'Nálepka', ikona: 'nalepka', spravne: true },
            { text: 'Vločka', ikona: 'vlocka' },
          ],
        },
        rodic: {
          co: 'Elektrody snímají signály srdce. Při klidovém EKG se obvykle dávají na hrudník, ruce a nohy.',
          jakDlouho: 'podle průběhu',
          tipy: ['Pokud si chce dítě nálepku nejdřív prohlédnout, zeptejte se, zda to půjde.'],
        },
        nalepka: { nazev: 'Nálepkář', ikona: 'nalepka' },
      },
      {
        id: 'lezet',
        nazev: 'Socha',
        ikona: 'vlnka',
        dite: {
          co: 'Přístroj kreslí vlnky. Když se hýbeš, hůř se čtou. Sestra tě může poprosit o klid.',
          vidis: 'čáry na obrazovce',
          slysis: 'hlas sestry',
          citis: 'nálepky na kůži',
          hra: 'socha',
          hraUvod: 'Teď si telefon zahraje na sochu. Polož ho na stůl a sleduj vlnky.',
        },
        otazka: {
          text: 'Co přístroj kreslí?',
          odpovedi: [
            { text: 'Hvězdičky', ikona: 'hvezda' },
            { text: 'Vlnky', ikona: 'vlnka', spravne: true },
          ],
        },
        rodic: {
          co: 'Pohyb může záznam rušit. Personál dítěti ukáže, jakou polohu zaujmout.',
          jakDlouho: 'podle průběhu',
          tipy: ['Pokud je pro dítě těžké zůstat v klidu, řekněte to personálu. Zeptejte se, co by mohlo pomoci.'],
        },
        nalepka: { nazev: 'Socha', ikona: 'vlnka' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Po měření sestra odpojí kabely a sundá nálepky. Jestli tě to tahá nebo bolí, řekni jí to.',
          vidis: 'odlepenou nálepku',
          slysis: 'šustění nálepek',
          citis: 'zatažení za kůži',
          hra: 'sundatNalepky',
          hraUvod: 'Ve hře sundej nálepky. Ťukni na každou z nich.',
        },
        otazka: {
          text: 'Co ve hře sundáváš?',
          odpovedi: [
            { text: 'Nálepky', ikona: 'nalepka', spravne: true },
            { text: 'Tričko', ikona: 'tricko' },
          ],
        },
        rodic: {
          co: 'Odlepování elektrod může být nepříjemné. Dejte dítěti prostor říct, co cítí.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zeptejte se, co dítě překvapilo a co mu pomohlo.'],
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
    popisDite: 'Ultrazvuk umí pomocí zvuku ukázat, jak to vypadá uvnitř těla. Obrázky se objeví na obrazovce.',
    popisRodic: 'Ukázka ultrazvuku přes kůži. Kterou část těla bude tým vyšetřovat a jak se připravit, zjistíte na pracovišti.',
    kroky: [
      {
        id: 'priprava',
        nazev: 'Příprava',
        ikona: 'lehatko',
        dite: {
          co: 'Lékař má v ruce sondu. Sonda vysílá zvuk, který neslyšíme. Můžeš se zeptat, kam ti ji přiloží.',
          vidis: 'sondu a obrazovku',
          slysis: 'hlas lékaře',
          citis: 'povrch lehátka',
          hra: 'kdoSedi',
          hraUvod: 'Koho si přeješ mít u sebe? Vyber si ve hře.',
        },
        otazka: {
          text: 'Co má lékař v ruce?',
          odpovedi: [
            { text: 'Sondu', ikona: 'mys', spravne: true },
            { text: 'Balónek', ikona: 'balonek' },
          ],
        },
        rodic: {
          co: 'Ve hře vyšetřujeme Hugovo bříško. U vašeho dítěte může jít o jiné místo.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zeptejte se, kdo může dítě doprovodit. Personál vám ukáže, co je třeba odkrýt.'],
        },
        nalepka: { nazev: 'Lehátko', ikona: 'lehatko' },
      },
      {
        id: 'gel',
        nazev: 'Gel',
        ikona: 'gel',
        dite: {
          co: 'Mezi sondu a kůži patří gel. Pomáhá, aby byl obrázek dobře vidět. Může být teplý nebo chladit.',
          vidis: 'kapku gelu',
          slysis: 'zvuk při zmáčknutí lahvičky',
          citis: 'kluzký gel na kůži',
          hra: 'gel',
          hraUvod: 'Ve hře ťukej na Hugovo bříško. Přidáš tak kapky gelu.',
        },
        otazka: {
          text: 'Co patří mezi sondu a kůži?',
          odpovedi: [
            { text: 'Nálepka', ikona: 'nalepka' },
            { text: 'Gel', ikona: 'gel', spravne: true },
          ],
        },
        rodic: {
          co: 'Gel pomáhá přenášet zvuk mezi sondou a kůží. Některá pracoviště ho ohřívají.',
          jakDlouho: 'podle průběhu',
          tipy: ['Nechte dítě popsat, jaký je gel na dotek.'],
        },
        nalepka: { nazev: 'Kapka gelu', ikona: 'gel' },
      },
      {
        id: 'vysetreni',
        nazev: 'Sonda',
        ikona: 'mys',
        dite: {
          co: 'Lékař posouvá sondu po kůži a na obrazovce sleduje obrázky. Jestli tě sonda tlačí nebo něco bolí, řekni mu to.',
          vidis: 'obrázky na obrazovce',
          slysis: 'cvakání tlačítek',
          citis: 'tlak sondy',
          hra: 'ultrazvuk',
          hraUvod: 'Ve hře přejeď prstem po Hugově bříšku a odkryj schované srdíčko.',
        },
        otazka: {
          text: 'Kde lékař vidí obrázky ze sondy?',
          odpovedi: [
            { text: 'Na obrazovce', ikona: 'obrazovka', spravne: true },
            { text: 'V knížce', ikona: 'kniha' },
          ],
        },
        rodic: {
          co: 'Lékař může požádat dítě o změnu polohy. Srdíčko ve hře je vymyšlený obrázek.',
          jakDlouho: 'podle průběhu',
          tipy: ['Pokud vás zajímá, co je na obrazovce, zeptejte se lékaře.'],
        },
        nalepka: { nazev: 'Sonda', ikona: 'mys' },
      },
      {
        id: 'hotovo',
        nazev: 'Hotovo',
        ikona: 'medaile',
        dite: {
          co: 'Po vyšetření může na kůži zůstat gel. Dá se otřít třeba papírovým ručníkem.',
          vidis: 'papírový ručník',
          slysis: 'šustění papíru',
          citis: 'jak ručník klouže po kůži',
          hra: 'utritGel',
          hraUvod: 'Ve hře setři gel z Hugova bříška. Přejeď po něm prstem.',
        },
        otazka: {
          text: 'Co ve hře utíráš z Hugova bříška?',
          odpovedi: [
            { text: 'Hvězdičky', ikona: 'hvezda' },
            { text: 'Gel', ikona: 'gel', spravne: true },
          ],
        },
        rodic: {
          co: 'Po vyšetření se zbytky gelu z kůže otřou.',
          jakDlouho: 'podle průběhu',
          tipy: ['Zeptejte se, kdo vám vysvětlí výsledek vyšetření.'],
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
    text: 'Kam se chceš dívat?',
    moznosti: [
      { id: 'divat', text: 'Chci se dívat', ikona: 'divat', fraze: 'se dívat' },
      { id: 'jinam', text: 'Raději jinam', ikona: 'jinam', fraze: 'koukat jinam' },
    ],
  },
  pomoc: {
    text: 'Co chceš zkusit? Vyber jednu nebo dvě věci.',
    moznosti: [
      { id: 'dychat', text: 'Dýchat s Hugem', ikona: 'srdce', fraze: 'dýchat s Hugem' },
      { id: 'pocitat', text: 'Počítat do deseti', ikona: 'deset', fraze: 'počítat do deseti' },
      { id: 'pohadka', text: 'Poslouchat pohádku', ikona: 'kniha', fraze: 'poslouchat pohádku' },
      { id: 'medvidek', text: 'Mačkat medvídka', ikona: 'medvidek', fraze: 'mačkat medvídka' },
    ],
  },
  ruka: {
    text: 'Chceš se s někým držet za ruku? Můžeš říct i ne.',
    moznosti: [
      { id: 'bez', text: 'Bez držení', ikona: 'dite', fraze: 'se držet za ruku' },
      { id: 'jiny', text: 'Někdo jiný', ikona: 'srdce', fraze: 'držet za ruku někoho jiného' },
      { id: 'maminka', text: 'Maminka', ikona: 'maminka', fraze: 'držet za ruku maminku' },
      { id: 'tatinek', text: 'Tatínek', ikona: 'tatinek', fraze: 'držet za ruku tatínka' },
      { id: 'babicka', text: 'Babička', ikona: 'babicka', fraze: 'držet za ruku babičku' },
      { id: 'dedecek', text: 'Dědeček', ikona: 'dedecek', fraze: 'držet za ruku dědečka' },
    ],
  },
} as const satisfies Record<string, { text: string; moznosti: readonly { id: string; text: string; ikona: SpriteId; fraze: string }[] }>;

export interface Plan {
  divat: 'divat' | 'jinam';
  pomoc: string[];
  ruka: string;
}

/** Dítě čte vlastní přání. Rodič, tým a Hugo dostávají stejnou volbu ve třetí osobě. */
export function textPlanu(p: Plan, proDite = false): string {
  const ruka = planOtazky.ruka.moznosti.find((m) => m.id === p.ruka);
  const casti = [
    planOtazky.divat.moznosti.find((m) => m.id === p.divat)?.fraze,
    ...p.pomoc.map((id) => planOtazky.pomoc.moznosti.find((m) => m.id === id)?.fraze),
    ruka?.id === 'bez' ? undefined : ruka?.fraze,
  ].filter(Boolean);
  if (!casti.length) return '';
  const posledni = casti.pop();
  const prani = casti.length ? `${casti.join(', ')} a ${posledni}` : posledni;
  const bezDrzeni = ruka?.id === 'bez' ? `. ${proDite ? 'Nechci' : 'Nechce'} ${ruka.fraze}` : '';
  return `${proDite ? 'Chci' : 'chce'} ${prani}${bezDrzeni}`.slice(0, 200);
}

/* ------------------------------------------------------------------ pro rodiče: před návštěvou */

// Zaškrtnuté položky se ukládají podle pozice. Při změnách zachováme pořadí i význam.
export const predNavstevou = [
  'Oblíbená hračka nebo plyšák',
  'Pití a svačina podle pokynů pracoviště',
  'Pohodlné oblečení',
  'Kartička pojišťovny a případné doporučení od lékaře',
  'Knížka nebo omalovánky na čekání',
  'Společný rozhovor o tom, co dítě při návštěvě čeká',
];

export const obecneTipy = [
  'Zeptejte se dítěte, co už o vyšetření ví a co by chtělo vědět.',
  'Popište, co se může dít. Když něco nevíte, můžete říct „Na to se společně zeptáme.“',
  'Pokud má dítě strach, dejte mu čas o něm mluvit.',
  'Nabídněte dítěti volbu, kterou můžete splnit. Třeba kterou hračku si vezme s sebou.',
  'S personálem se domluvte, jak můžete dítě během vyšetření podpořit.',
  'Po návštěvě si povězte, co dítěti pomohlo a co by příště chtělo jinak.',
];

export const lekarskyPokyn =
  'Pokyny pracoviště mají přednost před hrou. Na jídlo, pití, léky a případné znecitlivění se před návštěvou zeptejte týmu, který dítě vyšetří.';
