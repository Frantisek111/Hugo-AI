import { memo } from 'react';
import Svg, { Rect } from 'react-native-svg';
import { paletaPixelu, sprity, type SpriteId } from './sprites';
import { barvy as tema } from '../theme';

/** Pixelový obrázek: řádky znaků → obdélníky (sousední pixely stejné barvy se slijí do jednoho). */
export const PixelArt = memo(function PixelArt({
  sprite,
  radky,
  velikost = 48,
  barvy,
}: {
  sprite?: SpriteId;
  radky?: readonly string[];
  velikost?: number;
  /** přebarvení znaků, např. { l: '#ccc' } pro zamčené */
  barvy?: Record<string, string>;
}) {
  const r = radky ?? (sprite ? sprity[sprite] : []);
  const sirka = Math.max(...r.map((x) => x.length), 1);
  const vyska = r.length || 1;
  const rects: { x: number; y: number; w: number; c: string }[] = [];
  r.forEach((radek, y) => {
    let x = 0;
    while (x < radek.length) {
      const ch = radek[x];
      if (ch === '.' || ch === ' ') {
        x++;
        continue;
      }
      let w = 1;
      while (radek[x + w] === ch) w++;
      const c = barvy?.[ch] ?? paletaPixelu[ch];
      if (c) rects.push({ x, y, w, c });
      x += w;
    }
  });
  return (
    <Svg width={velikost} height={(velikost * vyska) / sirka} viewBox={`0 0 ${sirka} ${vyska}`}>
      {rects.map((p, i) => (
        // +0.02 překryv, ať mezi pixely nesvítí vlasové spáry
        <Rect key={i} x={p.x} y={p.y} width={p.w + 0.02} height={1.02} fill={p.c} />
      ))}
    </Svg>
  );
});

/** Šedá verze pro zamčené věci. */
export const sedePixely: Record<string, string> = Object.fromEntries(
  Object.keys(paletaPixelu).map((k) => [k, k === 'k' ? tema.fg2 : k === 'w' || k === 'c' ? tema.cream : tema.greyText]),
);
