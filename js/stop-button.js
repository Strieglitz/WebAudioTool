// „■ Sound stoppen“: hält an, was man nur kurz anhören wollte, zum Beispiel einen langen Sound aus der Bibliothek.
// Der Knopf schwebt immer an derselben Stelle unten rechts und ist nur da, solange so ein Klang läuft. Die Taste S geht überall.

const EVERY = 100;  // Millisekunden zwischen zwei Blicken
const AFTER = 400;  // so lange muss es schon klingen. Bei kurzen Drums würde der Knopf sonst nur aufblitzen
const GAP = 400;    // so lange darf es zwischendurch still sein, z. B. zwischen zwei Echos

// previewing(): spielt der Player gerade nur etwas vor? busy(): jetzt nicht stören (Aufnahme, Export, Fenster mit eigenem Player).
// onStop(): es wurde gestoppt, auch was noch geplant war, soll wegbleiben.
export function stopButton({ sound, player, previewing, busy, onStop }) {
  const button = document.createElement('button');
  button.id = 'stop-sound';
  button.type = 'button';
  button.hidden = true;
  button.textContent = '■ Sound stoppen (S)';
  button.title = 'Hält an, was du gerade anhörst, samt Echo und Hall (Taste S)';
  document.body.append(button);

  let since = 0, last = 0; // seit wann und bis wann war etwas zu hören

  // Läuft der Song, geht es nur um das, was man zusätzlich angehört hat. Was nach seinem Ende nachklingt, zählt mit.
  const ringing = () => sound.audible('own') || (!player.playing && sound.audible('song'));

  function look() {
    const now = performance.now(), quiet = busy();
    if (!quiet && (previewing() || ringing())) { since ||= now; last = now; } else if (quiet || now - last > GAP) since = 0;
    const show = !!since && now - since >= AFTER;
    // Hinter einem offenen Fenster ließe sich der Knopf nicht anklicken, deshalb wandert er hinein.
    const home = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
    if (show && button.parentNode !== home) home.append(button);
    button.hidden = !show;
  }

  function stop() {
    const only = player.playing && sound.audible('own') && !previewing() && player.mode !== 'loop' && !document.querySelector('dialog[open]');
    onStop();
    sound.hush('own');
    if (!only) { // sonst läuft der Song weiter
      player.stop();
      sound.hush('song');
    }
    since = 0;
    button.hidden = true;
  }

  // Der Fokus bleibt, wo er ist, z. B. im Namensfeld.
  button.addEventListener('pointerdown', (e) => e.stopPropagation());
  button.addEventListener('mousedown', (e) => e.preventDefault());
  button.addEventListener('click', stop);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 's' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || busy()) return;
    if (e.target.closest?.('input:not([type=range], [type=checkbox]), textarea, select, [contenteditable]')) return;
    e.preventDefault();
    stop();
  }, true);
  setInterval(look, EVERY);
}
