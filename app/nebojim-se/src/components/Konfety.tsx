/** Konfety z malých pixelových čtverečků v barvách palety. Vybuchnou z jednoho místa a padají s gravitací. */
import { memo, useEffect, useMemo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { barvy } from '../theme';

/** malý deterministický generátor (mulberry32), ať je výpočet čistý */
function generator(seed: number) {
  let a = seed * 2654435761;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BARVY = [barvy.lav, barvy.pink, barvy.mint, barvy.peach, barvy.sky, barvy.lavLight, barvy.pinkDark];

const Kousek = memo(function Kousek({ x0, y0, vx, vy, barva, vel, rot, zpozdeni, vyska }: { x0: number; y0: number; vx: number; vy: number; barva: string; vel: number; rot: number; zpozdeni: number; vyska: number }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.set(withDelay(zpozdeni, withTiming(1, { duration: 2200, easing: Easing.linear })));
  }, [t, zpozdeni]);
  const styl = useAnimatedStyle(() => {
    const s = t.value * 2.2; // sekundy
    const g = vyska * 0.9;
    return {
      opacity: t.value < 0.85 ? 1 : (1 - t.value) / 0.15,
      transform: [{ translateX: x0 + vx * s }, { translateY: y0 + vy * s + 0.5 * g * s * s }, { rotate: `${rot * s}deg` }],
    };
  });
  return <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: vel, height: vel, backgroundColor: barva }, styl]} />;
});

/** Jedno odpálení; nové odpálení = nový `klic`. */
export function Konfety({ klic, pocet = 42, odkud }: { klic: number; pocet?: number; odkud?: { x: number; y: number } }) {
  const { width, height } = useWindowDimensions();
  const omezit = useReducedMotion();
  const kusy = useMemo(() => {
    const x = odkud?.x ?? width / 2;
    const y = odkud?.y ?? height * 0.35;
    const nahoda = generator(klic + 1);
    return Array.from({ length: pocet }, (_, i) => {
      const uhel = -Math.PI / 2 + (nahoda() - 0.5) * Math.PI * 1.1;
      const rychlost = height * (0.45 + nahoda() * 0.55);
      return {
        key: `${klic}-${i}`,
        x0: x,
        y0: y,
        vx: Math.cos(uhel) * rychlost * 0.8,
        vy: Math.sin(uhel) * rychlost,
        barva: BARVY[i % BARVY.length],
        vel: 7 + Math.round(nahoda() * 6),
        rot: (nahoda() - 0.5) * 720,
        zpozdeni: nahoda() * 120,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klic]);
  if (omezit || klic === 0) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {kusy.map(({ key, ...k }) => (
        <Kousek key={key} {...k} vyska={height} />
      ))}
    </View>
  );
}
