export const MAX_LENGTH = 100_000;

// Match PostgreSQL char_length rather than counting UTF-16 code units.
export function characterCount(value: string) {
  return Array.from(value).length;
}

export function validateText(value: string) {
  if (!value.trim()) return 'Paste some text first.';
  if (characterCount(value) > MAX_LENGTH) return 'Text is too long (100,000 character limit). Nothing has been sent.';
  return null;
}
