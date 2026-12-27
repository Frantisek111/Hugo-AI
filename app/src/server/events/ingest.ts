/**
 * Příjem dávek z medvídka: validace, duplicity podle (boot, seq), čas, uložení a rozeslání.
 * Odpověď nikdy nečeká na klasifikátor (medvídek naléhavé posílá, dokud nedostane 200).
 */
import { z } from 'zod';
import type { Device } from '../../shared/schema.js';
import { FirmwareUdalost, type UlozenaUdalost, type Upozorneni } from '../../shared/udalosti.js';
import { heuristika, type Klasifikator } from '../ai/klasifikator.js';
import { klicVety, OKNO_SPOJENI_MS, vychoziVolat, type Hlaseni, type KnihaUpozorneni } from '../alerts/engine.js';
import { verejnaChyba } from '../link/diagnostika.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';
import type { Jadro } from './jadro.js';
import type { Prepisy } from './prepisy.js';
import type { Zive } from './zive.js';

/** Události posuzujeme jednotlivě: jedna vadná nesmí zadržet naléhavé upozornění ze stejné dávky. */
const Obalka = z.object({
  odeslano_uptime_ms: z.number().int().nonnegative(),
  udalosti: z.array(z.unknown()).min(1).max(50),
});

// Přímé dávky neprocházejí převodem WebSocketu. Sjednotíme i starší názvy fází
// před kontrolou schématu, aby do přepisu i statistik přišly stejné údaje.
const PrijataUdalost = z.preprocess((v) => {
  if (!v || typeof v !== 'object' || !('typ' in v) || v.typ !== 'chyba') return v;
  const { boot, seq, ts, uptime_ms, faze } = v as Record<string, unknown>;
  return { typ: 'chyba', boot, seq, ts, uptime_ms, ...verejnaChyba(faze) };
}, FirmwareUdalost);

const MAX_STARI_MS = 7 * 86_400_000;
const MAX_NAPRED_MS = 5 * 60_000;
/** pojistka, kdyby konec ani začátek dalšího rozhovoru nedorazil */
const MAX_DOBIHANI_MS = 10 * 60_000;
const PAMET_DUPLICIT = 5000;

/** Úkol #7 (statistiky a souhrny dne). Dokud se nezaregistruje, nic se nevolá. */
export interface DalsiModuly {
  /** každá uložená událost; noveDiteSeq rozlišuje děti na stejném medvídkovi */
  zaznamenej(udalost: UlozenaUdalost, noveDiteSeq: number): unknown;
  /** nové nebo změněné upozornění */
  zaznamenejUpozorneni?(upozorneni: Upozorneni): unknown;
  onRozhovorKonec(zarizeni: string, cas: string): unknown;
  /** těsně před smazáním dat zařízení („Nové dítě", smazání) */
  zrusSouhrn?(zarizeni: string): unknown;
}

export type VysledekPrijmu = { ok: true; prijato: number } | { ok: false; chyba: string };

/** ts z NTP, když dává smysl; jinak se čas dopočítá z toho, jak dlouho událost ležela v medvídkovi. */
export function casUdalosti(ev: { ts: number; uptime_ms: number }, odeslano: number, prijato: number): number {
  if (ev.ts > 0 && ev.ts >= prijato - MAX_STARI_MS && ev.ts <= prijato + MAX_NAPRED_MS) return ev.ts;
  return prijato - Math.min(Math.max(odeslano - ev.uptime_ms, 0), MAX_STARI_MS);
}

const typChyby = (e: unknown) => (e as NodeJS.ErrnoException)?.code ?? (e instanceof Error ? e.name : 'neznámá chyba');

export class Prijem {
  private videne = new Map<string, Set<string>>();
  private bezici = new Set<Promise<void>>();
  dalsi: DalsiModuly | undefined;

  constructor(private readonly d: {
    jadro: Jadro; prepisy: Prepisy; zive: Zive; kniha: KnihaUpozorneni; klasifikator: Klasifikator; now: () => number;
    navstevy?: Pick<KnihaNavstev, 'mistoVolani'>;
  }) {}

  /** Smazaný medvídek může později dostat stejné id i stejné číslo startu. */
  zrusit(id: string): void {
    this.videne.delete(id);
  }

