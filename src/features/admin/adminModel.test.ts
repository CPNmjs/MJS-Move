import { describe, expect, it } from 'vitest';
import type { AppSettings } from '@/domain/types';
import {
  applyUserValidated,
  AUDIT_ACTION_LABEL,
  auditPersonLabel,
  auditTargetLabel,
  auditUids,
  userAccountState,
  canDemoteFromAdmin,
  canEditUser,
  canPromoteToAdmin,
  pendingUsersHint,
  co2Hypothesis,
  describeAuditDetails,
  draftFromSettings,
  filterUsers,
  formatCo2,
  formatPercent,
  isFieldModified,
  previewExample,
  previewWorkingDays,
  settingsPatch,
  validateSettings,
  workingDaysFormula,
} from './adminModel';

const nbsp = (s: string) => s.replace(/[  ]/g, ' ');

const SETTINGS: AppSettings = {
  mjsAddress: { label: 'MJS, Genève', city: 'Genève', postcode: '1200', location: { lat: 46.2, lng: 6.14 } },
  fuelPricePerLiterCents: 200,
  weeksPerYear: 52,
  daysPerWeek: 5,
  vacationWeeks: 6,
  extraDaysOff: 2,
  workingDaysMode: 'COMPUTED',
  workingDaysManual: 228,
  rounding: 'CENT',
  includeParking: true,
  includeToll: true,
  maxAnnualParkingCostCents: 240_000,
  updatedAt: new Date(),
  updatedBy: 'admin',
};

describe('audit', () => {
  it('a un libellé FR pour chaque action', () => {
    expect(AUDIT_ACTION_LABEL.PAYMENT_RECEIVED).toBe('Paiement reçu');
    expect(Object.values(AUDIT_ACTION_LABEL).every((l) => l.length > 0)).toBe(true);
  });
  it('décrit les détails en FR', () => {
    expect(nbsp(describeAuditDetails({ details: { amountCents: 416, active: false } }))).toBe('Montant : 4.16 CHF · Compte : désactivé');
    expect(describeAuditDetails({ details: { role: 'ADMIN', rounding: 'TEN_CENTS' } })).toBe('Rôle : administrateur · Arrondi : À 0.10 CHF');
    expect(describeAuditDetails({ details: { rounding: 'FIVE_CENTS' } })).toBe('Arrondi : À 0.05 CHF');
    expect(nbsp(describeAuditDetails({ details: { fuelPricePerLiterCents: 185 } }))).toBe('Prix carburant : 1.85 CHF/L');
    expect(describeAuditDetails({ details: { mjsAddress: JSON.stringify({ label: 'Rue X' }) } })).toBe('Adresse MJS : Rue X');
    expect(describeAuditDetails({ details: { inconnu: 3 } })).toBe('inconnu : 3');
    expect(describeAuditDetails({ details: {} })).toBe('');
    expect(nbsp(describeAuditDetails({ details: { rideId: 'r1', passengerId: 'u2', amountCents: 500 } }))).toBe('Montant : 5.00 CHF');
  });
  it('remplace les uid par des noms (uid en infobulle)', () => {
    const pay = { action: 'PAYMENT_RECEIVED' as const, actorId: 'drv', targetId: 'ride1_pax', details: { amountCents: 500 } };
    const user = { action: 'USER_UPDATED' as const, actorId: 'adm', targetId: 'usr', details: { active: false } };
    expect(auditUids([pay, user]).sort()).toEqual(['adm', 'drv', 'pax', 'usr']);
    const names = { drv: 'Jean D.', pax: 'Zoé M.', adm: null };
    expect(auditTargetLabel(pay, names)).toEqual({ label: 'Paiement de Zoé M.', title: 'ride1_pax' });
    expect(auditPersonLabel('drv', names)).toEqual({ label: 'Jean D.', title: 'drv' });
    expect(auditPersonLabel('adm', names).label).toBe('Compte inconnu');
    expect(auditTargetLabel(user, names).label).toBe('…');
    expect(auditTargetLabel({ action: 'SETTINGS_UPDATED', targetId: 'global', details: {} }, names).label).toBe('Paramètres globaux');
  });
});

