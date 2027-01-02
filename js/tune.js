// Klang-Regler: höher/tiefer, kürzer/länger, weicher/härter.
// Ein „Tune“ ist ein kleines Objekt mit nur den veränderten Werten, z. B. { pitch: 3, hard: 0.4 }. Fehlt es, klingt der Sound wie das Original.
// Tunes gibt es an drei Stellen, sie werden zusammengezählt (combineTunes):
//   am eigenen Sound aus der Bibliothek, an der Spur in einem Baustein (b.tunes) und am einzelnen Schlag oder Ton.

// limit: so weit geht der Regler. max: weiter geht es auch zusammengezählt nie (Ausnahme: farTune).
export const TUNE_KNOBS = [
  { key: 'pitch', less: 'tiefer',  more: 'höher',  limit: 12, max: 24,  step: 1 },    // in 12 Stufen bis zur nächsten Etage
  { key: 'len',   less: 'kürzer',  more: 'länger', limit: 1,  max: 1.5, step: 0.05 }, // 1 = dreimal so lang, −1 = ein Drittel
  { key: 'hard',  less: 'weicher', more: 'härter', limit: 1,  max: 1,   step: 0.05 },
];

// So weit reicht die Tonleiter in den Rastern, wenn man alles aufklappt. 0 ist der Grundton.
export const PITCH_MIN = -24, PITCH_MAX = 48;
// Schläge stehen über ihren Regler „höher/tiefer“ auf der Tonleiter und kommen deshalb weiter als max. Zusammen mit Spur und Sound höchstens so weit:
const FAR_MIN = -60, FAR_MAX = 84;

// ring: true = eine offene Hi-Hat klingt aus, geschlossene schneiden sie nicht ab. false = sie schneiden ab, auch wenn es für die Spur oder den Sound anders gilt.
// Neue offene Hi-Hats bekommen beim Hinzufügen true (siehe addInstrument). Fehlt es wie in älteren Songs, schneiden geschlossene sie ab.

// Ungültiges und Nullen weglassen. Gibt undefined zurück, wenn nichts verändert ist.
export function cleanTune(t) {
  const out = {};
  for (const { key, max } of TUNE_KNOBS) {
    const [lo, hi] = key === 'pitch' ? [FAR_MIN, FAR_MAX] : [-max, max];
    const v = t && Number.isFinite(t[key]) ? Math.round(Math.max(lo, Math.min(hi, t[key])) * 100) / 100 : 0;
    if (v) out[key] = v;
  }
  if (typeof t?.ring === 'boolean') out.ring = t.ring;
  return Object.keys(out).length ? out : undefined;
}

export function combineTunes(a, b) {
  if (!a || !b) return a || b;
  const sum = Object.fromEntries(TUNE_KNOBS.map(({ key }) => [key, (a[key] || 0) + (b[key] || 0)]));
  sum.ring = b.ring ?? a.ring; // b ist das Genauere, z. B. der einzelne Schlag
  const { max } = TUNE_KNOBS[0], far = [a, b].some((t) => t.far || Math.abs(t.pitch || 0) > max);
  if (!far) sum.pitch = Math.max(-max, Math.min(max, sum.pitch));
  const out = cleanTune(sum);
  return far && out ? { ...out, far } : out;
}

// Regler eines einzelnen Schlags, bevor sie mit anderen zusammengezählt werden. Liegt er außerhalb von −12 bis +12, gilt max für die Höhe nicht.
// Für alle anderen bleibt es dabei, damit alte Songs genau so klingen wie vorher.
export const farTune = (t) => (Math.abs(t?.pitch || 0) > TUNE_KNOBS[0].limit ? { ...t, far: true } : t);

// Ist einer der drei Regler verstellt?
export const isTuned = (t) => TUNE_KNOBS.some(({ key }) => t?.[key]);

// Kurzer Text zum Vergleichen: gleiche Tunes haben denselben, das Original hat ''.
export const tuneKey = (t) => (t ? TUNE_KNOBS.map(({ key }) => t[key] || 0).join('/') + (t.far ? '/far' : '') + (t.ring === undefined ? '' : `/ring:${t.ring}`) : '');

export const pitchFactor = (t) => Math.pow(2, (t?.pitch || 0) / 12);
export const lengthFactor = (t) => Math.pow(3, t?.len || 0);

export function knobText(key, v) {
  if (!v) return 'Original';
  if (key === 'len') return '×' + Math.pow(3, v).toFixed(1).replace('.', ',');
  const n = key === 'hard' ? Math.round(v * 100) : v;
  return (n > 0 ? '+' : '−') + Math.abs(n);
}

// Kurzbeschreibung für Hinweise, z. B. „höher +3 · länger ×1,5“.
export function tuneText(t) {
  return [...TUNE_KNOBS.filter(({ key }) => t?.[key]).map((k) => `${t[k.key] > 0 ? k.more : k.less} ${knobText(k.key, t[k.key])}`),
    ...(t?.ring === undefined ? [] : [t.ring ? 'Ausklingen lassen' : 'nicht ausklingen lassen'])].join(' · ');
}

// ---------- Gestauchte Töne ----------
// pace: so viel mal so lange dauert jede Bewegung im Ton, z. B. 4 = viermal so langsam.

// Leicht schiefe Töne schweben gegeneinander. Je kleiner der Abstand, desto langsamer. So viel mal so groß muss er sein, damit das Schweben mitgeht.
// Schneller nur ein Stück weit, sonst klingt es verstimmt.
export const beating = (pace) => Math.min(1.5, 1 / pace);

// Ausklang nach dem Loslassen. Wird er langsamer, dann nur so weit, wie im Raster hinter dem Ton Platz ist (room, in Sekunden).
// Sonst würde ein lang gezogener Ton noch lange nach seinem Ende weiterklingen.
export const ringOut = (release, pace, room) => (pace <= 1 ? release * pace : Math.min(release * pace, Math.max(release, room / 3)));
