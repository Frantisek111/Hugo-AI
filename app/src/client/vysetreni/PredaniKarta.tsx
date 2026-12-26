import { useEffect, useState } from 'react';
import { Copy, Printer, RefreshCw } from 'lucide-react';
import { api, ApiChyba } from '../api';
import { Button, Card, cn, useToast } from '../ui';
import { casSekundy } from './model';

export interface PredaniKartaProps {
  id: string;
  navsteva: string | null;
  dostupny: boolean;
  /** název medvídka a dítě do hlavičky tisku */
  popisek: string;
  souhrn: { text: string; cas: string; aktualizovano?: boolean } | null;
  /** zvětšené písmo pro obrazovku na dálku */
  velke?: boolean;
  className?: string;
}

/** Souhrn má tři řádky; prázdné řádky a mezery navíc se zahodí. */
export function radkySouhrnu(text: string): string[] {
  return text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** Tisk jen této karty: vlastní skrytý rámeček, takže se netiskne zbytek aplikace a nevyskakuje okno. */
function vytisknout(popisek: string, cas: string, radky: string[]) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const okno = iframe.contentWindow;
  if (!doc || !okno) { iframe.remove(); return; }
  doc.open();
  doc.write(
    `<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Předání</title><style>` +
      `body{font:16px/1.5 system-ui,sans-serif;margin:24px;color:#000}h1{font-size:20px;margin:0 0 4px}` +
      `p.meta{margin:0 0 16px;color:#444}p{margin:0 0 10px;max-width:70ch}</style></head><body>` +
      `<h1>Předání: ${esc(popisek)}</h1><p class="meta">Souhrn z ${esc(cas)}. Napsal medvídek, ověřte si důležité věci.</p>` +
      radky.map((r) => `<p>${esc(r)}</p>`).join('') +
      `</body></html>`,
  );
  doc.close();
  const uklid = () => window.setTimeout(() => iframe.remove(), 500);
  okno.addEventListener('afterprint', uklid);
  window.setTimeout(() => { okno.focus(); okno.print(); }, 50);
}

/** Karta „Předání“: tři řádky pro sestru, čas vzniku, kopírovat, vytisknout a nechat medvídka souhrn napsat znovu. */
export function PredaniKarta({ id, navsteva, dostupny, popisek, souhrn, velke = false, className }: PredaniKartaProps) {
  const toast = useToast();
  const [zadano, setZadano] = useState<string | null>(null);
  const [chyba, setChyba] = useState('');
  const radky = souhrn ? radkySouhrnu(souhrn.text) : [];
  const cas = souhrn ? casSekundy(souhrn.cas) : '';
  // dokud nepřijde nový souhrn (jiný čas), ukazujeme, že se píše
  const ceka = zadano != null && zadano === (souhrn?.cas ?? '');

  useEffect(() => {
    if (!ceka) return;
    const t = window.setTimeout(() => setZadano(null), 20_000);
    return () => window.clearTimeout(t);
  }, [ceka]);

  async function aktualizovat() {
    setChyba('');
    setZadano(souhrn?.cas ?? '');
    try {
      const r = await api.souhrn(id, navsteva);
      if (!r.ok) { setZadano(null); setChyba(r.zprava || 'Medvídek souhrn nepřijal.'); }
    } catch (e) {
      setZadano(null);
      setChyba(e instanceof ApiChyba ? e.message : 'Souhrn se nepodařilo vyžádat.');
    }
  }

  async function kopirovat() {
    try {
      await navigator.clipboard.writeText(radky.join('\n'));
      toast.show({ tone: 'ok', text: 'Předání je ve schránce.' });
    } catch {
      toast.show({ tone: 'danger', text: 'Kopírování se nepovedlo. Text označte a zkopírujte ručně.' });
    }
  }

  return (
    <Card as="section" aria-labelledby={`predani-${id}`} className={cn('flex flex-col gap-3', className)}>
      <div className={cn('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1', !velke && 'border-b border-border pb-3')}>
        <h3 id={`predani-${id}`} className={cn('font-semibold', velke ? 'text-3xl' : 'text-lg')}>Předání</h3>
        {souhrn ? (
          <p className="text-sm text-text-muted">
            {souhrn.aktualizovano ? 'Aktualizováno' : 'Souhrn z'} <time dateTime={souhrn.cas} className="num">{souhrn.aktualizovano ? cas.slice(0, 5) : cas}</time>
          </p>
        ) : null}
      </div>
      {radky.length > 0 ? (
        <div className={cn('flex max-w-[70ch] flex-col gap-2 break-words', velke ? 'text-3xl leading-snug' : 'text-base leading-relaxed')}>
          {radky.map((r, i) => <p key={i}>{r}</p>)}
        </div>
      ) : (
        <p className="text-text-muted">Souhrn zatím není. Medvídek ho pošle po vyšetření, nebo si ho vyžádejte tlačítkem níže.</p>
      )}
      {!dostupny ? <p className="text-sm text-text-muted">Nový souhrn si můžete vyžádat, až bude medvídek připravený.</p> : null}
      {ceka ? <p role="status" className="text-sm">Medvídek píše nový souhrn. Objeví se tady.</p> : null}
      {chyba ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p> : null}
      <div className={cn('flex flex-wrap gap-2', !velke && 'border-t border-border pt-3')}>
        <Button icon={<Copy className="h-4 w-4" />} disabled={radky.length === 0} onClick={() => void kopirovat()}>Kopírovat</Button>
        <Button icon={<Printer className="h-4 w-4" />} disabled={radky.length === 0 || !souhrn} onClick={() => souhrn && vytisknout(popisek, cas, radky)}>Vytisknout</Button>
        <Button icon={<RefreshCw className="h-4 w-4" />} loading={ceka} disabled={!dostupny} onClick={() => void aktualizovat()}>Aktualizovat souhrn</Button>
      </div>
      <p className="text-sm text-text-muted">Souhrn píše medvídek z rozhovoru s dítětem a může se mýlit. Důležité věci si ověřte.</p>
    </Card>
  );
}
