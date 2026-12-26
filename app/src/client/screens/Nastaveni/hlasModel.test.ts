import { expect, it } from 'vitest';
import { detailyHlasu } from './hlasModel';

const hlas = { voice_id: 'a', jmeno: 'Rachel', pohlavi: 'female', vek: 'middle aged', prizvuk: 'Czech', popis: 'Calm', preview_url: null };

it('zobrazí vlastnosti hlasu česky a nemění jeho jméno', () => {
  expect(detailyHlasu(hlas)).toBe('Ženský hlas · středního věku · český přízvuk · klidný');
  expect(hlas.jmeno).toBe('Rachel');
});

it('nepřebírá neznámé značky ani volné popisy služby', () => {
  expect(detailyHlasu({ ...hlas, pohlavi: null, vek: null, prizvuk: 'other', popis: 'New voice' })).toBe('');
});