describe('utilisateurs', () => {
  const users = [
    { id: '1', firstName: 'Élodie', lastName: 'Martin', email: 'e.martin@mjs.ch', homeAddress: null },
    { id: '2', firstName: 'Paul', lastName: 'Durand', email: 'p.durand@mjs.ch', homeAddress: { ...SETTINGS.mjsAddress, city: 'Annemasse' } },
  ];
  it('filtre sans tenir compte des accents ni de la casse, sur plusieurs termes', () => {
    expect(filterUsers(users, 'elodie').map((u) => u.id)).toEqual(['1']);
    expect(filterUsers(users, 'annemasse').map((u) => u.id)).toEqual(['2']);
    expect(filterUsers(users, 'paul durand').map((u) => u.id)).toEqual(['2']);
    expect(filterUsers(users, '  ')).toHaveLength(2);
    expect(filterUsers(users, 'zzz')).toHaveLength(0);
  });
  it('valide un compte en attente : retiré de la file, actif dans la liste', () => {
    const pending = [
      { id: 'a', active: false },
      { id: 'b', active: false },
    ];
    const all = [{ id: 'a', active: false }, { id: 'z', active: true }];
    const out = applyUserValidated({ pending, all }, 'a');
    expect(out.pending.map((u) => u.id)).toEqual(['b']);
    expect(out.all).toEqual([{ id: 'a', active: true }, { id: 'z', active: true }]);
  });
  it('libellé du compteur en attente', () => {
    expect(pendingUsersHint(0)).toBe('Aucun compte à valider');
    expect(pendingUsersHint(1)).toBe('1 compte à valider');
    expect(pendingUsersHint(4)).toBe('4 comptes à valider');
  });
  it('distingue en attente (jamais validé) et désactivé', () => {
    expect(userAccountState({ active: true, approvedAt: null })).toBe('ACTIVE');
    expect(userAccountState({ active: false, approvedAt: null })).toBe('PENDING');
    expect(userAccountState({ active: false, approvedAt: new Date('2026-10-01') })).toBe('DISABLED');
    const now = new Date('2026-10-08T10:00:00Z');
    const out = applyUserValidated({ pending: [], all: [{ id: 'a', active: false, approvedAt: null }] }, 'a', now);
    expect(out.all[0]).toEqual({ id: 'a', active: true, approvedAt: now });
  });
  it('« Nommer admin » uniquement pour un compte actif ; « Retirer admin » toujours', () => {
    const approved = new Date('2026-10-01');
    expect(canPromoteToAdmin({ role: 'USER', active: true, approvedAt: approved })).toBe(true);
    expect(canPromoteToAdmin({ role: 'USER', active: false, approvedAt: null })).toBe(false); // en attente
    expect(canPromoteToAdmin({ role: 'USER', active: false, approvedAt: approved })).toBe(false); // désactivé
    expect(canPromoteToAdmin({ role: 'ADMIN', active: true, approvedAt: approved })).toBe(false);
    expect(canDemoteFromAdmin({ role: 'ADMIN' })).toBe(true);
    expect(canDemoteFromAdmin({ role: 'USER' })).toBe(false);
  });
  it("empêche de modifier son propre compte", () => {
    expect(canEditUser('1', { id: '1' })).toBe(false);
    expect(canEditUser('1', { id: '2' })).toBe(true);
  });
});

