import { characterCount } from './text';

// Pass the original stored text, not its visible selection or preview.
export async function copyAll(content: string, target: HTMLTextAreaElement | null | (() => HTMLTextAreaElement | null)): Promise<string> {
  const count = characterCount(content).toLocaleString();
  try {
    await navigator.clipboard.writeText(content);
    return 'Copied all ' + count + ' characters.';
  } catch {
    const field = typeof target === 'function' ? target() : target;
    if (!field || field.value !== content) throw new Error('Could not copy. Please try again.');
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, field.value.length);
    try {
      if (document.execCommand('copy')) return 'Copied all ' + count + ' characters.';
    } catch { /* Leave the complete field selected for manual copy. */ }
    return 'All ' + count + ' characters selected. Use your device’s Copy command.';
  }
}
