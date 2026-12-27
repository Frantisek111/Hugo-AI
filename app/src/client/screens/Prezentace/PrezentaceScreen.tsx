/**
 * Režim prezentace pro porotu: celá obrazovka bez menu, jeden medvídek, písmo čitelné ze 4 metrů.
 * Adresa /prezentace?medvidek=<id>. Esc nebo „Ukončit prezentaci“ vrátí do aplikace.
 * Route běží bez AppShell i bez celoobrazovkového přivolání (to kreslí tato obrazovka sama, viz Volani.tsx).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Cpu, MonitorPlay } from 'lucide-react';
import type { Snapshot } from '@shared/schema';
import { useAlerts } from '../../alerts/AlertsProvider';
import { PrivolaniOverlay } from '../../alerts/PrivolaniOverlay';
import { mimoNavstevu, popisMedvidka } from '../../alerts/privolani';
import { BEZ_SPOJENI, useLive, vypadek } from '../../hooks/useLive';
import { useRole } from '../../hooks/useRole';
import { detiText, pohledZarizeni } from '../../lib/zarizeni';
import { useUcet } from '../../ucty/ucet';
import { Button, EmptyState, Select, SkeletonRows, StatusDot } from '../../ui';
import { slozitVysetreni } from '../../vysetreni/useVysetreni';
import { kartaUpozorneni, novaPrivolani } from './model';
import { Plocha, stavPrezentace } from './Plocha';
import { KartaDole, Zablesk } from './Volani';

const PARAM = 'medvidek';
/**
 * Celá prezentace je v rem: 1 rem = 20 px na 1920×1080 a mění se s oknem, takže na jiném projektoru
 * vypadá stejně velká vůči plátnu (základní text 1,4 rem = 28 px, číslo strachu 7 rem = 140 px).
 */
const MERITKO = 'max(11px, min(1.0417vw, 1.8519vh))';

/** Sestra vidí jen medvídky svých oddělení (server jiné ani nepošle). */
function useZarizeni(snapshot: Snapshot | null) {
  const { spravce, oddeleni } = useRole();
  return (snapshot?.zarizeni ?? []).filter((d) => spravce || oddeleni.includes(d.oddeleni));
}

/** Nejlepší kandidát na ukázku: vydaný a připojený, pak vydaný, pak připojený, pak první. */
function vychozi(snapshot: Snapshot, idcka: string[]): string {
  const body = (id: string) => {
    const dite = snapshot.navstevy?.[id]?.dite_jmeno || snapshot.zarizeni.find((d) => d.id === id)?.CHILD_NAME;
    return (dite ? 2 : 0) + (snapshot.spojeni?.[id]?.pripojeno ? 1 : 0);
  };
  return [...idcka].sort((a, b) => body(b) - body(a))[0] ?? '';
}

