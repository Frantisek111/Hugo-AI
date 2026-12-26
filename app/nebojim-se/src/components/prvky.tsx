/** Stavební kostky rozhraní: 3D tlačítka s „retem“, karty, ukazatel postupu, bublina Huga, texty. */
import { memo, useEffect, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withSequence,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { barvy, pismo, proklad, pruzina, rozmer } from '../theme';
import { cs } from '../i18n/cs';
import { hmat, rict, umlcet, zahrat } from '../audio/zvuk';
import { Maskot, type Nalada } from './Maskot';
import { PixelArt } from './PixelArt';
import { useStav, zmenit } from '../store/store';

/* ------------------------------------------------------------------ texty */

export function Nadpis({ children, velikost = 28, barva = barvy.ink, style, center }: { children: ReactNode; velikost?: number; barva?: string; style?: StyleProp<TextStyle>; center?: boolean }) {
  return (
    <Text accessibilityRole="header" style={[{ fontFamily: pismo.nadpis, fontSize: velikost, letterSpacing: proklad(velikost), lineHeight: velikost * 1.12, color: barva, textAlign: center ? 'center' : 'left' }, style]}>
      {children}
    </Text>
  );
}

export function Telo({ children, velikost = 17, barva = barvy.ink, tucne, style, center }: { children: ReactNode; velikost?: number; barva?: string; tucne?: boolean; style?: StyleProp<TextStyle>; center?: boolean }) {
  return (
    <Text style={[{ fontFamily: tucne ? pismo.teloTucne : pismo.telo, fontSize: velikost, lineHeight: velikost * 1.38, color: barva, textAlign: center ? 'center' : 'left' }, style]}>{children}</Text>
  );
}

export function Mono({ children, velikost = 12, barva = barvy.fg2, style }: { children: ReactNode; velikost?: number; barva?: string; style?: StyleProp<TextStyle> }) {
  return <Text style={[{ fontFamily: pismo.mono, fontSize: velikost, color: barva, letterSpacing: 0.2 }, style]}>{children}</Text>;
}

/* ------------------------------------------------------------------ 3D tlačítko */

export type Varianta = 'lav' | 'mint' | 'pink' | 'peach' | 'sky' | 'plum' | 'bila' | 'seda';
const vzhled: Record<Varianta, { tvar: string; ret: string; text: string; okraj?: string }> = {
  lav: { tvar: barvy.lavLip, ret: barvy.lavText, text: barvy.white },
  mint: { tvar: barvy.mint, ret: barvy.mintLip, text: barvy.plum },
  pink: { tvar: barvy.pink, ret: barvy.pinkLip, text: barvy.plum },
  peach: { tvar: barvy.peach, ret: barvy.peachLip, text: barvy.plum },
  sky: { tvar: barvy.sky, ret: barvy.skyLip, text: barvy.plum },
  plum: { tvar: barvy.plum, ret: barvy.plumLip, text: barvy.cream },
  bila: { tvar: barvy.white, ret: barvy.creamLip, text: barvy.ink, okraj: barvy.line },
  seda: { tvar: barvy.grey, ret: barvy.greyLip, text: barvy.fg2 },
};

export const Tlacitko = memo(function Tlacitko({
  text,
  onPress,
  varianta = 'lav',
  ikona,
  disabled,
  style,
  vyska = rozmer.dotyk,
  radius = rozmer.radiusTlacitko,
  velikostTextu = 18,
  label,
  children,
  zvuk = true,
  vybrane,
}: {
  text?: string;
  onPress?: () => void;
  varianta?: Varianta;
  ikona?: ReactNode;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  vyska?: number;
  radius?: number;
  velikostTextu?: number;
  label?: string;
  children?: ReactNode;
  zvuk?: boolean;
  /** pro výběr (přepínací dlaždice) */
  vybrane?: boolean;
}) {
  const v = vzhled[disabled ? 'seda' : varianta];
  const dolu = useSharedValue(0);
  const styl = useAnimatedStyle(() => ({ transform: [{ translateY: dolu.value }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? text}
      accessibilityState={{ disabled: !!disabled, selected: vybrane }}
      disabled={disabled}
      onPressIn={() => {
        dolu.set(withTiming(rozmer.ret, { duration: 60 }));
        void hmat.lehce();
      }}
      onPressOut={() => {
        dolu.set(withSpring(0, pruzina));
      }}
      onPress={() => {
        if (zvuk) zahrat('pop');
        onPress?.();
      }}
      style={[{ paddingBottom: rozmer.ret, minHeight: vyska + rozmer.ret }, style]}
    >
      <View style={[StyleSheet.absoluteFill, { top: rozmer.ret, backgroundColor: v.ret, borderRadius: radius }]} />
      <Animated.View
        style={[
          {
            minHeight: vyska,
            flexGrow: 1,
            backgroundColor: v.tvar,
            borderRadius: radius,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 10,
            paddingHorizontal: 18,
            borderWidth: v.okraj || vybrane ? 2 : 0,
            borderColor: vybrane ? barvy.lav : v.okraj,
          },
          styl,
        ]}
      >
        {children ?? (
          <>
            {ikona}
            {text ? (
              <Text style={{ flexShrink: 1, textAlign: 'center', fontFamily: pismo.nadpis, fontSize: velikostTextu, color: v.text, letterSpacing: proklad(velikostTextu) * 0.5 }}>
                {text}
              </Text>
            ) : null}
          </>
        )}
      </Animated.View>
    </Pressable>
  );
});

/* ------------------------------------------------------------------ karta */

export function Karta({ children, style, barva = barvy.white }: { children: ReactNode; style?: StyleProp<ViewStyle>; barva?: string }) {
  return <View style={[{ backgroundColor: barva, borderRadius: rozmer.radiusKarta, borderWidth: 2, borderColor: barvy.line, padding: 18 }, style]}>{children}</View>;
}

/* ------------------------------------------------------------------ ukazatel postupu */

export const Postup = memo(function Postup({ hodnota, barva = barvy.mint }: { hodnota: number; barva?: string }) {
  const sirka = useSharedValue(hodnota);
  useEffect(() => {
    sirka.set(withTiming(Math.max(0, Math.min(1, hodnota)), { duration: 320, easing: Easing.out(Easing.cubic) }));
  }, [hodnota, sirka]);
  const styl = useAnimatedStyle(() => ({ width: `${Math.max(sirka.value * 100, sirka.value > 0 ? 8 : 0)}%` }));
  return (
    <View
      style={{ height: 16, borderRadius: 8, backgroundColor: barvy.grey, overflow: 'hidden', flex: 1 }}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(hodnota * 100) }}
    >
      <Animated.View style={[{ height: 16, borderRadius: 8, backgroundColor: barva }, styl]}>
        <View style={{ position: 'absolute', top: 3, left: 6, right: 6, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.4)' }} />
      </Animated.View>
    </View>
  );
});

/* ------------------------------------------------------------------ reproduktor */

export function Reproduktor({ id, text, barva = barvy.lavText, velikost = 44 }: { id: string; text: string; barva?: string; velikost?: number }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cs.obecne.precist}
      hitSlop={8}
      onPress={() => {
        void hmat.lehce();
        rict(id, text);
      }}
      style={({ pressed }) => ({
        width: velikost,
        height: velikost,
        borderRadius: velikost / 2,
        backgroundColor: pressed ? barvy.lavLight : barvy.lavPale,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      <IkonaRepro barva={barva} velikost={velikost * 0.5} />
    </Pressable>
  );
}

export function IkonaRepro({ barva, velikost, ztlumeno }: { barva: string; velikost: number; ztlumeno?: boolean }) {
  return (
    <Svg width={velikost} height={velikost} viewBox="0 0 12 12">
      <Rect x={1} y={4} width={2} height={4} fill={barva} />
      <Rect x={3} y={3} width={1} height={6} fill={barva} />
      <Rect x={4} y={2} width={1} height={8} fill={barva} />
      <Rect x={5} y={1} width={1} height={10} fill={barva} />
      {ztlumeno ? (
        <Path d="M7.5 4.5 L11 8 M11 4.5 L7.5 8" stroke={barva} strokeWidth={1.2} />
      ) : (
        <>
          <Rect x={7} y={5} width={1} height={2} fill={barva} />
          <Rect x={8} y={3} width={1} height={1} fill={barva} />
          <Rect x={9} y={4} width={1} height={4} fill={barva} />
          <Rect x={8} y={8} width={1} height={1} fill={barva} />
        </>
      )}
    </Svg>
  );
}

/* ------------------------------------------------------------------ Hugo s bublinou */

/** Hugo a jeho věta. Věta se při zobrazení sama přečte (jednou), 🔊 ji přečte znovu. */
export function MaxRika({
  id,
  text,
  nalada = 'klid',
  velikost = 84,
  precist = true,
  style,
  strana = 'vlevo',
}: {
  id: string;
  text: string;
  nalada?: Nalada;
  velikost?: number;
  precist?: boolean;
  style?: StyleProp<ViewStyle>;
  strana?: 'vlevo' | 'vpravo';
}) {
  const prectene = useRef<string | null>(null);
  useEffect(() => {
    if (!precist || prectene.current === id + text) return;
    prectene.current = id + text;
    const t = setTimeout(() => rict(id, text), 250);
    return () => clearTimeout(t);
  }, [id, text, precist]);
  const { width, fontScale } = useWindowDimensions();
  const velikostHuga = Math.min(velikost, Math.max(48, (width - 210) / (1.45 * fontScale)));
  return (
    <View style={[{ flexDirection: strana === 'vlevo' ? 'row' : 'row-reverse', alignItems: 'flex-end', gap: 6 }, style]}>
      <Maskot nalada={nalada} velikost={velikostHuga} />
      <View style={{ flex: 1, marginBottom: velikostHuga * 0.25 }}>
        <View
          style={{
            backgroundColor: barvy.white,
            borderRadius: 18,
            borderWidth: 2,
            borderColor: barvy.line,
            paddingVertical: 12,
            paddingLeft: 16,
            paddingRight: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Text style={{ flex: 1, fontFamily: pismo.teloTucne, fontSize: 17, lineHeight: 23, color: barvy.ink }} accessibilityLiveRegion="polite">
            {text}
          </Text>
          <Reproduktor id={id} text={text} />
        </View>
        {/* ocásek bubliny k Hugovi */}
        <View
          style={{
            position: 'absolute',
            bottom: 14,
            [strana === 'vlevo' ? 'left' : 'right']: -7,
            width: 14,
            height: 14,
            backgroundColor: barvy.white,
            borderLeftWidth: strana === 'vlevo' ? 2 : 0,
            borderBottomWidth: strana === 'vlevo' ? 2 : 0,
            borderRightWidth: strana === 'vpravo' ? 2 : 0,
            borderTopWidth: strana === 'vpravo' ? 2 : 0,
            borderColor: barvy.line,
            transform: [{ rotate: '45deg' }],
          }}
        />
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ hvězdy odvahy */

export function Hvezdy({ zvyraznit }: { zvyraznit?: boolean }) {
  const pocet = useStav((s) => s.hvezdy);
  const m = useSharedValue(1);
  const predtim = useRef(pocet);
  useEffect(() => {
    if (pocet > predtim.current || zvyraznit) m.value = withSequence(withTiming(1.1, { duration: 140 }), withTiming(1, { duration: 200 }));
    predtim.current = pocet;
  }, [pocet, zvyraznit, m]);
  const styl = useAnimatedStyle(() => ({ transform: [{ scale: m.value }] }));
  return (
    <Animated.View
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 40, borderRadius: 20, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line }, styl]}
      accessible
      accessibilityLabel={`Hvězdy odvahy, ${pocet}`}
    >
      <PixelArt sprite="hvezda" velikost={20} />
      <Text style={{ fontFamily: pismo.nadpis, fontSize: 17, color: barvy.ink }}>{pocet}</Text>
    </Animated.View>
  );
}

/* ------------------------------------------------------------------ podržet pro rodiče */

export function DrzTlacitko({ text, onHotovo, style }: { text: string; onHotovo: () => void; style?: StyleProp<ViewStyle> }) {
  const p = useSharedValue(0);
  const omezit = useReducedMotion();
  const styl = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${text}. ${cs.mapa.drzProRodice}`}
      accessibilityHint={cs.mapa.drzProRodice}
      accessibilityActions={[{ name: 'longpress', label: cs.brana.drz }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') onHotovo();
      }}
      delayLongPress={2000}
      onLongPress={onHotovo}
      onPressIn={() => {
        void hmat.lehce();
        // Délku držení měří Pressable, i když systém zkrátí nebo úplně vypne animace.
        if (!omezit) p.set(withTiming(1, { duration: 2000, easing: Easing.linear }));
      }}
      onPressOut={() => {
        cancelAnimation(p);
        p.set(withTiming(0, { duration: 200 }));
      }}
      style={[{ minHeight: 44, borderRadius: 22, overflow: 'hidden', backgroundColor: barvy.track, justifyContent: 'center', paddingHorizontal: 14 }, style]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: barvy.lavLight }, styl]} />
      <Text style={{ fontFamily: pismo.teloTucne, fontSize: 14, color: barvy.ink, textAlign: 'center' }}>{text} · {cs.mapa.drzProRodice}</Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ přepínač zvuku */

export function ZvukTlacitko() {
  const ztlumeno = useStav((s) => s.ztlumeno);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: !ztlumeno }}
      accessibilityLabel={ztlumeno ? cs.obecne.zvukZap : cs.obecne.zvukVyp}
      hitSlop={6}
      onPress={() => {
        if (!ztlumeno) umlcet();
        zmenit((s) => ({ ztlumeno: !s.ztlumeno }));
      }}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: barvy.white, borderWidth: 2, borderColor: barvy.line, alignItems: 'center', justifyContent: 'center' }}
    >
      <IkonaRepro barva={ztlumeno ? barvy.fg2 : barvy.ink} velikost={22} ztlumeno={ztlumeno} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ omezení pohybu */
export { useReducedMotion };
