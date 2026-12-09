/**
 * Explicit data state & missing reason labels.
 * Missing external data or configuration must always surface a clear reason
 * instead of silent blanks or synthetic fallback numbers.
 */

export const DATA_STATE_LABELS = {
  NOT_CONFIGURED: 'Not configured',
  NOT_COVERED: 'Not covered',
  NOT_FETCHED: 'Not fetched',
  NOT_COVERED_TEAM: 'Not covered (team not found)',
  TOO_FEW_MATCHES: 'Too few matches',
  NOT_OFFERED: 'Not offered',
  NOT_AVAILABLE: 'Not available',
  UNSUPPORTED_SPORT: 'Model not available for this sport',
  RETIREMENT_NOTE: 'Retirement settlement rules not verified',
} as const;

export type DataStateReason =
  | (typeof DATA_STATE_LABELS)[keyof typeof DATA_STATE_LABELS]
  | `Migration pending: ${string}`;

export function migrationPendingLabel(migrationFile: string): `Migration pending: ${string}` {
  return `Migration pending: ${migrationFile}`;
}
