/** Ťukací hry: gel na bříško (ultrazvuk) a sundávání nálepek (EKG, hotovo). */
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Ellipse, Rect } from 'react-native-svg';
import { PixelArt } from '../components/PixelArt';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy } from '../theme';
import { Plocha, Pokyn, Postavicka, bodyEkg, type HraProps } from './spolecne';

/* ------------------------------------------------------------------ gel */

const POCET_GELU = 6;

const Kapka = memo(function Kapka({ x, y, r }: { x: number; y: number; r: number }) {
  const m = useSharedValue(0);
  useEffect(() => {
    m.set(withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }));
  }, [m]);
  const styl = useAnimatedStyle(() => ({ transform: [{ scaleX: 0.6 + m.value * 0.5 }, { scaleY: m.value }], opacity: Math.min(1, m.value * 2) }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: x - r, top: y - r * 0.75, width: r * 2, height: r * 1.5, borderRadius: r, backgroundColor: 'rgba(143,183,236,0.75)' }, styl]}>
      <View style={{ position: 'absolute', left: r * 0.45, top: r * 0.3, width: r * 0.45, height: r * 0.3, borderRadius: r, backgroundColor: 'rgba(255,255,255,0.8)' }} />
    </Animated.View>
  );
});

export function Bricho({ w, h }: { w: number; h: number }) {
  return (
    <Svg width={w} height={h} style={{ position: 'absolute' }}>
      <Ellipse cx={w / 2} cy={h / 2 + 10} rx={w * 0.42} ry={h * 0.4} fill={barvy.peach} />
      <Ellipse cx={w / 2} cy={h / 2 + 26} rx={6} ry={8} fill={barvy.peachLip} />
      <Rect x={w * 0.08} y={h - 34} width={w * 0.84} height={34} rx={12} fill={barvy.sky} />
    </Svg>
  );
}

export function Gel({ onHotovo }: HraProps) {
  const [kapky, setKapky] = useState<{ x: number; y: number; r: number }[]>([]);
  const hotovo = kapky.length >= POCET_GELU;
  const tuk = (e: GestureResponderEvent, w: number, h: number) => {
    if (hotovo) return;
    const { locationX: x, locationY: y } = e.nativeEvent;
    // jen na bříško
    const dx = (x - w / 2) / (w * 0.42);
    const dy = (y - (h / 2 + 10)) / (h * 0.4);
    if (dx * dx + dy * dy > 1) return;
    zahrat('bublina');
    void hmat.lehce();
    setKapky((k) => {
      const n = [...k, { x, y, r: 22 + Math.random() * 14 }];
      if (n.length === POCET_GELU) {
        setTimeout(() => zahrat('ding'), 200);
        void hmat.uspech();
        setTimeout(onHotovo, 1000);
      }
      return n;
    });
  };
  return (
    <View>
      <Plocha barva={barvy.peachLight}>
        {(w, h) => (
          <Pressable onPress={(e) => tuk(e, w, h)} style={{ width: w, height: h }} accessibilityLabel={cs.hry.gelTukej}>
            <Bricho w={w} h={h} />
            {kapky.map((k, i) => (
              <Kapka key={i} {...k} />
            ))}
            <View style={{ position: 'absolute', right: 14, top: 12 }} pointerEvents="none">
              <PixelArt sprite="gel" velikost={44} />
            </View>
          </Pressable>
        )}
      </Plocha>
      <Pokyn>{hotovo ? cs.lekce.hraHotova : `${cs.hry.gelTukej} (${kapky.length}/${POCET_GELU})`}</Pokyn>
    </View>
  );
}

/* ------------------------------------------------------------------ sundat nálepky */

const Sundavaci = memo(function Sundavaci({ x, y, onSundat }: { x: number; y: number; onSundat: () => void }) {
  const m = useSharedValue(1);
  const r = useSharedValue(0);
  const pryc = useRef(false);
  const styl = useAnimatedStyle(() => ({ transform: [{ scale: m.value }, { rotate: `${r.value}deg` }, { translateY: (1 - m.value) * -30 }], opacity: m.value }));
  return (
    <Animated.View style={[{ position: 'absolute', left: x - 22, top: y - 22, width: 44, height: 44 }, styl]}>
      <Pressable
        hitSlop={6}
        accessibilityLabel="nálepka"
        onPress={() => {
          if (pryc.current) return;
          pryc.current = true;
          r.set(withTiming(35, { duration: 200 }));
          m.set(withTiming(0, { duration: 260 }));
          onSundat();
        }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        <PixelArt sprite="nalepka" velikost={30} />
      </Pressable>
    </Animated.View>
  );
});

export function SundatNalepky({ onHotovo }: HraProps) {
  const [sundano, setSundano] = useState(0);
  const pocet = useRef(0);
  return (
    <View>
      <Plocha barva={barvy.skyLight}>
        {(w, h) => {
          const b = bodyEkg(w, h);
          return (
            <View style={{ width: w, height: h }}>
              <Postavicka w={w} h={h} />
              {b.cile.map((c, i) => (
                <Sundavaci
                  key={i}
                  x={c.x}
                  y={c.y}
                  onSundat={() => {
                    zahrat('cvak');
                    void hmat.lehce();
                    pocet.current += 1;
                    setSundano(pocet.current);
                    if (pocet.current === b.cile.length) {
                      setTimeout(() => zahrat('ding'), 150);
                      void hmat.uspech();
                      setTimeout(onHotovo, 900);
                    }
                  }}
                />
              ))}
            </View>
          );
        }}
      </Plocha>
      <Pokyn>{sundano >= 10 ? cs.lekce.hraHotova : `${cs.hry.sundatTukej} (${sundano}/10)`}</Pokyn>
    </View>
  );
}
