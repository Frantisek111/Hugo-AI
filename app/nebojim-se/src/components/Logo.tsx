/** Logo „hugo“: pixelové srdce (stejná mřížka jako v ikoně) a slovo hugo. */
import { Text, View } from 'react-native';
import { PixelArt } from './PixelArt';
import { pismo, barvy, proklad } from '../theme';

export function Logo({ vyska = 28, barva = barvy.ink }: { vyska?: number; barva?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: vyska * 0.3 }} accessibilityLabel="hugo">
      <PixelArt sprite="srdce" velikost={vyska * 1.1} />
      <Text style={{ fontFamily: pismo.nadpis, fontSize: vyska, lineHeight: vyska * 1.15, letterSpacing: proklad(vyska), color: barva }}>hugo</Text>
    </View>
  );
}