describe('dashboard', () => {
  it('formate le taux de remplissage', () => {
    expect(nbsp(formatPercent(0.724))).toBe('72 %');
    expect(nbsp(formatPercent(2))).toBe('100 %');
    expect(nbsp(formatPercent(Number.NaN))).toBe('0 %');
  });
  it('formate le CO₂', () => {
    expect(nbsp(formatCo2(12.4))).toBe('12,4 kg');
    expect(nbsp(formatCo2(1340))).toBe('1,3 t');
    expect(nbsp(formatCo2(-1))).toBe('0 kg');
    expect(co2Hypothesis(0.12)).toContain('120 g CO₂/km');
  });
});

describe('paramètres tarifaires', () => {
  it('jours travaillés calculés : 52×5 − (6×5+2) = 228 ; mode manuel', () => {
    const d = draftFromSettings(SETTINGS);
    expect(previewWorkingDays(d)).toBe(228);
    expect(previewWorkingDays({ ...d, workingDaysMode: 'MANUAL', workingDaysManual: 210 })).toBe(210);
    expect(workingDaysFormula(d)).toBe('52 × 5 − (6 × 5 + 2) = 228 jours');
    expect(workingDaysFormula({ ...d, workingDaysMode: 'MANUAL' })).toBe('52 × 5 − (6 × 5 + 2) = 228 jours');
  });

  it('aperçu exemple 32 km, 6,5 L/100, parking 1200 CHF, péage 2.50 CHF', () => {
    const p = previewExample(draftFromSettings(SETTINGS));
    expect(p.fuelCents).toBe(416);
    expect(p.parkingDailyCents).toBe(526);
    expect(p.tollCents).toBe(250);
    expect(p.tripCostCents).toBe(1192);
    expect(p.shares).toEqual([
      { passengers: 1, cents: 1192 },
      { passengers: 2, cents: 596 },
      { passengers: 3, cents: 397 },
    ]);
  });

  it("l'aperçu suit l'arrondi et la désactivation des coûts", () => {
    const d = { ...draftFromSettings(SETTINGS), rounding: 'TEN_CENTS' as const, includeParking: false };
    const p = previewExample(d);
    expect(p.parkingDailyCents).toBe(0);
    expect(p.tripCostCents).toBe(666);
    expect(p.shares[2]?.cents).toBe(220);
  });

  it("l'aperçu applique l'arrondi aux 5 centimes (usage suisse)", () => {
    const p = previewExample({ ...draftFromSettings(SETTINGS), rounding: 'FIVE_CENTS' });
    expect(p.tripCostCents).toBe(1192);
    expect(p.shares).toEqual([
      { passengers: 1, cents: 1190 },
      { passengers: 2, cents: 595 },
      { passengers: 3, cents: 395 },
    ]);
  });

  it('valide les bornes', () => {
    const d = draftFromSettings(SETTINGS);
    expect(validateSettings(d)).toEqual({});
    expect(validateSettings({ ...d, fuelPricePerLiterCents: 0 }).fuelPricePerLiterCents).toBeDefined();
    expect(validateSettings({ ...d, mjsAddress: null }).mjsAddress).toBeDefined();
    expect(validateSettings({ ...d, daysPerWeek: 8 }).daysPerWeek).toBeDefined();
    expect(validateSettings({ ...d, weeksPerYear: null }).weeksPerYear).toBeDefined();
    expect(validateSettings({ ...d, vacationWeeks: 52, extraDaysOff: 0 }).extraDaysOff).toBeDefined();
    expect(validateSettings({ ...d, workingDaysMode: 'MANUAL', workingDaysManual: 0 }).workingDaysManual).toBeDefined();
    // en mode manuel, un calcul incohérent n'est pas bloquant
    expect(validateSettings({ ...d, workingDaysMode: 'MANUAL', vacationWeeks: 52 })).toEqual({});
  });

  it('ne renvoie que les champs modifiés', () => {
    const d = { ...draftFromSettings(SETTINGS), fuelPricePerLiterCents: 185, rounding: 'TEN_CENTS' as const };
    expect(settingsPatch(SETTINGS, d)).toEqual({ fuelPricePerLiterCents: 185, rounding: 'TEN_CENTS' });
    expect(settingsPatch(SETTINGS, draftFromSettings(SETTINGS))).toEqual({});
    expect(isFieldModified(SETTINGS, d, 'fuelPricePerLiterCents')).toBe(true);
    expect(isFieldModified(SETTINGS, d, 'weeksPerYear')).toBe(false);
  });

  it('plafond du parking : patch, « aucun plafond », validation', () => {
    const d = draftFromSettings(SETTINGS);
    expect(d.parkingCapEnabled).toBe(true);
    expect(settingsPatch(SETTINGS, { ...d, maxAnnualParkingCostCents: 300_000 })).toEqual({ maxAnnualParkingCostCents: 300_000 });
    expect(settingsPatch(SETTINGS, { ...d, parkingCapEnabled: false })).toEqual({ maxAnnualParkingCostCents: null });
    expect(isFieldModified(SETTINGS, { ...d, parkingCapEnabled: false }, 'parkingCapEnabled')).toBe(true);
    // plafond activé mais montant vide : pas de patch, erreur de validation
    expect(settingsPatch(SETTINGS, { ...d, maxAnnualParkingCostCents: null })).toEqual({});
    expect(validateSettings({ ...d, maxAnnualParkingCostCents: null }).maxAnnualParkingCostCents).toBeDefined();
    expect(validateSettings({ ...d, maxAnnualParkingCostCents: -1 }).maxAnnualParkingCostCents).toBeDefined();
    expect(validateSettings({ ...d, parkingCapEnabled: false, maxAnnualParkingCostCents: null })).toEqual({});
    expect(validateSettings({ ...d, maxAnnualParkingCostCents: 0 })).toEqual({});
    // aucun plafond enregistré → activation
    const none = { ...SETTINGS, maxAnnualParkingCostCents: null };
    const dn = draftFromSettings(none);
    expect(dn.parkingCapEnabled).toBe(false);
    expect(settingsPatch(none, dn)).toEqual({});
    expect(settingsPatch(none, { ...dn, parkingCapEnabled: true, maxAnnualParkingCostCents: 240_000 })).toEqual({
      maxAnnualParkingCostCents: 240_000,
    });
  });

  it("l'aperçu reflète le plafond du parking", () => {
    const d = draftFromSettings(SETTINGS);
    const p = previewExample(d);
    expect(p.parkingCapped).toBe(false);
    expect(p.parkingAnnualUsedCents).toBe(120_000);
    expect(p.maxParkingDailyCents).toBe(1053);
    const low = previewExample({ ...d, maxAnnualParkingCostCents: 60_000 });
    expect(low.parkingCapped).toBe(true);
    expect(low.parkingAnnualUsedCents).toBe(60_000);
    expect(low.parkingDailyCents).toBe(263);
    expect(low.tripCostCents).toBe(416 + 263 + 250);
    const none = previewExample({ ...d, parkingCapEnabled: false });
    expect(none.parkingCapCents).toBeNull();
    expect(none.maxParkingDailyCents).toBeNull();
  });

  it('audit : plafond du parking (ancien / nouveau)', () => {
    expect(nbsp(describeAuditDetails({ details: { maxAnnualParkingCostCents: 240_000, previousMaxAnnualParkingCostCents: null } }))).toBe(
      'Plafond du parking annuel : 2’400.00 CHF · Plafond précédent : aucun plafond',
    );
  });

  it("compare l'adresse MJS par valeur", () => {
    const same = { ...draftFromSettings(SETTINGS), mjsAddress: { ...SETTINGS.mjsAddress } };
    expect(settingsPatch(SETTINGS, same)).toEqual({});
    const moved = { ...same, mjsAddress: { ...SETTINGS.mjsAddress, label: 'Autre', location: { lat: 1, lng: 2 } } };
    expect(Object.keys(settingsPatch(SETTINGS, moved))).toEqual(['mjsAddress']);
  });
});
