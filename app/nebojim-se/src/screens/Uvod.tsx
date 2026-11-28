/** První spuštění: kdo bude aplikaci používat. Výchozí je sdílený telefon (dítě, rodič za podržením). */
import { ScrollView, View } from 'react-native';
import { MaxRika, Nadpis, Telo, Tlacitko } from '../components/prvky';
import { PixelArt } from '../components/PixelArt';
import { cs } from '../i18n/cs';
import { useNav } from '../navigace';
import { zmenit, ziskat } from '../store/store';
import { barvy } from '../theme';
import { Obrazovka } from './spolecne';

export function Uvod() {
  const nav = useNav();
  return (
    <Obrazovka>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 36, gap: 22 }}>
        <MaxRika id="uvod.max" text={cs.uvod.max} nalada="mluvi" velikost={104} />
        <Nadpis velikost={30}>{cs.uvod.otazka}</Nadpis>
        <Tlacitko
          varianta="lav"
          vyska={132}
          label={cs.uvod.spolecny}
          onPress={() => {
            zmenit(() => ({ domov: 'dite' }));
            nav.znovu(ziskat().vysetreni ? { jmeno: 'mapa' } : { jmeno: 'volba' });
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }}>
            <View style={{ flexDirection: 'row' }}>
              <PixelArt sprite="dite" velikost={48} />
              <PixelArt sprite="maminka" velikost={48} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Nadpis velikost={21} barva={barvy.white}>
                {cs.uvod.spolecny}
              </Nadpis>
              <Telo velikost={14} barva={barvy.lavPale}>
                {cs.uvod.spolecnyPopis}
              </Telo>
            </View>
          </View>
        </Tlacitko>
        <Tlacitko
          varianta="bila"
          vyska={118}
          label={cs.uvod.rodic}
          onPress={() => {
            zmenit(() => ({ domov: 'rodic' }));
            nav.znovu({ jmeno: 'rodic' });
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }}>
            <PixelArt sprite="tatinek" velikost={48} />
            <View style={{ flex: 1, gap: 4 }}>
              <Nadpis velikost={21}>{cs.uvod.rodic}</Nadpis>
              <Telo velikost={14} barva={barvy.fg2}>
                {cs.uvod.rodicPopis}
              </Telo>
            </View>
          </View>
        </Tlacitko>
      </ScrollView>
    </Obrazovka>
  );
}
