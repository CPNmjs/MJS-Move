/** Lecture typée de `location.state` (from / email transmis entre écrans invités). */
export interface AuthLocationState {
  from?: string;
  email?: string;
}

export function readAuthState(state: unknown): AuthLocationState {
  if (!state || typeof state !== 'object') return {};
  const s = state as Record<string, unknown>;
  return {
    from: typeof s.from === 'string' ? s.from : undefined,
    email: typeof s.email === 'string' ? s.email : undefined,
  };
}
