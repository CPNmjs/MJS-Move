import { describe, expect, it } from 'vitest';
import {
  hasErrors,
  isVehicleComplete,
  passwordStrength,
  sameVehicle,
  validateEmail,
  validateNewPassword,
  validatePasswordConfirmation,
  validatePhone,
  validateSignup,
  validateVehicle,
} from './validation';

const emptyVehicle = { label: null, consumptionLPer100: null, maxPassengers: null, annualParkingCostCents: null };

describe('validateEmail', () => {
  it('accepte un e-mail valide (espaces tolérés)', () => {
    expect(validateEmail('  c.pillon@mjsuisse.ch ')).toBeNull();
  });
  it('refuse vide et format invalide', () => {
    expect(validateEmail('')).toMatch(/Saisissez/);
    expect(validateEmail('pas-un-mail')).toMatch(/valide/);
    expect(validateEmail('a@b')).toMatch(/valide/);
  });
});

describe('mot de passe', () => {
  it('exige 8 caractères, une lettre et un chiffre', () => {
    expect(validateNewPassword('')).not.toBeNull();
    expect(validateNewPassword('abc12')).toMatch(/8 caractères/);
    expect(validateNewPassword('abcdefgh')).toMatch(/chiffre/);
    expect(validateNewPassword('12345678')).toMatch(/lettre/);
    expect(validateNewPassword('joaillerie1')).toBeNull();
  });
  it('vérifie la confirmation', () => {
    expect(validatePasswordConfirmation('abc', '')).toMatch(/Confirmez/);
    expect(validatePasswordConfirmation('abc', 'abd')).toMatch(/correspondent/);
    expect(validatePasswordConfirmation('abc', 'abc')).toBeNull();
  });
  it('évalue la robustesse', () => {
    expect(passwordStrength('court')).toBe(0);
    expect(passwordStrength('abcdefg1')).toBe(1);
    expect(passwordStrength('Abcdefg1!xyz')).toBe(3);
  });
});

describe('validateSignup', () => {
  it('signale chaque champ manquant', () => {
    const e = validateSignup({ firstName: ' ', lastName: '', email: '', password: '', confirmation: '' });
    expect(Object.keys(e).sort()).toEqual(['confirmation', 'email', 'firstName', 'lastName', 'password']);
  });
  it('valide un formulaire complet', () => {
    const e = validateSignup({
      firstName: 'Clément',
      lastName: 'Pillon',
      email: 'c.pillon@mjsuisse.ch',
      password: 'Manufacture2026',
      confirmation: 'Manufacture2026',
    });
    expect(hasErrors(e)).toBe(false);
  });
});

describe('validatePhone', () => {
  it('est facultatif', () => expect(validatePhone('  ')).toBeNull());
  it('accepte les formats usuels', () => {
    expect(validatePhone('+41 79 123 45 67')).toBeNull();
    expect(validatePhone('04.50.12.34.56')).toBeNull();
  });
  it('refuse lettres et longueurs aberrantes', () => {
    expect(validatePhone('06 abc')).not.toBeNull();
    expect(validatePhone('123')).not.toBeNull();
  });
});

describe('véhicule', () => {
  it('accepte un profil vide (tout est facultatif)', () => {
    expect(hasErrors(validateVehicle(emptyVehicle))).toBe(false);
    expect(isVehicleComplete(emptyVehicle)).toBe(false);
  });
  it('contrôle les bornes', () => {
    const e = validateVehicle({ label: null, consumptionLPer100: 0, maxPassengers: 9, annualParkingCostCents: -1 });
    expect(e.consumptionLPer100).toBeDefined();
    expect(e.maxPassengers).toBeDefined();
    expect(e.annualParkingCostCents).toBeDefined();
  });
  it('compare après normalisation du libellé', () => {
    expect(sameVehicle({ ...emptyVehicle, label: '  ' }, emptyVehicle)).toBe(true);
    expect(sameVehicle({ ...emptyVehicle, maxPassengers: 3 }, emptyVehicle)).toBe(false);
  });
});
