/** Společné věci her: rozměr hrací plochy, postavička pro EKG, pokyn nad hrou. */
import { useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { barvy, pismo } from '../theme';
import { Text } from 'react-native';

export interface HraProps {
  onHotovo: () => void;
}

export const VYSKA_HRY = 340;

/** Plocha hry: změří si šířku, děti dostanou (w, h). */
export function Plocha({ children, barva = barvy.white, vyska = VYSKA_HRY }: { children: (w: number, h: number) => ReactNode; barva?: string; vyska?: number }) {
  const [w, setW] = useState(0);
  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width))}
      style={{ height: vyska, borderRadius: 20, backgroundColor: barva, borderWidth: 2, borderColor: barvy.line, overflow: 'hidden' }}
    >
      {w > 0 ? children(w, vyska - 4) : null}
    </View>
  );
}

export function Pokyn({ children, barva = barvy.fg2 }: { children: ReactNode; barva?: string }) {
  return (
    <Text style={{ fontFamily: pismo.mono, fontSize: 13, color: barva, textAlign: 'center', marginTop: 10 }} accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

/** Postavička dítěte (obrys) pro EKG. Rozměr podle plochy, vrací i pozice deseti nálepek. */
export function bodyEkg(w: number, h: number) {
  const cx = w / 2;
  const s = Math.min(w / 300, h / 330);
  const y0 = (h - 320 * s) / 2;
  const p = (x: number, y: number) => ({ x: cx + x * s, y: y0 + y * s });
  return {
    s,
    // 6 na hrudníku v oblouku, 2 zápěstí, 2 kotníky
    cile: [p(-34, 104), p(-14, 112), p(6, 116), p(24, 116), p(40, 110), p(54, 100), p(-104, 170), p(104, 170), p(-34, 300), p(34, 300)],
    hlava: p(0, 34),
    p,
  };
}

export function Postavicka({ w, h }: { w: number; h: number }) {
  const { s, p } = bodyEkg(w, h);
  const telo = p(-58, 74);
  const ruL = p(-112, 80);
  const ruP = p(76, 80);
  const noL = p(-50, 196);
  const noP = p(14, 196);
  const hl = p(0, 34);
  const c = barvy.peach;
  return (
    <Svg width={w} height={h} style={{ position: 'absolute' }}>
      <Circle cx={hl.x} cy={hl.y} r={32 * s} fill={c} />
      <Rect x={hl.x - 30 * s} y={hl.y - 34 * s} width={60 * s} height={20 * s} rx={10 * s} fill={barvy.lav} />
      <Rect x={hl.x - 14 * s} y={hl.y - 2 * s} width={7 * s} height={7 * s} fill={barvy.ink} />
      <Rect x={hl.x + 8 * s} y={hl.y - 2 * s} width={7 * s} height={7 * s} fill={barvy.ink} />
      <Rect x={hl.x - 6 * s} y={hl.y + 14 * s} width={12 * s} height={4 * s} fill={barvy.ink} />
      <Rect x={telo.x} y={telo.y} width={116 * s} height={128 * s} rx={22 * s} fill={c} />
      <Rect x={ruL.x} y={ruL.y} width={36 * s} height={104 * s} rx={18 * s} fill={c} />
      <Rect x={ruP.x} y={ruP.y} width={36 * s} height={104 * s} rx={18 * s} fill={c} />
      <Rect x={noL.x} y={noL.y} width={36 * s} height={118 * s} rx={18 * s} fill={c} />
      <Rect x={noP.x} y={noP.y} width={36 * s} height={118 * s} rx={18 * s} fill={c} />
      <Rect x={telo.x} y={telo.y + 100 * s} width={116 * s} height={40 * s} rx={10 * s} fill={barvy.sky} />
    </Svg>
  );
}
