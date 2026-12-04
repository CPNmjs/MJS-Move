import { getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { AppError, type ProfileService } from './contracts';
import { COL, docRef, getCurrentUser, guard, initialsOf, requireUid, toPublicProfile } from './internal';
import type { Address, VehicleProfile } from '../domain/types';

function validAddress(a: Address): boolean {
  return (
    !!a.label &&
    Number.isFinite(a.location.lat) &&
    Number.isFinite(a.location.lng) &&
    Math.abs(a.location.lat) <= 90 &&
    Math.abs(a.location.lng) <= 180
  );
}

function cleanVehicle(v: VehicleProfile): VehicleProfile {
  const pos = (n: number | null) => (n !== null && Number.isFinite(n) && n >= 0 ? n : null);
  const label = v.label?.trim() || null;
  const maxPassengers = pos(v.maxPassengers);
  const parking = pos(v.annualParkingCostCents);
  return {
    label,
    consumptionLPer100: pos(v.consumptionLPer100),
    maxPassengers: maxPassengers === null ? null : Math.round(maxPassengers),
    annualParkingCostCents: parking === null ? null : Math.round(parking),
  };
}

export const profileService: ProfileService = {
  async updateProfile(patch) {
    const uid = requireUid();
    await guard(async () => {
      const current = await getCurrentUser();
      const firstName = patch.firstName !== undefined ? patch.firstName.trim() : current.firstName;
      const lastName = patch.lastName !== undefined ? patch.lastName.trim() : current.lastName;
      if (!firstName || !lastName) throw new AppError('NOT_ALLOWED', 'Prénom et nom sont obligatoires.');
      const userPatch: Record<string, unknown> = { firstName, lastName };
      if (patch.phone !== undefined) userPatch.phone = patch.phone?.trim() || null;
      const batch = writeBatch(db);
      batch.update(docRef(COL.users, uid), userPatch);
      batch.update(docRef(COL.publicProfiles, uid), {
        firstName,
        lastName,
        initials: initialsOf(firstName, lastName),
      });
      await batch.commit();
    });
  },

  async setHomeAddress(address) {
    const uid = requireUid();
    if (!validAddress(address)) throw new AppError('INVALID_ADDRESS', 'Adresse invalide.');
    await guard(async () => {
      const current = await getCurrentUser();
      const batch = writeBatch(db);
      batch.update(docRef(COL.users, uid), {
        homeAddress: {
          label: address.label,
          city: address.city,
          postcode: address.postcode,
          location: { lat: address.location.lat, lng: address.location.lng },
        },
        // Changement (pas la première saisie) : horodaté, exigé par les rules (réservation possible 24 h après).
        ...(current.homeAddress ? { homeAddressUpdatedAt: serverTimestamp() } : {}),
      });
      // Seule la commune est publique.
      batch.update(docRef(COL.publicProfiles, uid), { city: address.city });
      await batch.commit();
    });
  },

  async updateVehicle(vehicle) {
    const uid = requireUid();
    const v = cleanVehicle(vehicle);
    if (v.maxPassengers !== null && v.maxPassengers > 8) {
      throw new AppError('NOT_ALLOWED', 'Nombre de passagers maximum : 8.');
    }
    if (v.consumptionLPer100 !== null && v.consumptionLPer100 > 50) {
      throw new AppError('NOT_ALLOWED', 'Consommation invalide (L/100 km).');
    }
    await guard(async () => {
      const batch = writeBatch(db);
      batch.update(docRef(COL.users, uid), { vehicle: v });
      batch.update(docRef(COL.publicProfiles, uid), { vehicleLabel: v.label });
      await batch.commit();
    });
  },

  async getPublicProfile(uid) {
    return guard(async () => {
      const snap = await getDoc(docRef(COL.publicProfiles, uid));
      return snap.exists() ? toPublicProfile(snap) : null;
    });
  },
};

export { validAddress };
