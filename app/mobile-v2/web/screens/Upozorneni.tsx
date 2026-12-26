/** Upozornění: co čeká na reakci, kam už někdo jde a co je vyřešené. Plný text načítá server jen přihlášeným. */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, DoorOpen, Hand, MessageSquareText } from 'lucide-react';
import { UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '@client/api';
import { cekaNaPrevzeti, jeVCesta } from '@client/alerts/privolani';
import { ikonaKomponenta, textUpozorneni } from '@client/alerts/text';
import { relativniCas } from '@client/lib/format';
import { hhmm } from '../lib/stav';
import { jePrivolani, seradit, useUpozorneni } from '../lib/upozorneni';
import { List, Prepinac, Tlacitko, useOznam } from '../ui/prvky';
import { Pruhy } from './Volani';

const ZDROJ = { medvidek: 'Zachytil medvídek', klasifikator: 'Zachytila kontrola v centru', oba: 'Zachytil medvídek i kontrola v centru' } as const;

function Polozka({ u, onZmena, onVyresit }: { u: Upozorneni; onZmena: () => void; onVyresit: (u: Upozorneni) => void }) {
  const { jduTam, vyresit } = useUpozorneni();
  const oznam = useOznam();
  const [busy, setBusy] = useState(false);
  const privolani = jePrivolani(u);
  const jde = jeVCesta(u);
  const Prevzeti = u.domov ? Hand : DoorOpen;
  const kratce = textUpozorneni(u);
  const IkonaUpozorneni = ikonaKomponenta(u);
  const maPodrobnosti = !u.domov && Boolean(
    (u.vzkaz?.trim() && u.vzkaz.trim() !== kratce)
    || (u.popis?.trim() && u.popis.trim() !== kratce)
    || u.citace?.trim()
    || u.duvod?.trim(),
  );

  async function akce(fn: () => Promise<boolean>) {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    if (ok) onZmena();
  }
  async function ponechat(v: boolean) {
    try {
      await api.ponechat(u.id, v);
      onZmena();
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Nastavení se nepodařilo uložit.' });
    }
  }

  return (
    <li className="upozorneni" data-uroven={u.uroven} data-stav={u.stav === 'vyreseno' ? 'vyreseno' : undefined}>
      <div className="upozorneni-hlava">
        <b>{u.nazev_zarizeni}{!u.domov && u.umisteni ? `, ${u.umisteni}` : ''}</b>
        <time dateTime={u.cas}>{hhmm(u.cas)}, {relativniCas(u.cas).toLowerCase()}</time>
      </div>
      <div className="stitky" style={{ marginTop: 0 }}>
        <span className="stitek" data-ton={u.uroven === 'nalehave' ? 'err' : u.uroven === 'dulezite' ? 'ask' : 'brand'}>{UROVEN_POPIS[u.uroven]}</span>
        <span className="stitek">{u.domov ? 'Zápůjčka domů' : u.prosba ? 'Prosba dítěte' : privolani ? 'Přivolání' : 'Poznámka'}</span>
        {u.eskalovano && u.stav === 'nove' ? <span className="stitek" data-ton="err">Čeká příliš dlouho</span> : null}
      </div>
      <p style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontWeight: 600 }}>
        {IkonaUpozorneni ? <IkonaUpozorneni aria-hidden size={20} style={{ flexShrink: 0 }} /> : null}
        <span>{kratce}</span>
      </p>
      {maPodrobnosti ? (
        <details style={{ borderTop: '1px solid var(--rule)', paddingTop: '0.25rem' }}>
          <summary style={{ minHeight: '44px', display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600 }}>Podrobnosti</summary>
          {u.vzkaz?.trim() && u.vzkaz.trim() !== kratce ? <p><b>Prosba:</b> {u.vzkaz}</p> : null}
          {u.popis?.trim() && u.popis.trim() !== kratce ? <p>{u.popis}</p> : null}
          {u.citace?.trim() ? <blockquote>„{u.citace.trim()}“</blockquote> : null}
          {u.duvod?.trim() ? <p className="muted">{u.duvod}</p> : null}
        </details>
      ) : null}
      <p className="muted" style={{ fontSize: 'var(--t-xs)' }}>{ZDROJ[u.zdroj]}.</p>

      {u.stav === 'nove' ? (
        privolani ? (
          <Tlacitko varianta="primarni" nacita={busy} ikona={<Prevzeti aria-hidden />} onClick={() => void akce(() => jduTam(u))}>{u.domov ? 'Přebírám' : u.prosba ? 'Vyřizuji' : 'Jdu tam'}</Tlacitko>
        ) : (
          <Tlacitko nacita={busy} ikona={<Check aria-hidden />} onClick={() => void akce(() => vyresit(u))}>Přečteno</Tlacitko>
        )
      ) : jde ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'space-between' }}>
          <p className="kdo">{u.domov ? 'Převzal/a' : 'Jde'} {u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}{u.jde_cas ? ` od ${hhmm(u.jde_cas)}` : ''}</p>
          <Tlacitko male varianta="primarni" ikona={<Check aria-hidden size={18} />} onClick={() => onVyresit(u)}>Vyřešeno</Tlacitko>
        </div>
      ) : (
        <p className="kdo">
          {privolani ? 'Vyřešil(a)' : 'Přečetl(a)'} {u.vyreseno_kdo ?? 'někdo ze sester'}{u.vyreseno_cas ? ` v ${hhmm(u.vyreseno_cas)}` : ''}
          {u.poznamka ? <span className="muted" style={{ display: 'block', fontWeight: 400 }}>Poznámka: {u.poznamka}</span> : null}
        </p>
      )}

      <div style={{ borderTop: '1px solid var(--rule)', paddingTop: '0.25rem', display: 'flex', flexDirection: 'column' }}>
        <Prepinac zapnuto={u.ponechat} onZmena={(v) => void ponechat(v)} popis="Automatické mazání ho přeskočí.">Ponechat pro hlášení</Prepinac>
        {!u.domov && <Link className="btn tiche" style={{ justifyContent: 'flex-start', paddingLeft: 0 }} to={`/medvidek/${encodeURIComponent(u.zarizeni)}/prepis`}>
          <MessageSquareText aria-hidden size={18} /> Otevřít rozhovor
        </Link>}
      </div>
    </li>
  );
}

