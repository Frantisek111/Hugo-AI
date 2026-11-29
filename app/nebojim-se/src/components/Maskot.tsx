/**
 * Hugo: pixelové srdce 7×6 jako SVG mřížka. Oči a pusa jsou pixely navíc, takže každý jde animovat.
 * Nálady: klid (houpání, mrkání), mluvi (pusa), radost (skok s pružením), dych (4 s nádech, 4 s výdech,
 * růžový pixel svítí), spi, hrdy (jiskry kolem). Při omezení pohybu jen jemné prolnutí bez skákání.
 */
import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Rect, G } from 'react-native-svg';
import { barvy } from '../theme';

export type Nalada = 'klid' | 'mluvi' | 'radost' | 'dych' | 'spi' | 'hrdy';

const SRDCE = ['.##.##.', '#######', '###P###', '.#####.', '..###..', '...#...'];
const ARect = Animated.createAnimatedComponent(Rect);
const AG = Animated.createAnimatedComponent(G);

// pixely srdce kromě růžového (ten se kreslí zvlášť, aby mohl svítit)
const pixely: { x: number; y: number }[] = [];
SRDCE.forEach((r, y) => [...r].forEach((ch, x) => ch === '#' && pixely.push({ x, y })));

function Jiskra({ x, y, zpozdeni }: { x: number; y: number; zpozdeni: number }) {
  const o = useSharedValue(0);
  useEffect(() => {
    o.set(withDelay(zpozdeni, withRepeat(withSequence(withTiming(1, { duration: 380 }), withTiming(0.15, { duration: 520 })), -1, true)));
    return () => cancelAnimation(o);
  }, [o, zpozdeni]);
  const props = useAnimatedProps(() => ({ opacity: o.value }));
  return (
    <AG animatedProps={props}>
      <Rect x={x} y={y - 0.5} width={0.5} height={1.5} fill={barvy.peach} />
      <Rect x={x - 0.5} y={y} width={1.5} height={0.5} fill={barvy.peach} />
    </AG>
  );
}

