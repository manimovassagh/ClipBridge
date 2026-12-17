export const MAX_LENGTH = 100_000;

export function validateText(value: string) {
  if (!value.trim()) return 'Paste some text first.';
  if (value.length > MAX_LENGTH) return 'Text is too long (100,000 character limit).';
  return null;
}
