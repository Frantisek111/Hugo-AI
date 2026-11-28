/* eslint-disable react-hooks/refs -- PanResponder: obsluha gest čte refy a čas, nevolá se při vykreslení */
/** Hry s přetahováním: náplast na ruku (odběr) a deset nálepek na postavičku (EKG). */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Rect } from 'react-native-svg';
import { PixelArt } from '../components/PixelArt';
import { hmat, zahrat } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy, pruzina } from '../theme';
import { Plocha, Pokyn, Postavicka, bodyEkg, type HraProps } from './spolecne';

/** Přetahovací věc. `pustit(x, y)` vrací cíl (střed), kam se přicvakne, nebo null = vrátit zpět. */
function Tahatko({ x, y, velikost, pustit, children, label }: { x: number; y: number; velikost: number; pustit: (x: number, y: number) => { x: number; y: number } | null; children: ReactNode; label: string }) {
  const px = useSharedValue(x);
  const py = useSharedValue(y);
  const m = useSharedValue(1);
  const start = useRef({ x, y });
  const hotovo = useRef(false);
  const pr = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !hotovo.current,
        onMoveShouldSetPanResponder: () => !hotovo.current,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.current = { x: px.value, y: py.value };
          m.set(withSpring(1.15, pruzina));
          void hmat.lehce();
        },
        onPanResponderMove: (_, g) => {
          px.set(start.current.x + g.dx);
          py.set(start.current.y + g.dy);
        },
        onPanResponderRelease: (_, g) => {
          m.set(withSpring(1, pruzina));
          const cil = pustit(start.current.x + g.dx, start.current.y + g.dy);
          if (cil) {
            hotovo.current = true;
            px.set(withSpring(cil.x, pruzina));
            py.set(withSpring(cil.y, pruzina));
          } else {
            px.set(withSpring(x, pruzina));
            py.set(withSpring(y, pruzina));
          }
        },
        onPanResponderTerminate: () => {
          m.set(withSpring(1, pruzina));
          px.set(withSpring(x, pruzina));
          py.set(withSpring(y, pruzina));
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const styl = useAnimatedStyle(() => ({ transform: [{ translateX: px.value - velikost / 2 }, { translateY: py.value - velikost / 2 }, { scale: m.value }] }));
  return (
    <Animated.View {...pr.panHandlers} accessibilityLabel={label} style={[{ position: 'absolute', left: 0, top: 0, width: velikost, height: velikost, alignItems: 'center', justifyContent: 'center' }, styl]}>
      {children}
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ náplast */

export function Naplast({ onHotovo }: HraProps) {
  const [hotovo, setHotovo] = useState(false);
  return (
    <View>
      <Plocha barva={barvy.pinkLight}>
        {(w, h) => {
          const cil = { x: w / 2, y: h * 0.38 };
          return (
            <View style={{ width: w, height: h }}>
              {/* ruka: předloktí přes celou plochu */}
              <Svg width={w} height={h} style={{ position: 'absolute' }}>
                <Rect x={-20} y={cil.y - 42} width={w + 40} height={84} rx={42} fill={barvy.peach} />
                <Rect x={-20} y={cil.y + 26} width={w + 40} height={16} rx={8} fill={barvy.peachLip} opacity={0.35} />
                <Rect x={w - 70} y={cil.y - 56} width={90} height={112} rx={40} fill={barvy.sky} />
                {!hotovo ? (
                  <Rect x={cil.x - 48} y={cil.y - 22} width={96} height={44} rx={10} fill="none" stroke={barvy.pinkDark} strokeWidth={3} strokeDasharray="8 6" />
                ) : null}
              </Svg>
              <Tahatko
                x={w / 2}
                y={h - 70}
                velikost={104}
                label="náplast"
                pustit={(x, y) => {
                  if (Math.hypot(x - cil.x, y - cil.y) > 70) {
                    void hmat.pozor();
                    return null;
                  }
                  setHotovo(true);
                  zahrat('cvak');
                  setTimeout(() => zahrat('ding'), 150);
                  void hmat.uspech();
                  setTimeout(onHotovo, 900);
                  return cil;
                }}
              >
                <PixelArt sprite="naplast" velikost={100} />
              </Tahatko>
            </View>
          );
        }}
      </Plocha>
      <Pokyn>{hotovo ? cs.lekce.hraHotova : cs.hry.naplastTahni}</Pokyn>
    </View>
  );
}

/* ------------------------------------------------------------------ EKG nálepky */

export function NalepkyEkg({ onHotovo }: HraProps) {
  const [obsazene, setObsazene] = useState<number[]>([]);
  const obs = useRef<number[]>([]);
  const zbyva = 10 - obsazene.length;
  return (
    <View>
      <Plocha barva={barvy.skyLight} vyska={400}>
        {(w, h) => {
          const plocha = bodyEkg(w, h - 70);
          return (
            <View style={{ width: w, height: h }}>
              <Postavicka w={w} h={h - 70} />
              {plocha.cile.map((c, i) =>
                obsazene.includes(i) ? null : (
                  <View key={i} style={{ position: 'absolute', left: c.x - 13, top: c.y - 13, width: 26, height: 26, borderRadius: 13, borderWidth: 2.5, borderColor: barvy.lav, borderStyle: 'dashed' }} />
                ),
              )}
              {/* hromádka: každá položená nálepka zůstane, nová se objeví dole */}
              {Array.from({ length: obsazene.length + (zbyva > 0 ? 1 : 0) }, (_, i) => (
                <Tahatko
                  key={i}
                  x={w / 2}
                  y={h - 38}
                  velikost={56}
                  label="nálepka"
                  pustit={(x, y) => {
                    let nej = -1;
                    let d = 48;
                    plocha.cile.forEach((c, j) => {
                      if (obs.current.includes(j)) return;
                      const dd = Math.hypot(c.x - x, c.y - y);
                      if (dd < d) {
                        d = dd;
                        nej = j;
                      }
                    });
                    if (nej < 0) return null;
                    obs.current = [...obs.current, nej];
                    setObsazene(obs.current);
                    zahrat('cvak');
                    void hmat.lehce();
                    if (obs.current.length === 10) {
                      setTimeout(() => zahrat('ding'), 120);
                      void hmat.uspech();
                      setTimeout(onHotovo, 900);
                    }
                    return plocha.cile[nej];
                  }}
                >
                  <PixelArt sprite="nalepka" velikost={34} />
                </Tahatko>
              ))}
            </View>
          );
        }}
      </Plocha>
      <Pokyn>{zbyva > 0 ? cs.hry.nalepkyZbyva(zbyva) : cs.lekce.hraHotova}</Pokyn>
    </View>
  );
}