export const Maskot = memo(function Maskot({
  nalada = 'klid',
  velikost = 96,
  meritko,
}: {
  nalada?: Nalada;
  velikost?: number;
  /** vnější řízení velikosti (dýchací balónek); jinak se dýchá samo */
  meritko?: SharedValue<number>;
}) {
  const omezit = useReducedMotion();
  const posun = useSharedValue(0);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const dech = useSharedValue(1);
  const zar = useSharedValue(0.35);
  const [mrk, setMrk] = useState(false);
  const [pusa, setPusa] = useState(false);

  // pohyb celého srdce podle nálady
  useEffect(() => {
    cancelAnimation(posun);
    cancelAnimation(sx);
    cancelAnimation(sy);
    cancelAnimation(dech);
    cancelAnimation(zar);
    posun.set(0);
    sx.set(1);
    sy.set(1);
    dech.set(1);
    zar.set(0.35);
    if (omezit) {
      if (nalada === 'dych') zar.value = withRepeat(withSequence(withTiming(1, { duration: 4000 }), withTiming(0.3, { duration: 4000 })), -1);
      return;
    }
    const plynule = Easing.inOut(Easing.sin);
    if (nalada === 'klid' || nalada === 'mluvi' || nalada === 'hrdy') {
      posun.set(withRepeat(withSequence(withTiming(-velikost * 0.04, { duration: 900, easing: plynule }), withTiming(0, { duration: 900, easing: plynule })), -1));
    } else if (nalada === 'radost') {
      posun.value = withRepeat(
        withSequence(withTiming(0, { duration: 120 }), withSpring(-velikost * 0.22, { damping: 9, stiffness: 260 }), withSpring(0, { damping: 12, stiffness: 300 }), withDelay(280, withTiming(0, { duration: 1 }))),
        -1,
      );
      sy.set(withRepeat(withSequence(withTiming(0.82, { duration: 120 }), withSpring(1.08, { damping: 8 }), withSpring(1, { damping: 12 }), withDelay(280, withTiming(1, { duration: 1 }))), -1));
      sx.set(withRepeat(withSequence(withTiming(1.14, { duration: 120 }), withSpring(0.94, { damping: 8 }), withSpring(1, { damping: 12 }), withDelay(280, withTiming(1, { duration: 1 }))), -1));
    } else if (nalada === 'dych') {
      dech.set(withRepeat(withSequence(withTiming(1.12, { duration: 4000, easing: plynule }), withTiming(1, { duration: 4000, easing: plynule })), -1));
      zar.set(withRepeat(withSequence(withTiming(1, { duration: 4000, easing: plynule }), withTiming(0.3, { duration: 4000, easing: plynule })), -1));
    } else if (nalada === 'spi') {
      posun.set(withRepeat(withSequence(withTiming(velikost * 0.02, { duration: 2200, easing: plynule }), withTiming(0, { duration: 2200, easing: plynule })), -1));
    }
  }, [nalada, omezit, velikost, posun, sx, sy, dech, zar]);

  // mrkání každé 3–5 s
  useEffect(() => {
    if (nalada === 'spi') return;
    let t: ReturnType<typeof setTimeout>;
    const dalsi = () => {
      t = setTimeout(() => {
        setMrk(true);
        t = setTimeout(() => {
          setMrk(false);
          dalsi();
        }, 140);
      }, 3000 + Math.random() * 2000);
    };
    dalsi();
    return () => clearTimeout(t);
  }, [nalada]);

  // pusa při mluvení
  useEffect(() => {
    if (nalada !== 'mluvi') return;
    const t = setInterval(() => setPusa((p) => !p), 170);
    return () => clearInterval(t);
  }, [nalada]);

  const styl = useAnimatedStyle(() => {
    const m = meritko ? meritko.value : dech.value;
    return { transform: [{ translateY: posun.value }, { scaleX: sx.value * m }, { scaleY: sy.value * m }] };
  });
  const zarProps = useAnimatedProps(() => ({ opacity: meritko ? 0.3 + (meritko.value - 1) * 5 : zar.value }));

  const oci = (() => {
    if (nalada === 'spi') return [{ x: 1.8, y: 1.55, w: 1.1, h: 0.25 }, { x: 4.1, y: 1.55, w: 1.1, h: 0.25 }];
    if (mrk) return [{ x: 2, y: 1.6, w: 0.8, h: 0.22 }, { x: 4.2, y: 1.6, w: 0.8, h: 0.22 }];
    if (nalada === 'radost' || nalada === 'hrdy') return [{ x: 2, y: 1.05, w: 0.8, h: 0.5 }, { x: 4.2, y: 1.05, w: 0.8, h: 0.5 }];
    return [{ x: 2, y: 1, w: 0.8, h: 0.8 }, { x: 4.2, y: 1, w: 0.8, h: 0.8 }];
  })();
  const usta =
    nalada === 'mluvi'
      ? pusa
        ? { x: 3.1, y: 3, w: 0.8, h: 0.8, c: barvy.pinkDark }
        : { x: 2.9, y: 3.25, w: 1.2, h: 0.3, c: barvy.ink }
      : nalada === 'radost' || nalada === 'hrdy'
        ? { x: 2.7, y: 3, w: 1.6, h: 0.6, c: barvy.ink }
        : nalada === 'spi'
          ? { x: 3.2, y: 3.2, w: 0.6, h: 0.3, c: barvy.ink }
          : { x: 3, y: 3.15, w: 1, h: 0.4, c: barvy.ink };

  return (
    <View style={{ width: velikost, height: velikost * 0.95, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[{ width: velikost, height: velikost * 0.95 }, styl]}>
        <Svg width="100%" height="100%" viewBox="-2 -2.2 11 10.4">
          {pixely.map((p) => (
            <Rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width={1.02} height={1.02} fill={barvy.lav} />
          ))}
          {/* růžové „tlačítko“ a jeho záře */}
          <ARect x={2.6} y={1.6} width={1.8} height={1.8} fill={barvy.pink} animatedProps={zarProps} />
          <Rect x={3} y={2} width={1.02} height={1.02} fill={barvy.pink} />
          {oci.map((o, i) => (
            <Rect key={i} x={o.x} y={o.y} width={o.w} height={o.h} fill={barvy.ink} />
          ))}
          <Rect x={usta.x} y={usta.y} width={usta.w} height={usta.h} fill={usta.c} />
          {nalada === 'spi' ? (
            <G>
              <Rect x={6.6} y={-0.8} width={0.9} height={0.25} fill={barvy.lavLight} />
              <Rect x={7.1} y={-0.55} width={0.25} height={0.5} fill={barvy.lavLight} />
              <Rect x={6.6} y={-0.1} width={0.9} height={0.25} fill={barvy.lavLight} />
            </G>
          ) : null}
          {nalada === 'hrdy' && !omezit ? (
            <>
              <Jiskra x={-1.2} y={0} zpozdeni={0} />
              <Jiskra x={7.6} y={-0.6} zpozdeni={250} />
              <Jiskra x={8} y={4} zpozdeni={500} />
              <Jiskra x={-1.4} y={4.6} zpozdeni={750} />
            </>
          ) : null}
        </Svg>
      </Animated.View>
    </View>
  );
});
