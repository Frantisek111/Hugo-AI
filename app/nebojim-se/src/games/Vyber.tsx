/** Dítě si může přát doprovod. Hra nic neslibuje a odpověď nikam neposílá. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Tlacitko, Telo } from '../components/prvky';
import { PixelArt } from '../components/PixelArt';
import { hmat, rict } from '../audio/zvuk';
import { cs } from '../i18n/cs';
import { barvy } from '../theme';
import type { HraProps } from './spolecne';
import { Pokyn } from './spolecne';

const kdo = cs.hry.doprovod;

export function KdoSedi({ onHotovo }: HraProps) {
  const [vybrano, setVybrano] = useState<(typeof kdo)[number] | null>(null);
  useEffect(() => {
    if (!vybrano) return;
    const konec = setTimeout(onHotovo, 1800);
    return () => clearTimeout(konec);
  }, [vybrano, onHotovo]);
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {kdo.map((k) => (
          <Tlacitko
            key={k.id}
            varianta={vybrano === k ? 'mint' : 'bila'}
            vybrane={vybrano === k}
            disabled={vybrano !== null && vybrano !== k}
            vyska={102}
            label={k.text}
            style={{ flexGrow: 1, flexBasis: '46%' }}
            onPress={() => {
              if (vybrano) return;
              setVybrano(k);
              void hmat.uspech();
              rict(`hra.kdo.${k.id}`, k.veta);
            }}
          >
            <View style={{ alignItems: 'center', flexShrink: 1, gap: 6, paddingVertical: 8 }}>
              <PixelArt sprite={k.ikona} velikost={48} />
              <Telo tucne velikost={16} barva={barvy.ink} center>
                {k.text}
              </Telo>
            </View>
          </Tlacitko>
        ))}
      </View>
      <Pokyn>{vybrano?.veta ?? cs.hry.kdoSedi}</Pokyn>
    </View>
  );
}
