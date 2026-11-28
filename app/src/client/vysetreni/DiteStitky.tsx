import { stitekStrachu } from './model';
import { JazykStitek } from './JazykStitek';
import { StrachStitek } from './StrachPredPo';
import { useVysetreni } from './useVysetreni';

/** Štítky u dítěte v tabulkách a na kartách: jazyk (když není čeština) a strach před a po. Bez údajů nic neukáže. */
export function DiteStitky({ id }: { id: string }) {
  const v = useVysetreni(id);
  if (!v || (v.jazyk === 'cs' && stitekStrachu(v.pred, v.po) == null)) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      <JazykStitek jazyk={v.jazyk} />
      <StrachStitek pred={v.pred} po={v.po} />
    </span>
  );
}
