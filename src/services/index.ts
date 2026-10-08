/**
 * Point d'entrée unique des services pour l'UI : `import { rideService, AppError } from '@/services'`.
 * L'UI n'importe jamais `firebase/*` directement.
 */
export * from './contracts';
export type * from '../domain/types';

export { authService } from './auth';
export { profileService } from './profile';
export { geoService } from './geo';
export { settingsService } from './settings';
export { rideService, rideLabel, MAX_SEATS, MAX_OCCURRENCES } from './rides';
export { bookingService } from './bookings';
export { paymentService } from './payments';
export { adminService, CO2_KG_PER_KM } from './admin';
