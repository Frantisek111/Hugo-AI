/** Obal obrazovky, nálepka (kolečko s obrázkem) a scéna k lekci. */
import type { ReactNode } from 'react';
import { Alert, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { PixelArt, sedePixely } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { barvy, rozmer } from '../theme';
import { Tlacitko } from '../components/prvky';
import { cs } from '../i18n/cs';
import { smazatTelefon } from '../net/soukromi';

export function SmazatTlacitko() {
  const c = cs.rodic.pripojeni;
  return (
    <Tlacitko
      text={c.smazat}
      varianta="bila"
      onPress={() => Alert.alert(c.smazat, c.smazatPotvrdit, [
        { text: cs.obecne.zpet, style: 'cancel' },
        { text: c.smazat, style: 'destructive', onPress: () => void smazatTelefon() },
      ])}
    />
  );
}

export function Obrazovka({ children, barva = barvy.cream, style }: { children: ReactNode; barva?: string; style?: StyleProp<ViewStyle> }) {
  const okraje = useSafeAreaInsets();
  return <View style={[{ flex: 1, backgroundColor: barva, paddingTop: okraje.top, paddingBottom: okraje.bottom }, style]}>{children}</View>;
}

export function ZavritTlacitko({ onPress, label = 'Zavřít', barva = barvy.greyText }: { onPress: () => void; label?: string; barva?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={22} height={22} viewBox="0 0 10 10">
        <Path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke={barva} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    </Pressable>
  );
}

export function ZpetTlacitko({ onPress, barva = barvy.ink }: { onPress: () => void; barva?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Zpět" onPress={onPress} hitSlop={12} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={22} height={22} viewBox="0 0 10 10">
        <Path d="M6.5 1.5 L3 5 L6.5 8.5" stroke={barva} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </Pressable>
  );
}

/** Nálepka do sbírky: bílý výsek s obrázkem, mírně natočený. */
export function Nalepka({ ikona, velikost = 92, zamcena, natoceni = 0, barva = barvy.lavPale }: { ikona: SpriteId; velikost?: number; zamcena?: boolean; natoceni?: number; barva?: string }) {
  return (
    <View
      style={{
        width: velikost,
        height: velikost,
        borderRadius: velikost / 2,
        backgroundColor: zamcena ? barvy.grey : barvy.white,
        borderWidth: zamcena ? 2 : 4,
        borderColor: zamcena ? barvy.greyLip : barvy.white,
        borderStyle: zamcena ? 'dashed' : 'solid',
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ rotate: `${natoceni}deg` }],
        // „ret“ nálepky
        borderBottomWidth: zamcena ? 2 : 7,
        borderBottomColor: zamcena ? barvy.greyLip : barvy.creamLip,
      }}
    >
      <View style={{ width: velikost * 0.8, height: velikost * 0.8, borderRadius: velikost, backgroundColor: zamcena ? barvy.grey : barva, alignItems: 'center', justifyContent: 'center' }}>
        <PixelArt sprite={zamcena ? 'zamek' : ikona} velikost={velikost * 0.46} barvy={zamcena ? sedePixely : undefined} />
      </View>
    </View>
  );
}

/** Ilustrace „Co se stane“: plocha v barvě vyšetření, velký pixelový obrázek a pár drobných pixelů kolem. */
export function Scena({ ikona, barva, ret }: { ikona: SpriteId; barva: string; ret: string }) {
  return (
    <View style={{ height: 200, borderRadius: rozmer.radiusKarta, backgroundColor: barva, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {[
        [0.1, 0.2, 10],
        [0.85, 0.16, 14],
        [0.78, 0.78, 8],
        [0.16, 0.74, 12],
        [0.5, 0.08, 6],
      ].map(([x, y, s], i) => (
        <View key={i} style={{ position: 'absolute', left: `${x * 100}%`, top: `${y * 100}%`, width: s, height: s, backgroundColor: i % 2 ? barvy.white : ret, opacity: 0.6 }} />
      ))}
      <View style={{ width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center' }}>
        <PixelArt sprite={ikona} velikost={108} />
      </View>
    </View>
  );
}