function VyresitList({ u, onZavrit }: { u: Upozorneni | null; onZavrit: (zmena: boolean) => void }) {
  const { vyresit } = useUpozorneni();
  const [poznamka, setPoznamka] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setPoznamka(''), [u?.id]);
  return (
    <List
      otevreno={u != null}
      onZavrit={() => onZavrit(false)}
      nadpis={u?.domov ? 'Vyřešit upozornění z domova' : 'Vyřešeno'}
      popis="Nepovinná poznámka se uloží k upozornění."
      pata={
        <>
          <Tlacitko onClick={() => onZavrit(false)}>Zrušit</Tlacitko>
          <Tlacitko varianta="primarni" nacita={busy} onClick={async () => { if (!u) return; setBusy(true); const ok = await vyresit(u, poznamka); setBusy(false); if (ok) onZavrit(true); }}>Vyřešeno</Tlacitko>
        </>
      }
    >
      <div className="pole">
        <label htmlFor="poznamka-upozorneni">Poznámka</label>
        <textarea id="poznamka-upozorneni" className="vstup" rows={3} maxLength={300} value={poznamka} onChange={(e) => setPoznamka(e.target.value)} />
      </div>
    </List>
  );
}

export default function UpozorneniScreen() {
  const { vsechna } = useUpozorneni();
  const [seznam, setSeznam] = useState<Upozorneni[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);
  const podpis = vsechna.map((u) => `${u.id}:${u.stav}:${u.ponechat}:${u.eskalovano}:${u.kratce ?? ''}:${u.ikona ?? ''}`).join('|');

  const nacist = useCallback(async () => {
    try {
      setSeznam(seradit(await api.upozorneni()));
      setChyba(null);
    } catch (e) {
      if (e instanceof ApiChyba && (e.status === 401 || e.status === 423)) return;
      setChyba(e instanceof ApiChyba ? e.message : 'Upozornění se nepodařilo načíst.');
    }
  }, []);
  useEffect(() => { void nacist(); }, [nacist, podpis]);

  const cekaji = seznam?.filter(cekaNaPrevzeti) ?? [];
  const informace = seznam?.filter((u) => u.stav === 'nove' && !cekaNaPrevzeti(u)) ?? [];
  const bezi = seznam?.filter((u) => jeVCesta(u)) ?? [];
  const hotova = seznam?.filter((u) => u.stav === 'vyreseno') ?? [];
  const sekce = (id: string, nadpis: string, l: Upozorneni[]) =>
    l.length > 0 ? (
      <section className="sekce" aria-labelledby={id}>
        <h2 id={id}>{nadpis} <span className="num">{l.length}</span></h2>
        <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {l.map((u) => <Polozka key={u.id} u={u} onZmena={() => void nacist()} onVyresit={setVyresit} />)}
        </ul>
      </section>
    ) : null;

  return (
    <>
      <header className="top"><span className="top-title">Upozornění</span></header>
      <main className="screen" id="obsah">
        <Pruhy />
        <p className="citlive">Co dítě řeklo, je citlivý údaj jen pro zdravotnický personál.</p>
        {chyba ? <p className="pruh spojeni" role="alert">{chyba}</p> : null}
        {!seznam && !chyba ? <p className="muted" role="status">Načítám…</p> : null}
        {seznam && seznam.length === 0 ? (
          <div className="prazdno">
            <h3>Žádná upozornění</h3>
            <p>Když medvídek zaslechne něco, co má personál vědět, objeví se to tady.</p>
          </div>
        ) : null}
        {seznam && seznam.length > 0 && cekaji.length === 0 ? <p className="pruh jde" role="status">Nic nečeká na reakci.</p> : null}
        {sekce('u-cekaji', 'Čeká na reakci', cekaji)}
        {sekce('u-bezi', bezi.some((u) => u.domov) ? 'Převzatá upozornění' : 'Někdo už jde', bezi)}
        {sekce('u-informace', 'Informace a tiché záznamy', informace)}
        {sekce('u-hotova', 'Vyřešené a přečtené', hotova)}
      </main>
      <VyresitList u={vyresit} onZavrit={(zmena) => { setVyresit(null); if (zmena) void nacist(); }} />
    </>
  );
}
