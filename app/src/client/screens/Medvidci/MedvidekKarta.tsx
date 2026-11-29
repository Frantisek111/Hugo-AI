import { useId } from 'react';
import { MessageSquareText, MonitorPlay, ScrollText, Star, Undo2 } from 'lucide-react';
import type { Upozorneni } from '@shared/udalosti';
import { detiText, type PohledZarizeni } from '../../lib/zarizeni';
import { Button, Card, cn, StatusDot } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { useKroky } from '../../vysetreni/useKroky';
import { useVysetreni } from '../../vysetreni/useVysetreni';
import { PozvatRodice } from '../Navstevy/PozvankaDialog';
import { KrokyRada } from './KrokyRada';
import { NastaveniOdkaz } from './NastaveniOdkaz';
import { PujcitDomu } from '../../domov/PujcitDomu';
import { planKarty, stavSlovem, type UpozorneniKarty } from './model';
import { Rozhovor } from './Rozhovor';
import { Strach } from './Strach';
import { InfoTecka, UpozorneniPruh } from './UpozorneniPruh';

export interface MedvidekKartaProps {
  pohled: PohledZarizeni;
  upozorneni: UpozorneniKarty;
  onVyresit: (u: Upozorneni) => void;
  onPrepis: () => void;
  onRict: () => void;
  onSouhrn: () => void;
  onVratit: () => void;
}

const MALE = 'min-h-11 coarse:min-h-11';

/**
 * Velká karta medvídka u dítěte: kdo a co, prosby, kroky vyšetření s jedním velkým tlačítkem, strach, plán,
 * poslední věty rozhovoru a malé akce. Sestra tu zvládne celé vyšetření bez odchodu z obrazovky.
 */
export function MedvidekKarta({ pohled, upozorneni, onVyresit, onPrepis, onRict, onSouhrn, onVratit }: MedvidekKartaProps) {
  const { device } = pohled;
  const v = useVysetreni(device.id);
  const { odesilam, chyba, poslat } = useKroky(device.id, v?.faze ?? null);
  const nadpisId = useId();
  const stav = stavSlovem(pohled);
  const plan = planKarty(v?.navsteva);
  const misto = [device.nazev, device.umisteni].filter(Boolean).join(', ');
  const navsteva = v?.navsteva && v.navsteva.stav !== 'uzavreno' && !v.navsteva.konec ? v.navsteva : null;

  return (
    <Card as="article" padding="none" aria-labelledby={nadpisId} className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 id={nadpisId} className="break-words text-xl font-semibold leading-tight">{detiText(device)}</h3>
          <p className="mt-0.5 break-words text-text-muted">
            <span className="font-medium text-text">{v?.vysetreniText ?? '—'}</span>
            {misto ? `, ${misto}` : ''}
          </p>
        </div>
        <div className="-me-2 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
          <InfoTecka pocet={upozorneni.info.length} />
          <span className="text-sm">
            <span className="sr-only">Medvídek: </span>
            <StatusDot tone={stav.tone} size={10} text={stav.slovo} />
          </span>
          <NastaveniOdkaz id={device.id} nazev={device.nazev} />
        </div>
      </header>

      <UpozorneniPruh upozorneni={upozorneni} onVyresit={onVyresit} />

      {v ? (
        <KrokyRada
          kroky={v.kroky}
          aktualni={odesilam ?? v.faze}
          odesilam={odesilam}
          dostupny={v.dostupny}
          chyba={chyba}
          onKrok={(k) => void poslat(k)}
          onVratit={onVratit}
        />
      ) : null}

      {navsteva ? (
        <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {/* novou platnost mezitím drží dialog, pak ji přinese živý snapshot */}
          <PozvatRodice navsteva={navsteva} onZmena={() => undefined} variant="ghost" className={cn(MALE, '-ms-3.5')} ukazatPlatnost />
        </div>
      ) : null}

      {/* Hugo domů: půjčit rodiči / štítek „Doma · Tomáš · do 12. 12.“ */}
      <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <PujcitDomu zarizeni={device.id} nazev={device.nazev} kompaktni />
      </div>

      <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
        <Strach pred={v?.pred} po={v?.po} />
        {plan ? (
          <div className="flex min-w-0 flex-col gap-1">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-text-muted">
              <Star aria-hidden className="h-3.5 w-3.5" />
              Statečný plán
            </h4>
            <p className={cn('truncate text-sm', plan.plan ? 'font-medium' : 'text-text-muted')} title={plan.plan ?? undefined}>
              {plan.plan ?? 'Zatím není'}
            </p>
            <p className="num text-xs text-text-muted">připraveno {plan.pripraveno}/{plan.celkem} kroků</p>
          </div>
        ) : null}
      </div>

      <Rozhovor id={device.id} onOtevrit={onPrepis} />

      <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 sm:flex sm:flex-wrap">
        <Button variant="secondary" className={MALE} icon={<MessageSquareText className="h-4 w-4" />} onClick={onRict}>Říct dítěti…</Button>
        <Button variant="secondary" className={MALE} icon={<ScrollText className="h-4 w-4" />} onClick={onSouhrn}>Souhrn</Button>
        <a
          href={`/prezentace?medvidek=${encodeURIComponent(device.id)}`}
          target="_blank"
          rel="noopener"
          className={cn('inline-flex items-center justify-center gap-2 rounded font-medium', BUTTON_VARIANT.secondary, BUTTON_SIZE.md, MALE)}
        >
          <MonitorPlay aria-hidden className="h-4 w-4" />
          Na projektor
          <span className="sr-only"> (otevře se v novém okně)</span>
        </a>
        <Button variant="secondary" className={cn(MALE, 'sm:ms-auto')} icon={<Undo2 className="h-4 w-4" />} onClick={onVratit}>Odepnout pacienta</Button>
      </div>
    </Card>
  );
}
