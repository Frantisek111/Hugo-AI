/** Doma ukazujeme dokončené lekce, v nemocnici aktuální krok návštěvy. */
import { Text, useWindowDimensions, View } from 'react-native';
import { PixelArt, sedePixely } from '../../components/PixelArt';
import { postupy, type Vysetreni } from '../../content/procedures';
import { barvy, pismo } from '../../theme';

interface Props {
  vysetreni: Vysetreni;
  hotovo: string[];
  ted?: string | null;
}

export function Stepper({ vysetreni, hotovo, ted }: Props) {
  const { width, fontScale } = useWindowDimensions();
  const kroky = postupy[vysetreni].kroky;
  const iTed = ted ? kroky.findIndex((k) => k.id === ted) : -1;
  const popisky = (width - 72) / (fontScale * kroky.length) >= 63;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
      {kroky.map((k, i) => {
        const splneno = ted === undefined ? hotovo.includes(k.id) : i < iTed || ted === 'hotovo';
        const prave = !splneno && i === iTed;
        const stav = splneno ? 'hotovo' : prave ? 'právě probíhá' : 'čeká';
        return (
          <View key={k.id} accessible accessibilityLabel={`${i + 1}. ${k.nazev}, ${stav}`} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
            {i > 0 ? <View style={{ position: 'absolute', top: 18, right: '50%', left: '-50%', marginHorizontal: 20, height: 4, backgroundColor: splneno || prave ? barvy.mint : barvy.grey }} /> : null}
            <View style={{
              width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
              backgroundColor: splneno ? barvy.mintLight : prave ? barvy.lavPale : barvy.cream,
              borderWidth: prave ? 3 : 1, borderColor: splneno ? barvy.mintLip : prave ? barvy.lavLip : barvy.greyLip,
            }}>
              <PixelArt sprite={splneno ? 'check' : k.ikona} velikost={24}
                barvy={splneno ? { w: barvy.potvrzeni } : prave ? undefined : sedePixely} />
            </View>
            {popisky ? <Text style={{ fontFamily: pismo.teloTucne, fontSize: 13, color: prave ? barvy.lavText : barvy.fg2 }}>{k.nazev}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}
