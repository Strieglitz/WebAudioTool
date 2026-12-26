// Kleiner Knopf neben einem Regler: zurück auf den Normalwert. Zu sehen nur, solange der Regler woanders steht (show).
// In einem <label> muss er hinter dem Regler stehen, sonst löst ein Klick auf den Namen ihn aus.

export function resetButton(name, to, onReset) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'mini-btn knob-reset';
  el.textContent = '↺';
  el.title = `Zurück auf „${to}“`;
  el.setAttribute('aria-label', `${name} zurück auf „${to}“`);
  el.disabled = true;
  // Fokus abgeben, damit die Leertaste weiter abspielt.
  el.addEventListener('click', () => { el.blur(); onReset(); });
  return { el, show: (changed) => { el.disabled = !changed; } };
}
