/**
 * Znak HUGO: pixelové srdce (7 × 6 bodů) s růžovým bodem uprostřed. Jednobarevná verze má místo bodu otvor.
 * Stejný obrys je v ikoně aplikace, v oznámeních i na úvodní obrazovce Androidu (native/res/drawable).
 */
export const SRDCE = 'M1,0H3V1H4V0H6V1H7V3H6V4H5V5H4V6H3V5H2V4H1V3H0V1H1Z M3,2H4V3H3Z';
export const BOD = 'M3,2H4V3H3Z';

export function Srdce({ velikost = 28, jednobarevne = false }: { velikost?: number; jednobarevne?: boolean }) {
  return (
    <svg width={velikost} height={(velikost * 6) / 7} viewBox="0 0 7 6" aria-hidden shapeRendering="crispEdges">
      <path d={SRDCE} fillRule="evenodd" fill={jednobarevne ? 'currentColor' : 'var(--logo)'} />
      {jednobarevne ? null : <path d={BOD} fill="var(--logo-pixel)" />}
    </svg>
  );
}

/** Srdce a slovo „max“, jako v logu. */
export function Logo({ velikost = 30 }: { velikost?: number }) {
  return (
    <span className="logo" aria-label="HUGO Centrum">
      <Srdce velikost={velikost} />
      <span aria-hidden>hugo</span>
    </span>
  );
}
