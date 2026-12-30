/** Puts the caret in the composer once it is on screen. */
export function focusComposer(): void {
  let frames = 0;
  const attempt = () => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea.composer-field");
    if (field) { field.focus(); return; }
    if (++frames < 30) requestAnimationFrame(attempt);
  };
  requestAnimationFrame(attempt);
}
