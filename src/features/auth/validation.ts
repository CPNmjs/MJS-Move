/**
 * Validations pures des formulaires de compte (connexion, inscription, profil, véhicule).
 * Chaque fonction renvoie un message FR lisible, ou `null` si la valeur est valide.
 */
import type { VehicleProfile } from '@/domain/types';

export const PASSWORD_MIN_LENGTH = 8;
export const NAME_MAX_LENGTH = 60;
export const MAX_PASSENGERS = 8;
export const MAX_CONSUMPTION = 30;
/** Plafond de bon sens pour le parking annuel : 20 000 CHF. */
export const MAX_ANNUAL_PARKING_CENTS = 2_000_000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): string | null {
  const v = email.trim();
  if (!v) return 'Saisissez votre e-mail professionnel.';
  if (!EMAIL_RE.test(v)) return 'Cette adresse e-mail ne semble pas valide (ex. prenom.nom@entreprise.ch).';
  return null;
}

export function validateRequiredPassword(password: string): string | null {
  return password ? null : 'Saisissez votre mot de passe.';
}

/** Règle de création : 8 caractères minimum, au moins une lettre et un chiffre. */
export function validateNewPassword(password: string): string | null {
  if (!password) return 'Choisissez un mot de passe.';
  if (password.length < PASSWORD_MIN_LENGTH) return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  if (!/[A-Za-zÀ-ÿ]/.test(password) || !/\d/.test(password)) return 'Le mot de passe doit contenir au moins une lettre et un chiffre.';
  return null;
}

export function validatePasswordConfirmation(password: string, confirmation: string): string | null {
  if (!confirmation) return 'Confirmez votre mot de passe.';
  if (password !== confirmation) return 'Les deux mots de passe ne correspondent pas.';
  return null;
}

export function validateName(value: string, field: 'prénom' | 'nom'): string | null {
  const v = value.trim();
  if (!v) return field === 'prénom' ? 'Saisissez votre prénom.' : 'Saisissez votre nom.';
  if (v.length > NAME_MAX_LENGTH) return `Le ${field} est trop long (${NAME_MAX_LENGTH} caractères maximum).`;
  return null;
}

/** Téléphone facultatif : chiffres, espaces, points, tirets, parenthèses et « + » initial ; 6 à 15 chiffres. */
export function validatePhone(phone: string): string | null {
  const v = phone.trim();
  if (!v) return null;
  if (!/^\+?[\d\s.\-()]+$/.test(v)) return 'Numéro invalide : utilisez uniquement des chiffres (ex. +41 79 123 45 67).';
  const digits = v.replace(/\D/g, '').length;
  if (digits < 6 || digits > 15) return 'Numéro invalide : il doit comporter entre 6 et 15 chiffres.';
  return null;
}

/** Indicateur simple de robustesse (0 à 3) pour un retour visuel non bloquant. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 {
  if (password.length < PASSWORD_MIN_LENGTH) return 0;
  let score = 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  if (password.length >= 12 && score < 3) score++;
  return Math.min(score, 3) as 0 | 1 | 2 | 3;
}

export interface SignupValues {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmation: string;
}

export type SignupErrors = Partial<Record<keyof SignupValues, string>>;

export function validateSignup(v: SignupValues): SignupErrors {
  const errors: SignupErrors = {};
  const set = (k: keyof SignupValues, msg: string | null) => {
    if (msg) errors[k] = msg;
  };
  set('firstName', validateName(v.firstName, 'prénom'));
  set('lastName', validateName(v.lastName, 'nom'));
  set('email', validateEmail(v.email));
  set('password', validateNewPassword(v.password));
  set('confirmation', validatePasswordConfirmation(v.password, v.confirmation));
  return errors;
}

export type VehicleErrors = Partial<Record<keyof VehicleProfile, string>>;

/** Tous les champs véhicule sont facultatifs ; on ne contrôle que la plausibilité des valeurs saisies. */
export function validateVehicle(v: VehicleProfile): VehicleErrors {
  const errors: VehicleErrors = {};
  if (v.label && v.label.trim().length > 60) errors.label = 'Libellé trop long (60 caractères maximum).';
  if (v.consumptionLPer100 !== null && (v.consumptionLPer100 <= 0 || v.consumptionLPer100 > MAX_CONSUMPTION)) {
    errors.consumptionLPer100 = `Indiquez une consommation entre 0,1 et ${MAX_CONSUMPTION} L/100 km.`;
  }
  if (v.maxPassengers !== null && (!Number.isInteger(v.maxPassengers) || v.maxPassengers < 1 || v.maxPassengers > MAX_PASSENGERS)) {
    errors.maxPassengers = `Indiquez entre 1 et ${MAX_PASSENGERS} places passagers.`;
  }
  if (v.annualParkingCostCents !== null && (v.annualParkingCostCents < 0 || v.annualParkingCostCents > MAX_ANNUAL_PARKING_CENTS)) {
    errors.annualParkingCostCents = 'Montant annuel invalide (entre 0 et 20 000 CHF).';
  }
  return errors;
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean);
}

/** Normalise un véhicule saisi (libellé vide → null) pour comparer / enregistrer. */
export function normalizeVehicle(v: VehicleProfile): VehicleProfile {
  return {
    label: v.label?.trim() || null,
    consumptionLPer100: v.consumptionLPer100,
    maxPassengers: v.maxPassengers,
    annualParkingCostCents: v.annualParkingCostCents,
  };
}

export function sameVehicle(a: VehicleProfile, b: VehicleProfile): boolean {
  const x = normalizeVehicle(a);
  const y = normalizeVehicle(b);
  return (
    x.label === y.label &&
    x.consumptionLPer100 === y.consumptionLPer100 &&
    x.maxPassengers === y.maxPassengers &&
    x.annualParkingCostCents === y.annualParkingCostCents
  );
}

/** Le profil conducteur est-il assez complet pour un calcul de frais juste ? */
export function isVehicleComplete(v: VehicleProfile): boolean {
  return v.consumptionLPer100 !== null && v.maxPassengers !== null && v.annualParkingCostCents !== null;
}
