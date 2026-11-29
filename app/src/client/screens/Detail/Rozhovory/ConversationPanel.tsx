import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { HandHelping } from 'lucide-react';
import { UROVEN_POPIS, type UlozenaUdalost, type Uroven } from '@shared/udalosti';
import { ikonaKomponenta, textUpozorneni } from '../../../alerts/text';
import { api, ApiChyba } from '../../../api';
import { useLive, useSseEvent } from '../../../hooks/useLive';
import { prekladyDitete } from './preklad';
import { Badge, Banner, Button, PinGate, Switch, TONE_SOFT, usePinGate, type Tone } from '../../../ui';

type TimelineEntry = Extract<UlozenaUdalost, { typ: 'replika' | 'rozhovor_start' | 'rozhovor_konec' | 'upozorneni' }>;
type Reply = Extract<TimelineEntry, { typ: 'replika' }>;
type Prosba = Extract<TimelineEntry, { typ: 'upozorneni' }>;

/** do časové osy patří repliky, začátek/konec a prosby dítěte (ostatní upozornění jsou v Upozornění) */
const doOsy = (e: UlozenaUdalost): e is TimelineEntry =>
  e.typ === 'replika' || e.typ === 'rozhovor_start' || e.typ === 'rozhovor_konec' || (e.typ === 'upozorneni' && e.prosba === true);

const titles = { dite: 'Dítě', hugo: 'Hugo', system: 'Systém', sestra: 'Sestra' } as const;
const alignment = { dite: 'self-start', hugo: 'self-end bg-surface-2', system: 'self-center text-center text-text-muted', sestra: 'self-end border-l-4 border-accent bg-surface-2' } as const;
const tones = { info: 'info', dulezite: 'warn', nalehave: 'danger' } satisfies Record<Uroven, Tone>;
const clock = new Intl.DateTimeFormat('cs-CZ', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const fullTime = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeStyle: 'medium' });
const number = new Intl.NumberFormat('cs-CZ');

function EventTime({ time }: { time: string }) {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return <span>Neznámý čas</span>;
  return <time dateTime={time} title={fullTime.format(date)} className="tabular-nums">{clock.format(date)}</time>;
}

/** FÁZE 6: odpověď = Claude + první zvuk (tts_ms z firmwaru 28.11. 15:00 = zvuk po první větě). Zelená < 2 s, oranžová < 4 s, jinak červená. */
export function hodnoceniOdpovedi(ms: number): { tone: Tone; slovo: string } {
  if (ms < 2000) return { tone: 'ok', slovo: 'rychlá' };
  if (ms < 4000) return { tone: 'warn', slovo: 'pomalejší' };
  return { tone: 'danger', slovo: 'pomalá' };
}

function Latency({ reply }: { reply: Reply }) {
  const odpoved = reply.claude_ms !== undefined && reply.tts_first_ms !== undefined ? reply.claude_ms + reply.tts_first_ms : undefined;
  if (odpoved === undefined && reply.stt_ms === undefined) return null;
  const h = odpoved === undefined ? null : hodnoceniOdpovedi(odpoved);
  return (
    <dl className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-2 text-sm text-text-muted" aria-label="Odezva Huga">
      {h && odpoved !== undefined ? (
        <div className="flex items-center gap-1.5" title={`Claude ${number.format(reply.claude_ms ?? 0)} ms + první zvuk ${number.format(reply.tts_first_ms ?? 0)} ms`}>
          <dt>Odpověď</dt>
          <dd><Badge tone={h.tone}>{number.format(odpoved)} ms, {h.slovo}</Badge></dd>
        </div>
      ) : null}
      {reply.stt_ms !== undefined ? (
        <div className="flex gap-1"><dt>Přepis</dt><dd className="font-medium tabular-nums">{number.format(reply.stt_ms)} ms</dd></div>
      ) : null}
    </dl>
  );
}

