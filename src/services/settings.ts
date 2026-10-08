/**
 * Paramètres tarifaires (`appSettings/global`). Les valeurs initiales vivent UNIQUEMENT dans
 * `scripts/seed-settings.mjs` : si le document est absent, une erreur explicite est levée.
 */
import { getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { appendAudit } from './audit';
import { AppError, type SettingsService } from './contracts';
import { COL, docRef, guard, requireUid, SETTINGS_DOC_ID, toSettings } from './internal';

export const settingsService: SettingsService = {
  async getSettings() {
    return guard(async () => {
      const snap = await getDoc(docRef(COL.appSettings, SETTINGS_DOC_ID));
      if (!snap.exists()) {
        throw new AppError(
          'UNKNOWN',
          "Paramètres tarifaires non initialisés (appSettings/global). Un administrateur doit exécuter scripts/seed-settings.mjs.",
        );
      }
      return toSettings(snap);
    });
  },

  async updateSettings(patch) {
    const uid = requireUid();
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) clean[k] = v;
    if (Object.keys(clean).length === 0) return;
    await guard(async () => {
      // Plafond du parking (anti-fraude) : l'audit trace l'ancienne ET la nouvelle valeur.
      let previousCap: number | null | undefined;
      if ('maxAnnualParkingCostCents' in clean) {
        const current = await getDoc(docRef(COL.appSettings, SETTINGS_DOC_ID));
        previousCap = current.exists() ? toSettings(current).maxAnnualParkingCostCents : null;
      }
      const batch = writeBatch(db);
      batch.update(docRef(COL.appSettings, SETTINGS_DOC_ID), {
        ...clean,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      });
      const details: Record<string, string | number | boolean | null> = {};
      for (const [k, v] of Object.entries(clean)) {
        details[k] =
          v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
            ? v
            : JSON.stringify(v).slice(0, 300);
      }
      if (previousCap !== undefined) details.previousMaxAnnualParkingCostCents = previousCap;
      appendAudit(batch, { action: 'SETTINGS_UPDATED', actorId: uid, targetId: SETTINGS_DOC_ID, details });
      await batch.commit();
    });
  },
};
