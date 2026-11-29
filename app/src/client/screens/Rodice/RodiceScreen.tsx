/**
 * HUGO DOMŮ – Rodiče: účty rodičů pro aplikaci „HUGO – Nebojím se“. Sestra i správce.
 * Vytvořit účet (rodič + dítě), Aktivovat aplikaci (jednorázový kód + QR, 72 h), Odhlásit telefon, Smazat.
 */
import { useState } from 'react';
import { HeartHandshake, QrCode, UserPlus } from 'lucide-react';
import { AKTIVACE_PLATNOST_H, type AktivaceRodice, type UcetRodiceSestra } from '@shared/domov';
import { kodProCteni } from '@shared/rodic';
import { ApiChyba } from '../../api';
import { denMesic, domovApi, useUcty, useZapujcky } from '../../domov/api';
import { useLive } from '../../hooks/useLive';
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, Field, PageHeader, SkeletonRows, TextInput, useToast } from '../../ui';

const formatCas = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });

function NovyUcet({ onHotovo }: { onHotovo: () => void }) {
  const { snapshot } = useLive();
  const [jmeno, setJmeno] = useState('');
  const [dite, setDite] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  // děti z běžících / čekajících návštěv na výběr (jinak volný text)
  const deti = [...new Set(Object.values(snapshot?.navstevy ?? {}).map((n) => n.dite_jmeno).filter((j): j is string => Boolean(j)))];

  async function ulozit() {
    setBusy(true);
    setChyba('');
    try {
      await domovApi.vytvorit({ jmeno, dite });
      setJmeno('');
      setDite('');
      onHotovo();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Účet se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="text-lg font-semibold">Nový účet rodiče</h2>
      <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); void ulozit(); }}>
        <Field label="Jméno rodiče" htmlFor="rodic-jmeno">
          <TextInput id="rodic-jmeno" value={jmeno} onChange={(e) => setJmeno(e.target.value)} placeholder="Jana Nováková" autoComplete="off" maxLength={60} />
        </Field>
        <Field label="Dítě" htmlFor="rodic-dite" help={deti.length ? 'Vyberte z návštěv, nebo napište.' : undefined}>
          <TextInput id="rodic-dite" value={dite} onChange={(e) => setDite(e.target.value)} placeholder="Tomáš" list="rodic-deti" autoComplete="off" maxLength={40} />
        </Field>
        <datalist id="rodic-deti">{deti.map((d) => <option key={d} value={d} />)}</datalist>
        <Button type="submit" variant="primary" loading={busy} disabled={!jmeno.trim() || !dite.trim()} icon={<UserPlus className="h-4 w-4" aria-hidden />}>
          Vytvořit účet
        </Button>
      </form>
      {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
    </Card>
  );
}

