/** Výběr pro konkrétní návštěvu. Oddělení vymezuje nemocnice také přístupem účtu FHIR. */
import { z } from 'zod';
import { HUGO_CS, type HledaniPacientu, type NabidkaPacientu } from '../../shared/iris.js';
import type { FhirKlient, Zdroj } from './fhir.js';
import { denVPraze, dnesniZadost, filtrDeti, kodHugo, lzeNabidnoutPacienta, pacientZFhir } from './profil.js';

export const DotazPacienta = z.object({
  hledat: z.string().trim().transform((s) => s.normalize('NFC'))
    .pipe(z.string().max(40).regex(/^(?:\p{L}[\p{L}\p{M}'’‐‑-]*)?$/u, 'Zadejte křestní jméno dítěte.')),
  narozeni: z.string().date('Zadejte platné datum narození.').optional(),
  oddeleni: z.string().trim().min(1).max(120).optional(),
}).strict();

export const bezPacientu = (zapnuto: boolean): NabidkaPacientu =>
  ({ zapnuto, pacienti: [], dalsi: false, nejednoznacne: false });

type Klient = Pick<FhirKlient, 'hledatSoukrome'>;
const jmeno = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs');

function patri(z: Zdroj, typ: string, id: string): boolean {
  const subject = z.subject as { reference?: unknown; type?: unknown } | undefined;
  return z.resourceType === typ && subject?.reference === 'Patient/' + id
    && (subject.type === undefined || subject.type === 'Patient');
}

/** První stránka nesmí vypadat jako úplný výběr. Hledaný text nikdy neputuje v adrese. */
export async function vyhledatPacienty(
  klient: Klient, dotaz: HledaniPacientu, demo: boolean, dnes = new Date(), overit?: () => void,
): Promise<NabidkaPacientu> {
  const vysledek = bezPacientu(true);
  if (!demo && !dotaz.hledat) return vysledek;
  const prvni = await klient.hledatSoukrome('Patient', {
    ...(dotaz.hledat ? { given: dotaz.hledat } : {}),
    birthdate: dotaz.narozeni || filtrDeti(dnes), _count: '30', _sort: 'given',
    _elements: 'active,name,birthDate,deceased,communication',
  });
  overit?.();
  if (prvni.dalsi || prvni.zaznamy.length > 30) return { ...vysledek, dalsi: true };
  const zacatek = jmeno(dotaz.hledat);
  const moznosti = prvni.zaznamy.filter((p) => lzeNabidnoutPacienta(p, dnes))
    .map((p) => ({ p, udaje: pacientZFhir(p, {}, dnes) }))
    .filter(({ udaje }) => jmeno(udaje.jmeno).startsWith(zacatek) && (!dotaz.narozeni || udaje.narozeni === dotaz.narozeni));
  // Samotný identifikátor FHIR sestře nerozliší stejnojmenné děti se stejným datem narození.
  const nabidka = moznosti.filter(({ udaje: a }) => !moznosti.some(({ udaje: b }) => a !== b
    && (a.id === b.id || (jmeno(a.jmeno) === jmeno(b.jmeno) && a.narozeni === b.narozeni))));
  vysledek.nejednoznacne = nabidka.length !== moznosti.length;
  if (!nabidka.length) return vysledek;

  // Omezíme doplňující dotazy na vybrané děti. Přehled nepotřebuje žádné texty ani přílohy.
  const subject = nabidka.map(({ udaje }) => 'Patient/' + udaje.id).join(',');
  const doplnky = async (typ: string, parametry: Record<string, string>) => {
    try {
      const o = await klient.hledatSoukrome(typ, { ...parametry, subject, _count: '100' });
      return o.dalsi ? [] : o.zaznamy;
    } catch { return []; } // Bez ověřených podkladů nenabízet postup ani označení opakované návštěvy.
  };
  const [zadosti, souhrny] = await Promise.all([
    doplnky('ServiceRequest', { status: 'active', _elements: 'status,intent,subject,code,occurrence,doNotPerform' }),
    doplnky('DocumentReference', { type: HUGO_CS + '|predavaci-souhrn', status: 'current', _elements: 'status,subject,type' }),
  ]);
  const den = denVPraze(dnes);
  vysledek.pacienti = nabidka.map(({ p, udaje }) => {
    const objednane = zadosti.filter((z) => patri(z, 'ServiceRequest', udaje.id) && dnesniZadost(z, den));
    return pacientZFhir(p, {
      vysetreni: objednane.length === 1 ? kodHugo(objednane[0].code) : undefined,
      vracejici: souhrny.some((d) => patri(d, 'DocumentReference', udaje.id) && d.status === 'current' && kodHugo(d.type) === 'predavaci-souhrn'),
    }, dnes);
  });
  return vysledek;
}