function ProsbaRow({ entry }: { entry: Prosba }) {
  const kratce = textUpozorneni(entry);
  const IkonaPotreby = ikonaKomponenta(entry) ?? HandHelping;
  const maPodrobnosti = Boolean(
    (entry.vzkaz?.trim() && entry.vzkaz.trim() !== kratce)
    || (entry.popis?.trim() && entry.popis.trim() !== kratce)
    || entry.citace?.trim(),
  );
  return (
    <li className="w-fit max-w-[95%] self-start rounded-lg border border-warn bg-warn/15 px-4 py-3 sm:max-w-[80%]">
      <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <IkonaPotreby className="h-4 w-4 text-warn-ink" aria-hidden />
        <span className="font-semibold text-warn-ink">Dítě prosí</span>
        <span className="text-text-muted"><EventTime time={entry.cas} /></span>
      </div>
      <p className="break-words font-medium [overflow-wrap:anywhere]">{kratce}</p>
      {maPodrobnosti ? (
        <details className="mt-2 border-t border-border pt-1 text-sm text-text-muted">
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-text">Podrobnosti</summary>
          {entry.vzkaz?.trim() && entry.vzkaz.trim() !== kratce ? <p className="mb-1 break-words [overflow-wrap:anywhere]">Prosba: {entry.vzkaz.trim()}</p> : null}
          {entry.popis?.trim() && entry.popis.trim() !== kratce ? <p className="mb-1 break-words [overflow-wrap:anywhere]">{entry.popis.trim()}</p> : null}
          {entry.citace?.trim() ? <p className="break-words [overflow-wrap:anywhere]">„{entry.citace.trim()}“</p> : null}
        </details>
      ) : null}
    </li>
  );
}

function Preklad({ text }: { text: string }) {
  return <p className="mt-1 whitespace-pre-wrap break-words text-sm text-text-muted [overflow-wrap:anywhere]">Česky: {text}</p>;
}

function TimelineRow({ entry, anchor, target, prekladDitete }: { entry: TimelineEntry; anchor?: string; target: (node: HTMLLIElement | null) => void; prekladDitete?: string }) {
  if (entry.typ === 'upozorneni') return <ProsbaRow entry={entry} />;
  if (entry.typ !== 'replika') {
    return (
      <li className="flex items-center gap-3 text-center text-sm text-text-muted before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        <span>{entry.typ === 'rozhovor_start' ? 'Začátek rozhovoru' : 'Konec rozhovoru'} <span aria-hidden="true">·</span> <EventTime time={entry.cas} /></span>
      </li>
    );
  }
  const id = `replika-${entry.id}`;
  const highlighted = anchor === id;
  const level = entry.kdo === 'dite' ? entry.uroven : undefined;
  const bubble = level ? TONE_SOFT[tones[level]] : 'border-border';
  return (
    <li id={id} ref={highlighted ? target : undefined} tabIndex={highlighted ? -1 : undefined} className={`w-fit max-w-[95%] scroll-m-2 rounded-lg border px-4 py-3 sm:max-w-[80%] ${alignment[entry.kdo]} ${bubble} ${highlighted ? 'outline outline-2 outline-offset-2 outline-accent' : ''}`}>
      <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">{titles[entry.kdo]}</span>
        <span className="text-text-muted"><EventTime time={entry.cas} /></span>
        {level && <Badge tone={tones[level]}>{UROVEN_POPIS[level]}</Badge>}
      </div>
      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{entry.text}</p>
      {entry.kdo === 'hugo' && entry.preklad?.trim() ? <Preklad text={entry.preklad.trim()} /> : null}
      {entry.kdo === 'dite' && prekladDitete ? <Preklad text={prekladDitete} /> : null}
      {entry.kdo === 'hugo' && <Latency reply={entry} />}
    </li>
  );
}

function getAnchor(hash: string) {
  if (!hash.startsWith('#replika-')) return undefined;
  try { return decodeURIComponent(hash.slice(1)); } catch { return undefined; }
}