function AktivaceDialog({ ucet, onClose }: { ucet: UcetRodiceSestra; onClose: () => void }) {
  const [a, setA] = useState<AktivaceRodice | null>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');

  async function vytvorit() {
    setBusy(true);
    setChyba('');
    try {
      const data = await domovApi.aktivace(ucet.id);
      setA(data);
      try {
        const { default: QRCode } = await import('qrcode');
        setQr(`data:image/svg+xml,${encodeURIComponent(await QRCode.toString(JSON.stringify(data.qr), { type: 'svg', margin: 1 }))}`);
      } catch {
        setQr('');
      }
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Kód se nepodařilo vytvořit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} title={`Aktivovat aplikaci: ${ucet.jmeno}`} size="sm"
      description={`Rodič v aplikaci HUGO – Nebojím se otevře Pro rodiče → Můj Hugo a naskenuje kód. Pak si nastaví PIN. Kód platí ${AKTIVACE_PLATNOST_H} hodin a jen jednou.`}
      footer={<>
        <Button disabled={busy} onClick={onClose}>Zavřít</Button>
        <Button variant="primary" loading={busy} onClick={() => void vytvorit()}>{a ? 'Nový kód' : 'Vytvořit kód'}</Button>
      </>}
    >
      {a ? (
        <div className="flex flex-col items-center gap-3">
          {qr && <img src={qr} width={224} height={224} alt="QR kód pro aktivaci aplikace rodiče" className="max-w-full rounded-lg bg-white p-2" />}
          <p className="num text-4xl font-semibold tracking-wider" aria-label={`Kód ${a.kod.split('').join(' ')}`}>{kodProCteni(a.kod)}</p>
          <p className="text-sm text-text-muted">Platí do <time dateTime={a.vyprsi}>{formatCas.format(new Date(a.vyprsi))}</time>. Nový kód zruší předchozí.</p>
          {ucet.pripojen && <p className="text-sm text-text-muted">Aktivace odhlásí telefon, který je připojený teď.</p>}
        </div>
      ) : (
        <p>Vytvořte jednorázový kód a ukažte ho rodiči na obrazovce.</p>
      )}
      {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
    </Dialog>
  );
}

export default function RodiceScreen() {
  const { ucty, chyba, obnovit } = useUcty();
  const { zapujcky } = useZapujcky();
  const { snapshot } = useLive();
  const toast = useToast();
  const [aktivace, setAktivace] = useState<UcetRodiceSestra | null>(null);
  const [potvrdit, setPotvrdit] = useState<{ ucet: UcetRodiceSestra; akce: 'odhlasit' | 'smazat' } | null>(null);
  const [busy, setBusy] = useState(false);
  const nazevZarizeni = (id: string) => snapshot?.zarizeni.find((d) => d.id === id)?.nazev || id;

  async function provest() {
    if (!potvrdit) return;
    setBusy(true);
    try {
      if (potvrdit.akce === 'odhlasit') await domovApi.odhlasit(potvrdit.ucet.id);
      else await domovApi.smazat(potvrdit.ucet.id);
      toast.show({ text: potvrdit.akce === 'odhlasit' ? 'Telefon je odhlášený.' : 'Účet je smazaný.', tone: 'ok' });
      setPotvrdit(null);
    } catch (e) {
      toast.show({ text: e instanceof ApiChyba ? e.message : 'Nepodařilo se.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Rodiče" description="Účty pro aplikaci HUGO – Nebojím se. Rodič s účtem si může půjčit Huga domů a ovládat ho z telefonu. Přepis rozhovorů nikdy neuvidí." />
      <NovyUcet onHotovo={obnovit} />
      {chyba && <p role="alert" className="text-danger-ink">{chyba}</p>}
      {!ucty ? (
        <SkeletonRows rows={3} />
      ) : !ucty.length ? (
        <EmptyState icon={<HeartHandshake className="h-8 w-8" aria-hidden />} title="Zatím žádný rodič"
          text="Vytvořte účet výše, pak klikněte na Aktivovat aplikaci a ukažte rodiči QR kód." />
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Účty rodičů">
          {ucty.map((u) => {
            const z = u.zarizeni ? zapujcky[u.zarizeni] : undefined;
            return (
              <li key={u.id}>
                <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="text-base font-semibold">{u.jmeno} <span className="font-normal text-text-muted">· {u.dite}</span></p>
                    <div className="flex flex-wrap gap-2">
                      {u.pripojen ? <Badge tone="ok">Telefon připojen ✓</Badge> : <Badge tone="neutral">Telefon nepřipojený</Badge>}
                      {u.aktivace_do && <Badge tone="info">Kód platí do {denMesic(u.aktivace_do)}</Badge>}
                      {z && <Badge tone="accent">Doma: {nazevZarizeni(u.zarizeni!)} do {denMesic(z.do)}</Badge>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant={u.pripojen ? 'secondary' : 'primary'} icon={<QrCode className="h-4 w-4" aria-hidden />} onClick={() => setAktivace(u)}>Aktivovat aplikaci</Button>
                    {u.pripojen && <Button onClick={() => setPotvrdit({ ucet: u, akce: 'odhlasit' })}>Odhlásit telefon</Button>}
                    <Button variant="ghost" onClick={() => setPotvrdit({ ucet: u, akce: 'smazat' })}>Smazat</Button>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {aktivace && <AktivaceDialog ucet={aktivace} onClose={() => { setAktivace(null); obnovit(); }} />}
      <ConfirmDialog
        open={Boolean(potvrdit)} busy={busy} danger={potvrdit?.akce === 'smazat'}
        title={potvrdit?.akce === 'smazat' ? `Smazat účet: ${potvrdit.ucet.jmeno}?` : `Odhlásit telefon: ${potvrdit?.ucet.jmeno ?? ''}?`}
        text={potvrdit?.akce === 'smazat'
          ? 'Účet, schránka upozornění i případná zápůjčka skončí. Nejde to vrátit.'
          : 'Telefon rodiče ztratí přístup. Pro nové připojení vytvořte aktivační kód.'}
        confirmLabel={potvrdit?.akce === 'smazat' ? 'Smazat' : 'Odhlásit telefon'}
        onCancel={() => setPotvrdit(null)} onConfirm={() => void provest()}
      />
    </div>
  );
}
