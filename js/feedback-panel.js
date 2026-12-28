// Fenster „Für Claude“: zeigt den Feedback-Export (feedback.js) als Text, zum Kopieren in den Chat oder als Datei.

const LONG = 12000; // ab so vielen Zeichen ist eine Datei praktischer als Einfügen

export class FeedbackPanel {
  // onFile(text, title): als Datei herunterladen, gibt den Namen zurück.
  constructor({ dialog, onFile }) {
    this.dialog = dialog;
    dialog.innerHTML = `
      <div class="kit-head"><h2>Für Claude</h2>
        <button class="btn ghost small kit-close" type="button" title="Schließen (Esc)" aria-label="Schließen">✕</button></div>
      <p class="muted fb-tip">Schick das zusammen mit deiner Frage in den Chat, statt eines Screenshots oder dazu. Claude sieht damit genau, was eingestellt ist und wie laut, tief und hell es klingt.</p>
      <progress max="1" value="0" aria-label="Wird vermessen"></progress>
      <textarea readonly spellcheck="false" aria-label="Text für Claude" hidden></textarea>
      <div class="kit-starts">
        <button class="btn fb-copy" type="button">⧉ Copy</button>
        <button class="btn fb-file" type="button">↓ Als Datei</button>
        <span class="fb-msg" role="status"></span>
      </div>`;
    const $ = (sel) => dialog.querySelector(sel);
    Object.assign(this, { bar: $('progress'), area: $('textarea'), copyBtn: $('.fb-copy'), fileBtn: $('.fb-file'), msg: $('.fb-msg') });
    $('.kit-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { this.job = null; });
    // Solange es offen ist, gelten keine anderen Tastenkürzel, auch nicht die vom Fenster darunter. Dieser Listener kommt vor allen anderen dran.
    window.addEventListener('keydown', (e) => { if (dialog.open) e.stopImmediatePropagation(); }, true);
    this.copyBtn.addEventListener('click', () => this._copy());
    this.fileBtn.addEventListener('click', () => { this._say(`Gespeichert als „${onFile(this.area.value, this.title)}“ (im Download-Ordner). Zieh die Datei in den Chat.`); });
  }

  // make({ onProgress, stopped }): rechnet den Export aus und gibt { title, text } zurück.
  async open(make) {
    const job = this.job = {};
    const stopped = () => this.job !== job;
    this.bar.value = 0;
    this.bar.hidden = false;
    this.area.hidden = this.copyBtn.disabled = this.fileBtn.disabled = true;
    this._say('Wird vermessen …');
    this.dialog.showModal();
    let out;
    try {
      out = await make({ onProgress: (p) => { if (!stopped()) this.bar.value = p; }, stopped });
    } catch (err) {
      console.error(err);
      if (!stopped()) { this.bar.hidden = true; this._say('Das hat nicht geklappt. Schick stattdessen einen Screenshot und schreib dazu, dass dieser Export kaputt ist.', true); }
      return;
    }
    if (stopped() || !out) return;
    this.title = out.title;
    this.area.value = out.text;
    this.bar.hidden = true;
    this.area.hidden = this.copyBtn.disabled = this.fileBtn.disabled = false;
    this.area.scrollTop = 0;
    const long = out.text.length > LONG;
    this.fileBtn.classList.toggle('kit-store', long);
    this.copyBtn.classList.toggle('kit-store', !long);
    (long ? this.fileBtn : this.copyBtn).focus();
    this._say(long ? 'Ziemlich viel Text, am besten als Datei.' : '');
  }

  async _copy() {
    let ok = true;
    try { await navigator.clipboard.writeText(this.area.value); } catch {
      this.area.select();
      ok = document.execCommand('copy');
    }
    this._say(ok ? 'Kopiert. Jetzt im Chat mit Strg+V einfügen.' : 'Kopieren hat der Browser nicht erlaubt. Nimm „Als Datei“.', !ok);
  }

  _say(text, bad = false) {
    this.msg.textContent = text;
    this.msg.classList.toggle('bad', bad);
  }
}