export default function PrezentaceScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const zive = useLive();
  const { snapshot } = zive;
  const { vsechna, privolani, probihajici, prosby } = useAlerts();
  const [skrytePrevzeti, setSkrytePrevzeti] = useState<string>();
  const { zamceno } = useUcet();
  const zarizeni = useZarizeni(snapshot);
  const zvolene = params.get(PARAM) ?? '';
  const pohled = zvolene && zarizeni.some((d) => d.id === zvolene) ? slozitVysetreni(snapshot, zvolene) : null;

  useLayoutEffect(() => {
    const html = document.documentElement;
    const puvodni = html.style.fontSize;
    const titulek = document.title;
    html.style.fontSize = MERITKO;
    document.title = 'Prezentace, HUGO Centrum';
    return () => {
      html.style.fontSize = puvodni;
      document.title = titulek;
    };
  }, []);

  /* ---------- červené bliknutí při novém přivolání ---------- */
  const [zablesk, setZablesk] = useState<{ id: string; kdo: string } | null>(null);
  const videne = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!snapshot) return;
    const r = novaPrivolani(snapshot.upozorneni, videne.current);
    videne.current = r.videne;
    const u = r.nova.find((nova) => !mimoNavstevu(nova));
    if (u) {
      // jen medvídek a místnost: dítě na červené ploše být nemusí a na zamčené obrazovce nesmí
      setZablesk({ id: u.id, kdo: popisMedvidka(u) });
    }
  }, [snapshot]);

  /* ---------- celá obrazovka a ukončení ---------- */
  const [cela, setCela] = useState(() => Boolean(document.fullscreenElement));
  const bylaCela = useRef(Boolean(document.fullscreenElement));
  const konci = useRef(false);
  const zamcenoRef = useRef(zamceno);
  zamcenoRef.current = zamceno;

  const celaObrazovka = useCallback(() => {
    // prohlížeč ji povolí jen po kliknutí; když odmítne, prezentace běží v okně
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const ukoncit = useCallback(() => {
    if (konci.current) return;
    konci.current = true;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    // zpět tam, odkud se prezentace otevřela; po přímém otevření adresy na Přehled
    if ((window.history.state as { idx?: number } | null)?.idx) navigate(-1);
    else navigate('/');
  }, [navigate]);

  useEffect(() => {
    konci.current = false;
    const zmena = () => {
      const ted = Boolean(document.fullscreenElement);
      setCela(ted);
      // v celé obrazovce prohlížeč klávesu Esc spotřebuje sám: opuštění celé obrazovky proto ukončí prezentaci
      if (!ted && bylaCela.current && !zamcenoRef.current && !document.querySelector('[role="dialog"], [role="alertdialog"]')) ukoncit();
      bylaCela.current = ted;
    };
    const klavesa = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || zamcenoRef.current) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      ukoncit();
    };
    document.addEventListener('fullscreenchange', zmena);
    window.addEventListener('keydown', klavesa);
    return () => {
      document.removeEventListener('fullscreenchange', zmena);
      window.removeEventListener('keydown', klavesa);
    };
  }, [ukoncit]);

  // Odchod z prezentace jinou cestou (tlačítko Zpět v prohlížeči): celá obrazovka v aplikaci nezůstane
  useEffect(
    () => () => {
      konci.current = true;
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [],
  );

  const vybrat = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set(PARAM, id);
    else next.delete(PARAM);
    setParams(next, { replace: true, state: window.history.state?.usr });
  };

  // Hlášení ze zápůjčky ani dřívější návštěvy nikdy nepromítáme vedle údajů o současném dítěti. Při souběhu
  // s oddělením zůstávají na obrazovce všechna čekající přivolání se samostatnými tlačítky.
  if (zamceno || privolani.some(mimoNavstevu)) return <PrivolaniOverlay />;
  const prevzate = probihajici.find(mimoNavstevu);
  const prosba = prosby.find((u) => mimoNavstevu(u) && u.stav === 'nove');
  const mimo = prosba ?? prevzate;
  if (mimo && mimo.id !== skrytePrevzeti && !privolani.length) {
    return (
      <main id="aplikace" className="flex min-h-dvh items-center justify-center bg-bg p-4 text-text">
        <div className="flex w-full max-w-[52rem] flex-col gap-4">
          {vypadek(zive) && <p role="alert" className="font-semibold text-danger-ink">{BEZ_SPOJENI}</p>}
          <KartaDole karta={prosba ? { typ: 'prosba', u: prosba, dalsich: prosby.length - 1 } : { typ: 'jde', u: mimo }} zarizeni={[]} />
          <Button size="lg" onClick={() => setSkrytePrevzeti(mimo.id)}>Zpět k prezentaci</Button>
        </div>
      </main>
    );
  }

  return (
    <>
      {/* id „aplikace“: okna, zámek i přivolání tuto vrstvu zablokují (inert), stejně jako zbytek aplikace */}
      <div id="aplikace">
        {pohled ? (
          <Plocha key={pohled.navsteva?.id ?? pohled.device.id} pohled={pohled} celaObrazovka={cela} onCelaObrazovka={celaObrazovka} onZmenit={() => vybrat('')} onUkoncit={ukoncit} />
        ) : (
          <Vyber
            snapshot={snapshot}
            idcka={zarizeni.map((d) => d.id)}
            onSpustit={(id) => {
              celaObrazovka();
              vybrat(id);
            }}
            onZpet={ukoncit}
          >
            {vypadek(zive) && <p role="alert" className="font-semibold text-danger-ink">{BEZ_SPOJENI}</p>}
            {privolani.length > 0 ? <KartaDole karta={kartaUpozorneni(vsechna, privolani, '', null)} zarizeni={snapshot?.zarizeni ?? []} /> : null}
          </Vyber>
        )}
      </div>
      {zablesk ? <Zablesk key={zablesk.id} kdo={zablesk.kdo} onKonec={() => setZablesk(null)} /> : null}
    </>
  );
}