function ConversationTimeline({ id }: { id: string }) {
  const { vyprsela } = usePinGate();
  const { hash } = useLocation();
  const anchor = getAnchor(hash);
  const [filter, setFilter] = useState({ anchor, importantOnly: false });
  const importantOnly = filter.anchor === anchor && filter.importantOnly;
  const [result, setResult] = useState<{ id: string; importantOnly: boolean; entries: TimelineEntry[] }>();
  const [error, setError] = useState('');
  const { spojeni } = useLive();
  const refresh = useRef<() => void>(() => {});
  const scroller = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const target = useRef<HTMLLIElement | null>(null);
  const lastJump = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    let active = true;
    let running = false;
    let queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      running = true;
      queued = false;
      try {
        const events = await api.rozhovory(id, importantOnly);
        if (!active) return;
        setError('');
        setResult({ id, importantOnly, entries: events.filter(doOsy) });
      } catch (cause) {
        if (!active) return;
        if (cause instanceof ApiChyba && cause.status === 401) {
          active = false;
          setResult(undefined);
          vyprsela();
        } else {
          setError(cause instanceof ApiChyba ? cause.message : 'Rozhovory se nepodařilo načíst.');
        }
      } finally {
        running = false;
        if (queued && active) schedule();
      }
    }
    function schedule() {
      if (!active) return;
      if (running) { queued = true; return; }
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void load();
      }, 120);
    }
    setError('');
    refresh.current = schedule;
    schedule();
    return () => { active = false; clearTimeout(timer); };
  }, [id, importantOnly, vyprsela]);

  useSseEvent<{ zarizeni: string }>('rozhovor', ({ zarizeni }) => {
    if (zarizeni === id) refresh.current();
  });
  useEffect(() => { if (spojeni === 'pripojeno') refresh.current(); }, [spojeni]);

  const rows = result?.id === id && result.importantOnly === importantOnly ? result.entries : undefined;
  const preklady = useMemo(() => prekladyDitete(rows ?? []), [rows]);
  useLayoutEffect(() => {
    const list = scroller.current;
    if (!list) return;
    if (target.current && target.current !== lastJump.current) {
      lastJump.current = target.current;
      followLatest.current = false;
      target.current.focus({ preventScroll: true });
      target.current.scrollIntoView({ block: 'center' });
    } else if (followLatest.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [rows, anchor]);

  return (
    <div className="space-y-4">
      <Switch checked={importantOnly} onChange={(checked) => setFilter({ anchor, importantOnly: checked })}>Jen důležité</Switch>
      {error && <Banner tone="danger" action={<Button onClick={() => refresh.current()}>Zkusit znovu</Button>}>{error}</Banner>}
      {!rows && !error && <p role="status" className="text-text-muted">Načítám rozhovory…</p>}
      {rows && rows.length === 0 && <p className="text-text-muted">{importantOnly ? 'Žádné důležité repliky.' : 'Medvídek zatím nemá uložené rozhovory.'}</p>}
      {rows && anchor && !importantOnly && !rows.some((entry) => entry.typ === 'replika' && `replika-${entry.id}` === anchor) && <p role="status" className="text-text-muted">Odkazovaná replika už není dostupná.</p>}
      {rows && rows.length > 0 && (
        <ol ref={scroller} tabIndex={0} aria-label="Přepis rozhovorů" className="flex max-h-[65vh] min-w-0 flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-bg p-3 sm:p-4" onScroll={(event) => {
          const list = event.currentTarget;
          followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 32;
        }}>
          {rows.map((entry) => <TimelineRow key={entry.id} entry={entry} anchor={anchor} prekladDitete={preklady.get(entry.id)} target={(node) => { target.current = node; }} />)}
        </ol>
      )}
    </div>
  );
}

export function ConversationPanel({ id }: { id: string }) {
  return (
    <div className="space-y-4">
      <Banner tone="info">Citlivá data — jen pro zdravotnický personál.</Banner>
      <PinGate titulek="Rozhovory jen pro personál"><ConversationTimeline id={id} /></PinGate>
    </div>
  );
}
