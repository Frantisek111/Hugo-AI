import { expect, expectTypeOf, it } from 'vitest';
import * as centrum from './domov';
import * as telefon from '../../nebojim-se/src/net/domovTypy';

// Expo se sestavuje ze samostatné složky. Jen tato kontrola v Centru vidí oba popisy dat.
it('Centrum a Nebojím se se shodují na údajích dostupných rodiči', () => {
  expect(telefon.PIN_DELKA).toBe(centrum.PIN_DELKA);
  expectTypeOf<telefon.PrihlaseniDomov>().toEqualTypeOf<centrum.PrihlaseniDomov>();
  expectTypeOf<telefon.JaRodic>().toEqualTypeOf<centrum.JaRodic>();
  expectTypeOf<telefon.StavMedvidkaDomov>().toEqualTypeOf<centrum.StavMedvidkaDomov>();
  expectTypeOf<telefon.ZmenaNastaveni>().toEqualTypeOf<centrum.ZmenaNastaveni>();
  expectTypeOf<telefon.NastaveniDomov>().toEqualTypeOf<centrum.NastaveniDomov>();
  expectTypeOf<telefon.TypPolozky>().toEqualTypeOf<centrum.TypPolozky>();
  expectTypeOf<telefon.PolozkaDomov>().toEqualTypeOf<centrum.PolozkaDomov>();
  expectTypeOf<telefon.DomovUdalost>().toEqualTypeOf<centrum.DomovUdalost>();
});