interface VyberProps {
  snapshot: Snapshot | null;
  idcka: string[];
  onSpustit: (id: string) => void;
  onZpet: () => void;
  /** karta čekajícího přivolání: nesmí zapadnout ani před spuštěním */
  children: React.ReactNode;
}

/** Úvod: vybere se jeden medvídek a prezentace se otevře přes celou obrazovku. */
function Vyber({ snapshot, idcka, onSpustit, onZpet, children }: VyberProps) {
  const [volba, setVolba] = useState('');
  const platna = idcka.includes(volba) ? volba : snapshot ? vychozi(snapshot, idcka) : '';
  const moznosti = idcka.map((id) => {
    const d = snapshot!.zarizeni.find((x) => x.id === id)!;
    const p = pohledZarizeni(d, snapshot!);
    const stav = stavPrezentace(p);
    const popis = [d.umisteni, p.vydan ? detiText(d) : '', stav.text].filter(Boolean).join(', ');
    return { value: id, label: `${d.nazev} (${popis})`, stav };
  });
  const vybranyStav = moznosti.find((m) => m.value === platna)?.stav;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-[1.5rem] bg-bg p-[2rem] text-[1.4rem] text-text">
      <div className="flex w-full max-w-[52rem] flex-col gap-[1.2rem]">
        <h1 className="text-[3rem] leading-tight">Prezentace</h1>
        <p className="text-text-muted">Celá obrazovka s jedním medvídkem: živý rozhovor, kroky vyšetření, strach před a po a přivolání sestry.</p>
        {!snapshot ? (
          <SkeletonRows rows={3} columns={1} />
        ) : idcka.length === 0 ? (
          <EmptyState icon={<Cpu className="h-6 w-6" />} title="Žádný medvídek" text="Na vašich odděleních zatím není žádný medvídek. Spárování provede správce v Nastavení." />
        ) : (
          <form
            className="flex flex-col gap-[1.2rem]"
            onSubmit={(e) => {
              e.preventDefault();
              if (platna) onSpustit(platna);
            }}
          >
            <div className="flex min-w-0 flex-col gap-[0.5rem]">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <label htmlFor="prezentace-medvidek" className="font-semibold">Medvídek</label>
                {/* Nativní výběr dlouhou volbu zkrátí. Stav se musí vejít i na více řádků. */}
                {vybranyStav && (
                  <span role="status" className="min-w-0 max-w-full [overflow-wrap:anywhere]">
                    <StatusDot tone={vybranyStav.tone} text={vybranyStav.text} />
                  </span>
                )}
              </div>
              <Select id="prezentace-medvidek" value={platna} onChange={setVolba} options={moznosti} className="min-w-0 [&_select]:min-h-[3.8rem] [&_select]:text-ellipsis [&_select]:text-[1.4rem] [&_select]:font-normal" />
            </div>
            <div className="flex flex-wrap gap-[1rem]">
              <Button type="submit" variant="primary" icon={<MonitorPlay className="h-[1.6rem] w-[1.6rem]" />} className="min-h-[3.8rem] px-[1.5rem] text-[1.6rem]">
                Spustit prezentaci
              </Button>
              <Button className="min-h-[3.8rem] px-[1.5rem]" onClick={onZpet}>Zpět do aplikace</Button>
            </div>
          </form>
        )}
        {!snapshot || idcka.length === 0 ? (
          <div><Button className="min-h-[3.8rem] px-[1.5rem]" onClick={onZpet}>Zpět do aplikace</Button></div>
        ) : null}
        <p className="text-text-muted">Mezerník posune vyšetření na další krok, klávesa Esc prezentaci ukončí.</p>
        {children}
      </div>
    </main>
  );
}
