import { useEffect } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { rict } from '../audio/zvuk';
import { PixelArt } from '../components/PixelArt';
import { Mono, Reproduktor } from '../components/prvky';
import type { Vysetreni } from '../content/procedures';
import { cs } from '../i18n/cs';
import { barvaVysetreni, barvy, pismo, rozmer } from '../theme';
import { kroky, type HraPoKrocich } from './kroky';

type Props = {
  v: Vysetreni;
  hra: HraPoKrocich;
  krok: number;
  ctecka: boolean;
};

/** Obrázek i hlas se mění jen po ťuknutí na stálé tlačítko pod rolovací plochou. */
export function PoKrocich({ v, hra, krok, ctecka }: Props) {
  const { height, fontScale } = useWindowDimensions();
  const maly = height / fontScale < 600;
  const seznam = kroky[hra];
  const { ikona, text, akce } = seznam[krok];
  const postup = cs.hry.krok(krok + 1, seznam.length);
  const veta = `${postup}. ${text} ${akce}.`;
  const id = `hra.kroky.${hra}.${krok}`;
  const barva = barvaVysetreni[v];

  useEffect(() => {
    if (!ctecka) rict(id, veta);
  }, [ctecka, id, veta]);

  return (
    <View style={{ backgroundColor: barva.svetla, borderRadius: rozmer.radiusKarta, padding: maly ? 12 : 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {maly ? <PixelArt sprite={ikona} velikost={52} /> : null}
        <View style={{ flex: 1, gap: 8 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Mono velikost={maly ? 13 : 14} barva={barvy.ink}>{postup}</Mono>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {seznam.map((p, i) => (
              <View key={p.akce} style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: i <= krok ? barvy.lavText : barvy.white }} />
            ))}
          </View>
        </View>
        <Reproduktor id={id} text={veta} velikost={48} />
      </View>
      {!maly ? (
        <View style={{ alignItems: 'center', justifyContent: 'center', minHeight: 100 }} importantForAccessibility="no-hide-descendants">
          <PixelArt sprite={ikona} velikost={96} />
        </View>
      ) : null}
      <Text
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${postup}. ${text}`}
        style={{ fontFamily: pismo.teloTucne, fontSize: 18, lineHeight: 25, color: barvy.ink, textAlign: 'center', minHeight: 50 }}
      >
        {text}
      </Text>
    </View>
  );
}