  /** id zařízení musí patřit existujícímu zařízení. Chyba zápisu vyhodí výjimku -> medvídek pošle znovu. */
  prijmout(id: string, telo: unknown): VysledekPrijmu {
    const zarizeni = this.d.jadro.getDevice(id);
    const obalka = Obalka.safeParse(telo);
    if (!zarizeni || !obalka.success) return { ok: false, chyba: 'Neplatná dávka událostí.' };

    const parsovane = obalka.data.udalosti.map((u) => PrijataUdalost.safeParse(u));
    const platne = parsovane.flatMap((p) => (p.success ? [p.data] : []));
    if (platne.length < parsovane.length) console.warn(`Medvídek ${id}: ${parsovane.length - platne.length} neplatných událostí přeskočeno.`);
    if (!platne.length) return { ok: false, chyba: 'Dávka neobsahuje žádnou platnou událost.' };

    const prijato = this.d.now();
    const videne = this.videneProZarizeni(id);
    const dite = this.d.zive.seq(id);
    const aktualni = () => this.videne.get(id) === videne && this.d.zive.seq(id) === dite && !!this.d.jadro.getDevice(id);
    const odPrevzeti = this.d.zive.casNovehoDitete(id);
    const klasifikace: Promise<void>[] = [];
    const konce: string[] = [];
    let pocet = 0;
    let novaReplika = false;

    for (const ev of platne) {
      const klic = `${ev.boot}-${ev.seq}`;
      if (videne.has(klic) || (ev.typ === 'upozorneni' && this.d.kniha.uzPrijato(id, klic))) continue;
      // heartbeat se do přepisu neukládá; živý stav řeší link/spravce.ts
      if (ev.typ !== 'stav') {
        const kdy = casUdalosti(ev, obalka.data.odeslano_uptime_ms, prijato);
        const u: UlozenaUdalost = { ...ev, id: klic, zarizeni: id, cas: new Date(kdy).toISOString(), prijato: new Date(prijato).toISOString() };
        // Medvídek opakuje přivolání až do potvrzení. Při chybějícím či neplatném čase
        // nebo ve stejné sekundě jako předání nelze podle přijetí určit dítě.
        const nejasne = u.typ === 'upozorneni' && odPrevzeti > 0
          && (!u.ts || u.ts !== kdy || kdy === odPrevzeti);
        const predchozi = nejasne || kdy < odPrevzeti || this.dozvuk(id, u.typ, kdy - odPrevzeti);

        if (u.typ === 'upozorneni' && (!predchozi || u.uroven === 'nalehave' || vychoziVolat(u))) {
          this.nahlasit(zarizeni, {
            ...(predchozi ? { predchozi: true, neurcene: nejasne } : {}),
            cas: u.cas, uroven: u.uroven, popis: u.popis, citace: u.citace, zdroj: 'medvidek', volat: u.volat,
            ...(u.prosba ? { prosba: true, vzkaz: u.vzkaz ?? '' } : {}),
            replika_id: predchozi ? undefined : this.d.prepisy.najdiRepliku(id, u.citace, kdy, OKNO_SPOJENI_MS),
            konverzaceOd: predchozi ? undefined : this.konverzaceOd(id, kdy),
          }, klic);
        }
        if (!predchozi) {
          this.d.prepisy.pridat(u);
          this.bezpecne('statistiky', () => this.dalsi?.zaznamenej(u, this.d.zive.seq(id)));
          if (u.typ === 'replika') novaReplika = true;
          if (u.typ === 'pamet' && u.fakt.trim()) this.bezpecne('paměť zařízení', () => this.d.jadro.pridatFakt(id, u.fakt.trim()));
          if (u.typ === 'rozhovor_konec') konce.push(u.cas);
        }
        if (u.typ === 'replika' && u.kdo === 'dite') klasifikace.push(this.naPozadi(this.klasifikovat(zarizeni, u, predchozi, aktualni)));
      }
      this.zapamatovat(videne, klic);
      pocet++;
    }

    if (novaReplika) this.d.jadro.publishSse('rozhovor', { zarizeni: id });
    for (const cas of konce) {
      // souhrn až po klasifikaci replik z téže dávky, ať v něm jsou zvýrazněné
      this.naPozadi(Promise.all(klasifikace).then(async () => {
        if (aktualni()) await this.dalsi?.onRozhovorKonec(id, cas);
      }));
    }
    return { ok: true, prijato: pocet };
  }

  /** zavolá modul úkolu #7; jeho chyba nesmí shodit příjem ani mazání */
  ohlasit(co: string, prace: (d: DalsiModuly) => unknown): void {
    const { dalsi } = this;
    if (dalsi) this.bezpecne(co, () => prace(dalsi));
  }

  /** běží při „Nové dítě" rozhovor, který zatím neskončil? */
  rozhovorBezi(id: string): boolean {
    return this.konverzaceOd(id, Number.MAX_SAFE_INTEGER) !== undefined;
  }

  private dozvuk(id: string, typ: UlozenaUdalost['typ'], odStisku: number): boolean {
    if (!this.d.zive.dobiha(id)) return false;
    const novyZacatek = typ === 'rozhovor_start' || odStisku > MAX_DOBIHANI_MS;
    if (novyZacatek || typ === 'rozhovor_konec') this.d.zive.dobehlo(id);
    return !novyZacatek;
  }

