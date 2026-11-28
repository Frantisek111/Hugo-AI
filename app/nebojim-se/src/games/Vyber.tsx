/** Kdo bude s tebou: maminka / tatínek / babička / sám. */
import { useState } from 'react';
import { View } from 'react-native';
import { Tlacitko, Telo } from '../components/prvky';
import { PixelArt } from '../components/PixelArt';
import type { SpriteId } from '../components/sprites';
import { hmat, rict } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy } from '../theme';
import type { HraProps } from './spolecne';
import { Pokyn } from './spolecne';

const kdo: { id: string; text: string; ikona: SpriteId; veta: string }[] = [
  { id: 'maminka', text: 'Maminka', ikona: 'maminka', veta: 'Maminka bude s tebou. To je dobrý plán!' },
  { id: 'tatinek', text: 'Tatínek', ikona: 'tatinek', veta: 'Tatínek bude s tebou. To je dobrý plán!' },
  { id: 'babicka', text: 'Babička', ikona: 'babicka', veta: 'Babička bude s tebou. To je dobrý plán!' },
  { id: 'sam', text: cs.hry.sam, ikona: 'dite', veta: 'Zvládneš to sám. A já budu s tebou!' },
];

export function KdoSedi({ onHotovo }: HraProps) {
  const [vybrano, setVybrano] = useState<string | null>(null);
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {kdo.map((k) => (
          <Tlacitko
            key={k.id}
            varianta={vybrano === k.id ? 'mint' : 'bila'}
            vybrane={vybrano === k.id}
            vyska={136}
            label={k.text}
            style={{ width: '47.5%' }}
            onPress={() => {
              if (vybrano) return;
              setVybrano(k.id);
              void hmat.uspech();
              rict(`hra.kdo.${k.id}`, k.veta);
              setTimeout(onHotovo, 1400);
            }}
          >
            <View style={{ alignItems: 'center', gap: 8 }}>
              <PixelArt sprite={k.ikona} velikost={64} />
              <Telo tucne velikost={16} barva={barvy.ink} center>
                {k.text}
              </Telo>
            </View>
          </Tlacitko>
        ))}
      </View>
      <Pokyn>{cs.hry.kdoSedi}</Pokyn>
    </View>
  );
}
