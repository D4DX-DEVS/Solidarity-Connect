// Server-side mirror of the frontend's lib/features.ts. Hidden features keep
// their routes and data; only what leaks into shared outputs (exports) is gated.
// Set BAITHUL_MAAL_ENABLED=true to bring Baithul Maal columns back.
export const BAITHUL_MAAL_ENABLED = process.env.BAITHUL_MAAL_ENABLED === 'true';

// Most areas one Murabi Admin may hold (all in one district). Mirrors src/lib/adminKinds.ts.
export const MAX_MURABI_AREAS = 6;
