export function containsBannedTerminology(text: string): boolean {
  return /\b(value bet|edge|likely to win)\b/i.test(text);
}