  /** počká na klasifikace a navazující práci na pozadí */
  async dokoncit(): Promise<void> {
    while (this.bezici.size) await Promise.all(this.bezici);
  }

  private async klasifikovat(zarizeni: Device, u: UlozenaUdalost & { typ: 'replika' }, uzPredchozi: boolean, aktualni: () => boolean): Promise<void> {
    const vysledek = uzPredchozi ? heuristika(u.text) : await this.d.klasifikator(u.text).catch(() => heuristika(u.text));
    if (vysledek.uroven === 'zadne') return;
    if (uzPredchozi || !aktualni()) {
      // Naléhavou výzvu zachováme bez slov předchozího dítěte, odkazu na repliku a odůvodnění modelu.
      if (vysledek.uroven === 'nalehave') this.nahlasit(zarizeni, {
        predchozi: true, cas: u.cas, uroven: 'nalehave', popis: '', citace: '', zdroj: 'klasifikator',
      });
      return;
    }
    this.nahlasit(zarizeni, {
      cas: u.cas, uroven: vysledek.uroven, popis: vysledek.duvod, duvod: vysledek.duvod, citace: u.text,
      replika_id: u.id, zdroj: 'klasifikator',
      konverzaceOd: this.konverzaceOd(zarizeni.id, Date.parse(u.cas)),
    });
    this.d.jadro.publishSse('rozhovor', { zarizeni: zarizeni.id });
  }

  private nahlasit(zarizeni: Device, h: Omit<Hlaseni, 'zarizeni' | 'nazev_zarizeni' | 'umisteni'>, klic?: string): void {
    const misto = h.predchozi
      ? !h.neurcene && this.d.navstevy?.mistoVolani(zarizeni.id, Date.parse(h.cas))
      : { nazev_zarizeni: zarizeni.nazev, umisteni: zarizeni.umisteni, oddeleni: zarizeni.oddeleni };
    const u = this.d.kniha.nahlasit({
      ...h, zarizeni: zarizeni.id,
      ...(misto || { neurcene: true, nazev_zarizeni: zarizeni.id, umisteni: '', oddeleni: '' }),
      jmeno_ditete: h.predchozi ? undefined : zarizeni.CHILD_NAME, // jen pro odstranění jména z krátkého textu
    }, klic);
    if (u.predchozi) return;
    // každá replika dostane úroveň své věty; replika z upozornění jeho úroveň, jen když jde o tutéž větu
    const oznaceni = new Map<string, Hlaseni['uroven']>();
    if (h.replika_id) oznaceni.set(h.replika_id, h.uroven);
    if (u.replika_id && klicVety(u.citace) === klicVety(h.citace)) oznaceni.set(u.replika_id, u.uroven);
    for (const [replika, uroven] of oznaceni) {
      this.bezpecne('označení repliky', () => this.d.prepisy.oznacit(zarizeni.id, replika, uroven));
    }
  }

  /** začátek rozhovoru, který v čase `kdy` ještě běžel; undefined, když o žádném nevíme */
  private konverzaceOd(id: string, kdy: number): number | undefined {
    let od: number | undefined;
    for (const u of this.d.prepisy.nacti(id)) {
      const cas = Date.parse(u.cas);
      if (cas > kdy) break;
      if (u.typ === 'rozhovor_start') od = cas;
      else if (u.typ === 'rozhovor_konec' && cas < kdy) od = undefined;
    }
    return od === undefined ? undefined : Math.max(od, this.d.zive.casNovehoDitete(id));
  }

  /** vedlejší práce nesmí shodit příjem; do logu jen typ chyby (text by mohl obsahovat slova dítěte) */
  private bezpecne(co: string, prace: () => unknown): void {
    const hlas = (e: unknown) => console.warn(`Příjem událostí – ${co} se nepodařilo (${typChyby(e)}).`);
    try {
      const v = prace();
      if (v instanceof Promise) v.catch(hlas);
    } catch (e) {
      hlas(e);
    }
  }

  private naPozadi(prace: Promise<void>): Promise<void> {
    const hlidana = prace
      .catch((e) => console.warn(`Zpracování na pozadí selhalo (${typChyby(e)}).`))
      .finally(() => this.bezici.delete(hlidana));
    this.bezici.add(hlidana);
    return hlidana;
  }

  private videneProZarizeni(id: string): Set<string> {
    let videne = this.videne.get(id);
    if (!videne) {
      videne = new Set(this.d.prepisy.nacti(id).map((u) => u.id));
      this.videne.set(id, videne);
    }
    return videne;
  }

  private zapamatovat(videne: Set<string>, klic: string): void {
    videne.add(klic);
    if (videne.size > PAMET_DUPLICIT) videne.delete(videne.values().next().value!);
  }
}
