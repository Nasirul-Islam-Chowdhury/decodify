/**
 * Audio — tiny self-contained WebAudio synthesizer. No audio files, no dependencies.
 *
 * Everything is generated from oscillators + one shared white-noise buffer.
 * Every public method is a safe no-op when WebAudio is unavailable (plain Node,
 * unit tests), before the context has been unlocked by a user gesture, or on any error.
 *
 * Graph:  sfx/loops -> sfxGain \
 *                               master -> destination
 *         music     -> musicGain /
 */

export type SfxName =
  | 'jump'
  | 'land'
  | 'flip'
  | 'coin'
  | 'boxHit'
  | 'boxTick'
  | 'reveal'
  | 'saved'
  | 'powerup'
  | 'expire'
  | 'hurt'
  | 'death'
  | 'howl'
  | 'heartbeat'
  | 'closeCall'
  | 'smash'
  | 'parry'
  | 'block'
  | 'shieldBreak'
  | 'shoot'
  | 'warn'
  | 'laser'
  | 'icicle'
  | 'fireBurst'
  | 'crows'
  | 'checkpoint'
  | 'win'
  | 'lose'
  | 'glitch'
  | 'radio'
  | 'finish'
  | 'select'
  | 'boost'
  | 'growl'
  | 'loop'
  | 'core'
  | 'coreAll'
  | 'gateOpen'
  | 'npcTalk'
  | 'npcAppear'
  | 'platformFade'
  | 'signal'
  | 'memory';
export type LoopName = 'engine' | 'wind' | 'footsteps';
export type MusicMood = 'happy' | 'golden' | 'sunset' | 'tense' | 'eerie' | 'archive';

const STORE_KEY = 'decodify.audio.v1';
/** The same sfx may not restart more often than this (seconds). */
const SFX_MIN_GAP = 0.045;
const SILENT = 0.0001;

type Timer = ReturnType<typeof setInterval>;
/** A frequency, or a list of frequencies glided through evenly across the duration. */
type Freq = number | number[];
type Filt = [type: BiquadFilterType, freq: Freq, q?: number];
interface ToneX {
  /** Attack time in seconds (default 5 ms). */
  attack?: number;
  /** Fraction (0..1) of the note held at peak before it decays. */
  hold?: number;
  vib?: [rateHz: number, depthHz: number];
  /** Detune in cents. */
  detune?: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const scale = (f: Freq, m: number): Freq => (typeof f === 'number' ? f * m : f.map((x) => x * m));

// ---------------------------------------------------------------------------
// Low-level helpers
// ---------------------------------------------------------------------------

function sweep(param: AudioParam, f: Freq, t: number, dur: number): void {
  const pts = typeof f === 'number' ? [f] : f;
  param.setValueAtTime(Math.max(1, pts[0] ?? 440), t);
  for (let i = 1; i < pts.length; i++) {
    param.exponentialRampToValueAtTime(
      Math.max(1, pts[i] ?? 440),
      t + (dur * i) / (pts.length - 1),
    );
  }
}

function envelope(
  param: AudioParam,
  t: number,
  dur: number,
  peak: number,
  attack = 0.005,
  hold = 0,
): void {
  const p = Math.max(SILENT * 2, peak);
  const a = Math.min(attack, dur * 0.5);
  param.setValueAtTime(SILENT, t);
  param.linearRampToValueAtTime(p, t + a);
  if (hold > 0) param.setValueAtTime(p, t + a + (dur - a) * Math.min(hold, 0.98));
  param.exponentialRampToValueAtTime(SILENT, t + dur);
}

/** One enveloped oscillator note starting at absolute context time `t`. */
function tone(
  ctx: AudioContext,
  dest: AudioNode,
  t: number,
  type: OscillatorType,
  f: Freq,
  dur: number,
  peak: number,
  x: ToneX = {},
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  sweep(osc.frequency, f, t, dur);
  if (x.detune) osc.detune.value = x.detune;
  if (x.vib) {
    const lfo = ctx.createOscillator();
    const depth = ctx.createGain();
    lfo.frequency.value = x.vib[0];
    depth.gain.value = x.vib[1];
    lfo.connect(depth).connect(osc.frequency);
    lfo.start(t);
    lfo.stop(t + dur + 0.05);
  }
  envelope(g.gain, t, dur, peak, x.attack, x.hold);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** One enveloped burst of (optionally filtered) white noise starting at absolute time `t`. */
function noise(
  ctx: AudioContext,
  dest: AudioNode,
  buf: AudioBuffer,
  t: number,
  dur: number,
  peak: number,
  filt?: Filt,
  attack?: number,
  hold?: number,
): void {
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buf;
  src.loop = true;
  envelope(g.gain, t, dur, peak, attack, hold);
  let node: AudioNode = src;
  if (filt) {
    const bq = ctx.createBiquadFilter();
    bq.type = filt[0];
    sweep(bq.frequency, filt[1], t, dur);
    bq.Q.value = filt[2] ?? 0.7;
    node = src.connect(bq);
  }
  node.connect(g).connect(dest);
  src.start(t, Math.random() * Math.max(0, buf.duration - 0.1));
  src.stop(t + dur + 0.05);
}

// ---------------------------------------------------------------------------
// SFX recipes
// ---------------------------------------------------------------------------

/** Chainable recipe toolkit. `at` is an offset in seconds from the start of the effect. */
interface Kit {
  /** Tone. */
  t(type: OscillatorType, f: Freq, dur: number, gain: number, at?: number, x?: ToneX): Kit;
  /** Noise burst. */
  n(dur: number, gain: number, at?: number, filt?: Filt, attack?: number, hold?: number): Kit;
  /** Sequence of tones: `freqs` one after another, `gap` seconds apart. */
  s(
    type: OscillatorType,
    freqs: number[],
    gap: number,
    dur: number,
    gain: number,
    at?: number,
  ): Kit;
}

const SFX: Record<SfxName, (k: Kit) => unknown> = {
  jump: (k) => k.t('square', [300, 620], 0.12, 0.2),
  land: (k) => k.n(0.09, 0.2, 0, ['lowpass', 400]).t('sine', [140, 50], 0.14, 0.3),
  flip: (k) => k.n(0.18, 0.6, 0, ['bandpass', [500, 3200], 1.5], 0.04),
  coin: (k) => k.t('square', 988, 0.07, 0.18).t('square', 1319, 0.22, 0.18, 0.07),
  boxHit: (k) => k.t('triangle', [220, 110], 0.09, 0.3).n(0.03, 0.15, 0, ['bandpass', 900, 2]),
  boxTick: (k) => k.t('square', 1400, 0.025, 0.12),
  reveal: (k) => k.s('triangle', [523, 659, 784, 1047], 0.07, 0.18, 0.24),
  saved: (k) =>
    k.n(0.3, 0.2, 0, ['highpass', 2500]).s('square', [523, 659, 784, 1047], 0.08, 0.16, 0.15, 0.04),
  powerup: (k) =>
    k
      .t('square', [220, 880], 0.35, 0.16, 0, { hold: 0.6 })
      .t('triangle', [440, 1760], 0.35, 0.15, 0, { hold: 0.6 }),
  expire: (k) => k.t('triangle', 440, 0.12, 0.24).t('triangle', 294, 0.22, 0.24, 0.12),
  hurt: (k) => k.t('sawtooth', [220, 70], 0.25, 0.26).t('square', [110, 50], 0.25, 0.14),
  death: (k) =>
    k
      .t('square', [440, 55], 0.9, 0.2, 0, { hold: 0.3 })
      .t('triangle', [220, 40], 0.9, 0.2, 0, { hold: 0.3 }),
  howl: (k) =>
    k
      .t('sine', [300, 520, 520, 500, 380], 1.4, 0.3, 0, { attack: 0.15, hold: 0.6, vib: [5.5, 9] })
      .t('triangle', [600, 1040, 1040, 1000, 760], 1.4, 0.04, 0, {
        attack: 0.2,
        hold: 0.5,
        vib: [5.5, 18],
      }),
  heartbeat: (k) =>
    k
      .t('sine', [72, 52], 0.14, 0.35)
      .t('triangle', [120, 60], 0.08, 0.1)
      .t('sine', [62, 46], 0.16, 0.3, 0.2)
      .t('triangle', [104, 52], 0.08, 0.08, 0.2),
  closeCall: (k) => k.t('sawtooth', [600, 2400], 0.16, 0.18).t('sine', [1200, 3200], 0.16, 0.12),
  smash: (k) => k.n(0.3, 0.32, 0, ['lowpass', [3000, 300]]).t('square', [160, 50], 0.18, 0.18),
  parry: (k) =>
    k
      .t('triangle', 1760, 0.4, 0.2)
      .t('sine', 2637, 0.5, 0.1)
      .t('square', 3520, 0.08, 0.05)
      .n(0.03, 0.12, 0, ['highpass', 4000]),
  block: (k) =>
    k
      .t('square', [240, 180], 0.12, 0.18)
      .t('triangle', 311, 0.15, 0.2)
      .n(0.05, 0.18, 0, ['bandpass', 1200, 3]),
  shieldBreak: (k) =>
    k
      .n(0.35, 0.28, 0, ['highpass', 3500])
      .s('triangle', [2093, 1568, 1245, 932], 0.06, 0.18, 0.16, 0.04),
  shoot: (k) => k.t('sawtooth', [900, 260], 0.12, 0.2).t('triangle', [450, 130], 0.1, 0.12),
  warn: (k) => k.s('square', [1568, 1568], 0.12, 0.07, 0.18),
  laser: (k) =>
    k
      .t('sawtooth', [200, 1400], 0.45, 0.14, 0, { attack: 0.2, hold: 0.9 })
      .t('square', [1800, 200], 0.18, 0.24, 0.45)
      .n(0.12, 0.15, 0.45, ['highpass', 2000]),
  icicle: (k) =>
    k.s('sine', [2637, 3136, 2349, 3520], 0.035, 0.09, 0.15).n(0.05, 0.1, 0, ['highpass', 6000]),
  fireBurst: (k) =>
    k.n(0.6, 0.5, 0, ['lowpass', [300, 2400, 200]], 0.08, 0.3).t('sawtooth', [90, 50], 0.5, 0.12),
  crows: (k) => {
    for (let i = 0; i < 3; i++) {
      k.t('sawtooth', [760, 480], 0.13, 0.17, i * 0.19, { vib: [38, 60] });
      k.n(0.1, 0.07, i * 0.19, ['bandpass', 1800, 2]);
    }
  },
  checkpoint: (k) =>
    k
      .t('sine', 659, 0.5, 0.22)
      .t('triangle', 659, 0.3, 0.08)
      .t('sine', 988, 0.7, 0.22, 0.16)
      .t('triangle', 988, 0.4, 0.08, 0.16),
  win: (k) =>
    k
      .s('square', [523, 659, 784], 0.1, 0.12, 0.14)
      .t('square', 1047, 0.2, 0.14, 0.3, { hold: 0.5 })
      .t('square', 784, 0.1, 0.14, 0.5)
      .t('square', 1047, 0.5, 0.14, 0.6, { hold: 0.4 })
      .s('triangle', [262, 330, 392], 0.1, 0.12, 0.14)
      .t('triangle', 523, 0.3, 0.14, 0.3)
      .t('triangle', [392, 523], 0.5, 0.14, 0.6, { hold: 0.4 }),
  lose: (k) =>
    k
      .t('triangle', 392, 0.28, 0.24, 0, { hold: 0.4 })
      .t('triangle', 311, 0.28, 0.24, 0.28, { hold: 0.4 })
      .t('triangle', [262, 247], 0.7, 0.24, 0.56, { hold: 0.3 }),
  glitch: (k) => {
    // 8 x 15 ms stepped random square blips = 120 ms of bit-crushed garbage.
    for (let i = 0; i < 8; i++) {
      k.t('square', 150 + Math.floor(Math.random() * 16) * 140, 0.015, 0.16, i * 0.015, {
        hold: 0.9,
      });
    }
  },
  radio: (k) =>
    k
      .n(0.14, 0.3, 0, ['bandpass', 2200, 1.2])
      .t('square', 880, 0.05, 0.13, 0.1)
      .t('square', 1175, 0.06, 0.13, 0.16),
  finish: (k) =>
    k
      .s('square', [523, 659, 784], 0.09, 0.1, 0.14)
      .t('square', 1047, 0.35, 0.14, 0.27, { hold: 0.4 })
      .t('triangle', 523, 0.35, 0.14, 0.27),
  select: (k) => k.t('sine', 880, 0.05, 0.16).t('triangle', 1320, 0.04, 0.07, 0.01),
  boost: (k) =>
    k
      .t('sawtooth', [180, 1300], 0.3, 0.14, 0, { hold: 0.5 })
      .n(0.3, 0.16, 0, ['bandpass', [400, 4000], 1], 0.1),
  growl: (k) =>
    k
      .t('sawtooth', [70, 58, 66, 50], 1.0, 0.24, 0, { attack: 0.1, hold: 0.6, vib: [24, 8] })
      .n(1.0, 0.1, 0, ['lowpass', 220], 0.1, 0.5),
  loop: (k) =>
    k
      .n(0.9, 0.28, 0, ['bandpass', [300, 2600, 300], 1.2], 0.2, 0.4)
      .t('sawtooth', [110, 220, 110], 0.9, 0.07, 0, { attack: 0.2, hold: 0.5 }),
  // Memory Core pickup: four quick rising sine bells (E minor 7) with a glassy shimmer tail.
  core: (k) =>
    k
      .s('sine', [1319, 1568, 1976, 2637], 0.06, 0.3, 0.13)
      .t('triangle', 2637, 0.42, 0.05, 0.18)
      .t('sine', 3951, 0.4, 0.04, 0.2, { vib: [9, 20] })
      .n(0.25, 0.04, 0.18, ['highpass', 7000], 0.03),
  // All cores: two-octave G major arpeggio landing on a held bright chord.
  coreAll: (k) =>
    k
      .s('sine', [784, 988, 1175, 1568, 1976], 0.07, 0.3, 0.12)
      .s('triangle', [392, 494, 587, 784], 0.07, 0.2, 0.07)
      .t('sine', 784, 0.82, 0.06, 0.38, { hold: 0.4 })
      .t('sine', 988, 0.82, 0.06, 0.38, { hold: 0.4 })
      .t('sine', 1175, 0.82, 0.06, 0.38, { hold: 0.4 })
      .t('sine', 1568, 0.82, 0.06, 0.38, { hold: 0.4 })
      .t('triangle', 2349, 0.8, 0.03, 0.4, { hold: 0.3, vib: [7, 14] })
      .n(0.5, 0.04, 0.38, ['highpass', 6000], 0.05),
  // Huge door: low rumble under a slowly rising tone, then a soft release hiss.
  gateOpen: (k) =>
    k
      .n(1.1, 0.32, 0, ['lowpass', [120, 260]], 0.15, 0.6)
      .t('sine', [48, 96], 1.1, 0.22, 0, { attack: 0.2, hold: 0.6, vib: [11, 3] })
      .t('triangle', [96, 196], 1.1, 0.07, 0, { attack: 0.3, hold: 0.6 })
      .n(0.4, 0.12, 1.0, ['highpass', [2500, 6000]], 0.06),
  npcTalk: (k) =>
    k
      .t('sine', 294, 0.06, 0.11, 0, { attack: 0.01 })
      .t('triangle', 294, 0.06, 0.03, 0, { attack: 0.01 })
      .t('sine', 370, 0.07, 0.11, 0.05, { attack: 0.01 })
      .t('triangle', 370, 0.07, 0.03, 0.05, { attack: 0.01 }),
  npcAppear: (k) =>
    k
      .n(0.4, 0.14, 0, ['bandpass', [600, 2800], 0.8], 0.12)
      .t('sine', [1568, 2093], 0.35, 0.03, 0.05, { attack: 0.1 }),
  platformFade: (k) =>
    k
      .s('sine', [3136, 2637, 2093], 0.07, 0.11, 0.12)
      .s('triangle', [6272, 5274, 4186], 0.07, 0.04, 0.03)
      .n(0.02, 0.05, 0, ['highpass', 6000]),
  signal: (k) => k.t('sine', 1976, 0.08, 0.06),
  // Final revelation: a D major add-9 pad whose voices enter bottom-up, swell, then fade.
  memory: (k) =>
    k
      .t('sine', 147, 2.5, 0.07, 0, { attack: 0.9, hold: 0.3 })
      .t('triangle', 294, 2.5, 0.05, 0, { attack: 0.9, hold: 0.3, detune: -7 })
      .t('triangle', 440, 2.3, 0.05, 0.2, { attack: 0.9, hold: 0.3, detune: 7 })
      .t('sine', 587, 2.3, 0.04, 0.2, { attack: 0.9, hold: 0.3 })
      .t('sine', 740, 2.1, 0.04, 0.4, { attack: 0.9, hold: 0.3, vib: [4.5, 3] })
      .t('sine', 1319, 2.1, 0.03, 0.4, { attack: 1, hold: 0.3, vib: [4.5, 5] }),
};

// ---------------------------------------------------------------------------
// Music: 8 bars x 8 eighth-note steps. `.` = rest, `-` = hold previous note, `|` = bar line.
// ---------------------------------------------------------------------------

interface NoteEv {
  f: number;
  len: number;
}
interface Song {
  /** Seconds per eighth-note step. */
  step: number;
  mel: (NoteEv | null)[];
  bass: (NoteEv | null)[];
  melType: OscillatorType;
  bassType: OscillatorType;
  melGain: number;
  bassGain: number;
  /** Cents; the melody is pushed sharp and the bass flat by roughly this much. */
  detune: number;
  attack: number;
  hold: number;
  /** Note length as a fraction of its slot. */
  legato: number;
}

const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteHz(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) return 440;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const midi = 12 * (Number(m[3]) + 1) + (SEMI[m[1] ?? 'A'] ?? 9) + acc;
  return 440 * 2 ** ((midi - 69) / 12);
}

function parse(src: string): (NoteEv | null)[] {
  const out: (NoteEv | null)[] = [];
  let last: NoteEv | null = null;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    if (tok === '-') {
      if (last) last.len++;
      out.push(null);
      continue;
    }
    last = tok === '.' ? null : { f: noteHz(tok), len: 1 };
    out.push(last);
  }
  return out;
}

const HAPPY_MEL =
  'E5 . G5 . C6 . G5 E5 | F5 . A5 . C6 . A5 . | G5 . B5 . D6 . B5 G5 | C6 - G5 . E5 . G5 . | ' +
  'A5 . C6 . E6 . C6 A5 | F5 . A5 . C6 - A5 . | G5 A5 B5 . D6 . B5 . | C6 - - . G5 . C5 .';
const HAPPY_BASS =
  'C3 . G3 . C3 . G3 . | F2 . C3 . F2 . C3 . | G2 . D3 . G2 . D3 . | C3 . G3 . C3 . G3 . | ' +
  'A2 . E3 . A2 . E3 . | F2 . C3 . F2 . C3 . | G2 . D3 . G2 . B2 . | C3 . G2 . C3 - - .';
const TENSE_A = 'E4 G4 B4 G4 E4 G4 B4 E5 ';
const TENSE_B = 'E4 G4 C5 G4 E4 G4 C5 E5 ';
const TENSE_C = 'E4 A4 C5 A4 E4 A4 C5 E5 ';

const SONGS: Record<MusicMood, Song> = {
  // Bright C major, bouncy root-fifth bass.
  happy: {
    step: 30 / 132,
    mel: parse(HAPPY_MEL),
    bass: parse(HAPPY_BASS),
    melType: 'square',
    bassType: 'triangle',
    melGain: 0.08,
    bassGain: 0.12,
    detune: 0,
    attack: 0.008,
    hold: 0.25,
    legato: 0.9,
  },
  // Same tune, slower, softer, and the two voices drift apart: something is a little off.
  golden: {
    step: 30 / 112,
    mel: parse(HAPPY_MEL),
    bass: parse(HAPPY_BASS),
    melType: 'triangle',
    bassType: 'triangle',
    melGain: 0.09,
    bassGain: 0.08,
    detune: 26,
    attack: 0.02,
    hold: 0.3,
    legato: 1,
  },
  // A minor, sparse.
  sunset: {
    step: 30 / 100,
    mel: parse(
      'A4 - . C5 - . E5 . | F4 - . A4 - . C5 . | E5 - - . D5 . C5 . | B4 - - - . . . . | ' +
        'A4 - . C5 - . E5 . | D5 - . F5 - . E5 . | E5 - D5 . C5 . B4 . | A4 - - - . . . .',
    ),
    bass: parse(
      'A2 - - - E3 - - . | F2 - - - C3 - - . | C3 - - - G2 - - . | G2 - - - D3 - - . | ' +
        'A2 - - - E3 - - . | D3 - - - A2 - - . | E2 - - - B2 - - . | A2 - - - - - . .',
    ),
    melType: 'triangle',
    bassType: 'triangle',
    melGain: 0.1,
    bassGain: 0.11,
    detune: 0,
    attack: 0.02,
    hold: 0.4,
    legato: 1,
  },
  // Driving E minor ostinato over a pulsing eighth-note bass (wolf chase).
  tense: {
    step: 30 / 150,
    mel: parse(
      TENSE_A +
        TENSE_A +
        TENSE_B +
        TENSE_B +
        TENSE_C +
        TENSE_C +
        'D#4 F#4 B4 F#4 D#4 F#4 B4 D#5 | D#4 F#4 B4 F#4 B4 D#5 F#5 B4',
    ),
    bass: parse('E2 '.repeat(16) + 'C2 '.repeat(16) + 'A2 '.repeat(16) + 'B2 '.repeat(16)),
    melType: 'square',
    bassType: 'sawtooth',
    melGain: 0.07,
    bassGain: 0.08,
    detune: 0,
    attack: 0.005,
    hold: 0.1,
    legato: 0.8,
  },
  // Very slow, sparse tritones and minor seconds on long sine tones.
  eerie: {
    step: 30 / 60,
    mel: parse(
      'E4 - - - - - . . | . . Bb4 - - - - . | F4 - - - - . . . | . . . . E5 - - - | ' +
        '- - . . . . B3 - | - - - - . . F4 - | - - - . C5 - - - | B4 - - - - . . .',
    ),
    bass: parse(
      'E3 - - - - - - - | - - - - - - . . | Bb3 - - - - - - - | - - - - . . . . | ' +
        'E3 - - - - - - - | F3 - - - - - - - | - - - - . . . . | E3 - - - - - - .',
    ),
    melType: 'sine',
    bassType: 'sine',
    melGain: 0.08,
    bassGain: 0.08,
    detune: 0,
    attack: 0.5,
    hold: 0.5,
    legato: 1.1,
  },
  // Slow D minor arpeggios (Dm, Bb, Gm, A) left ringing over two-bar bass notes; the A resolves into the loop.
  archive: {
    step: 30 / 80,
    mel: parse(
      'D4 . A4 . D5 . F5 - | E5 - . A4 . D5 . . | Bb3 . F4 . Bb4 . D5 - | C5 - . F4 . A4 . . | ' +
        'G3 . D4 . G4 . Bb4 - | A4 - . D4 . G4 . . | A3 . E4 . A4 . C#5 - | E5 - - - . . . .',
    ),
    bass: parse(
      'D3 - - - - - - - | - - - - - - . . | Bb2 - - - - - - - | - - - - - - . . | ' +
        'G2 - - - - - - - | - - - - - - . . | A2 - - - - - - - | - - - - - - . .',
    ),
    melType: 'triangle',
    bassType: 'sine',
    melGain: 0.08,
    bassGain: 0.1,
    detune: 0,
    attack: 0.04,
    hold: 0.3,
    legato: 1.4,
  },
};

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
  noise: AudioBuffer;
}
interface Loop {
  gain: GainNode;
  base: number;
  nodes: AudioScheduledSourceNode[];
  timer?: Timer;
}
interface Track {
  song: Song;
  gain: GainNode;
  step: number;
  next: number;
  timer?: Timer;
}

/** Per-loop level at volume 1. */
const LOOP_BASE: Record<LoopName, number> = { engine: 0.07, wind: 0.22, footsteps: 0.25 };
const FOOTSTEP_MS = 320;
const MUSIC_TICK_MS = 100;
const MUSIC_LOOKAHEAD = 0.3;

class AudioManager {
  private g: Graph | null = null;
  private vol = { music: 0.5, sfx: 0.8, muted: false };
  private lastSfx: Partial<Record<SfxName, number>> = {};
  private loops = new Map<LoopName, Loop>();
  /** Loops requested before unlock; started as soon as the context exists. */
  private pendingLoops = new Map<LoopName, number>();
  /** The mood that should be playing (may be set before unlock). */
  private mood: MusicMood | null = null;
  private track: Track | null = null;

  constructor() {
    this.load();
    try {
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
      const onGesture = (): void => {
        this.unlock();
        if (this.g?.ctx.state !== 'running') return; // try again on the next gesture
        window.removeEventListener('keydown', onGesture);
        window.removeEventListener('pointerdown', onGesture);
      };
      window.addEventListener('keydown', onGesture);
      window.addEventListener('pointerdown', onGesture);
    } catch {
      /* never throw */
    }
  }

  /** Creates (once) and resumes the AudioContext. Call from a user gesture. */
  unlock(): void {
    try {
      if (typeof window === 'undefined') return;
      if (!this.g) {
        const w = window as unknown as {
          AudioContext?: typeof AudioContext;
          webkitAudioContext?: typeof AudioContext;
        };
        const Ctor = w.AudioContext ?? w.webkitAudioContext;
        if (!Ctor) return;
        const ctx = new Ctor();
        const master = ctx.createGain();
        const music = ctx.createGain();
        const sfx = ctx.createGain();
        master.gain.value = this.vol.muted ? 0 : 1;
        music.gain.value = this.vol.music;
        sfx.gain.value = this.vol.sfx;
        music.connect(master);
        sfx.connect(master);
        master.connect(ctx.destination);
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        this.g = { ctx, master, music, sfx, noise: buf };
        if (this.mood) this.crossfade(0.4);
        const pending = [...this.pendingLoops];
        this.pendingLoops.clear();
        for (const [name, volume] of pending) this.startLoop(name, volume);
      }
      if (this.g.ctx.state === 'suspended') void this.g.ctx.resume().catch(() => undefined);
    } catch {
      /* never throw */
    }
  }

  /** pitch is a playback multiplier (1 = normal). volume 0..1 multiplies the default. */
  sfx(name: SfxName, opts?: { pitch?: number; volume?: number }): void {
    try {
      const g = this.g;
      const recipe = SFX[name];
      if (!g || !recipe || g.ctx.state !== 'running' || this.vol.muted) return;
      const { ctx, sfx: dest, noise: buf } = g;
      const now = ctx.currentTime;
      const last = this.lastSfx[name];
      if (last !== undefined && now - last < SFX_MIN_GAP) return;
      const volume = clamp01(opts?.volume ?? 1);
      if (volume <= 0) return;
      const rawPitch = opts?.pitch ?? 1;
      const pitch = Number.isFinite(rawPitch) ? Math.min(4, Math.max(0.25, rawPitch)) : 1;
      this.lastSfx[name] = now;
      const t0 = now + 0.005;
      const kit: Kit = {
        t: (type, f, dur, gain, at = 0, x) => {
          tone(ctx, dest, t0 + at, type, scale(f, pitch), dur, gain * volume, x);
          return kit;
        },
        n: (dur, gain, at = 0, filt, attack, hold) => {
          const shifted: Filt | undefined = filt && [filt[0], scale(filt[1], pitch), filt[2]];
          noise(ctx, dest, buf, t0 + at, dur, gain * volume, shifted, attack, hold);
          return kit;
        },
        s: (type, freqs, gap, dur, gain, at = 0) => {
          freqs.forEach((f, i) => kit.t(type, f, dur, gain, at + i * gap));
          return kit;
        },
      };
      recipe(kit);
    } catch {
      /* never throw */
    }
  }

  startLoop(name: LoopName, volume = 1): void {
    try {
      if (!(name in LOOP_BASE)) return;
      if (this.loops.has(name)) return;
      const g = this.g;
      if (!g) {
        if (!this.pendingLoops.has(name)) this.pendingLoops.set(name, volume);
        return;
      }
      const { ctx } = g;
      const now = ctx.currentTime;
      const base = LOOP_BASE[name];
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(base * clamp01(volume), now + 0.08);
      gain.connect(g.sfx);
      const loop: Loop = { gain, base, nodes: [] };
      const osc = (type: OscillatorType, freq: number): OscillatorNode => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        o.start(now);
        loop.nodes.push(o);
        return o;
      };
      if (name === 'engine') {
        // Buzzy low saws through a lowpass, chopped by a tremolo LFO (propeller).
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1100;
        const trem = ctx.createGain();
        trem.gain.value = 0.7;
        const depth = ctx.createGain();
        depth.gain.value = 0.3;
        osc('sine', 9).connect(depth).connect(trem.gain);
        for (const f of [90, 90.8, 135]) osc('sawtooth', f).connect(lp);
        lp.connect(trem).connect(gain);
      } else if (name === 'wind') {
        // Looping noise through a bandpass whose cutoff drifts on a slow LFO.
        const src = ctx.createBufferSource();
        src.buffer = g.noise;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 520;
        bp.Q.value = 0.9;
        const depth = ctx.createGain();
        depth.gain.value = 280;
        osc('sine', 0.17).connect(depth).connect(bp.frequency);
        src.connect(bp).connect(gain);
        src.start(now);
        loop.nodes.push(src);
      } else {
        // Heavy thuds on a timer; skipped while the context is not running so they never pile up.
        const thud = (): void => {
          try {
            if (ctx.state !== 'running') return;
            const t = ctx.currentTime + 0.01;
            tone(ctx, gain, t, 'sine', [95, 40], 0.16, 1);
            noise(ctx, gain, g.noise, t, 0.07, 0.5, ['lowpass', 260]);
          } catch {
            /* never throw */
          }
        };
        thud();
        loop.timer = setInterval(thud, FOOTSTEP_MS);
      }
      this.loops.set(name, loop);
    } catch {
      /* never throw */
    }
  }

  setLoopVolume(name: LoopName, volume: number): void {
    try {
      if (this.pendingLoops.has(name)) this.pendingLoops.set(name, volume);
      const loop = this.loops.get(name);
      if (!loop || !this.g) return;
      const p = loop.gain.gain;
      const now = this.g.ctx.currentTime;
      p.cancelScheduledValues(now); // drop the start-up ramp so it cannot override this change
      p.setValueAtTime(p.value, now);
      p.setTargetAtTime(loop.base * clamp01(volume), now, 0.05);
    } catch {
      /* never throw */
    }
  }

  stopLoop(name: LoopName, fadeMs = 120): void {
    try {
      this.pendingLoops.delete(name);
      const loop = this.loops.get(name);
      if (!loop) return;
      this.loops.delete(name);
      if (loop.timer !== undefined) clearInterval(loop.timer);
      const fade = Math.max(0.01, (Number.isFinite(fadeMs) ? fadeMs : 120) / 1000);
      const now = this.g ? this.g.ctx.currentTime : 0;
      this.fadeOut(loop.gain, now, fade);
      for (const n of loop.nodes) {
        try {
          n.stop(now + fade + 0.05);
        } catch {
          /* already stopped */
        }
      }
      this.disconnectLater(loop.gain, fade);
    } catch {
      /* never throw */
    }
  }

  stopAllLoops(): void {
    try {
      this.pendingLoops.clear();
      for (const name of [...this.loops.keys()]) this.stopLoop(name);
    } catch {
      /* never throw */
    }
  }

  /** Crossfades smoothly (default 1200 ms) to another generated music loop; null fades music out. Calling with the current mood is a no-op. */
  setMusic(mood: MusicMood | null, fadeMs = 1200): void {
    try {
      const next = mood !== null && mood in SONGS ? mood : null;
      if (next === this.mood) return;
      this.mood = next;
      if (!this.g) return; // picked up by unlock()
      this.crossfade(Math.max(0.01, (Number.isFinite(fadeMs) ? fadeMs : 1200) / 1000));
    } catch {
      /* never throw */
    }
  }

  get musicVolume(): number {
    return this.vol.music;
  }
  set musicVolume(v: number) {
    this.vol.music = clamp01(v);
    this.commit();
  }

  get sfxVolume(): number {
    return this.vol.sfx;
  }
  set sfxVolume(v: number) {
    this.vol.sfx = clamp01(v);
    this.commit();
  }

  get muted(): boolean {
    return this.vol.muted;
  }
  set muted(v: boolean) {
    this.vol.muted = !!v;
    this.commit();
  }

  // -- internals -------------------------------------------------------------

  /** Fades out the current track (it keeps being scheduled until silent) and fades in `this.mood`. */
  private crossfade(fade: number): void {
    const g = this.g;
    if (!g) return;
    const { ctx } = g;
    const now = ctx.currentTime;
    const old = this.track;
    this.track = null;
    if (old) {
      this.fadeOut(old.gain, now, fade);
      setTimeout(
        () => {
          if (old.timer !== undefined) clearInterval(old.timer);
        },
        fade * 1000 + 60,
      );
      this.disconnectLater(old.gain, fade);
    }
    if (!this.mood) return;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + fade);
    gain.connect(g.music);
    const track: Track = { song: SONGS[this.mood], gain, step: 0, next: now + 0.06 };
    track.timer = setInterval(() => this.pump(track), MUSIC_TICK_MS);
    this.track = track;
    this.pump(track);
  }

  /** Lookahead scheduler: queues every step that starts within the next MUSIC_LOOKAHEAD seconds. */
  private pump(track: Track): void {
    try {
      const g = this.g;
      if (!g) return;
      const { ctx } = g;
      const now = ctx.currentTime;
      const s = track.song;
      if (track.next < now - 0.2) track.next = now + 0.05; // timer was throttled (background tab)
      while (track.next < now + MUSIC_LOOKAHEAD) {
        const mel = s.mel[track.step % s.mel.length];
        const bass = s.bass[track.step % s.bass.length];
        const x: ToneX = { attack: s.attack, hold: s.hold };
        if (mel)
          tone(
            ctx,
            track.gain,
            track.next,
            s.melType,
            mel.f,
            mel.len * s.step * s.legato,
            s.melGain,
            { ...x, detune: s.detune },
          );
        if (bass)
          tone(
            ctx,
            track.gain,
            track.next,
            s.bassType,
            bass.f,
            bass.len * s.step * s.legato,
            s.bassGain,
            { ...x, detune: -s.detune * 0.6 },
          );
        track.step = (track.step + 1) % s.mel.length;
        track.next += s.step;
      }
    } catch {
      /* never throw */
    }
  }

  private fadeOut(node: GainNode, now: number, fade: number): void {
    const p = node.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.linearRampToValueAtTime(0, now + fade);
  }

  private disconnectLater(node: AudioNode, fade: number): void {
    setTimeout(
      () => {
        try {
          node.disconnect();
        } catch {
          /* already gone */
        }
      },
      fade * 1000 + 250,
    );
  }

  /** Persists the volume settings and pushes them onto the gain buses. */
  private commit(): void {
    try {
      if (typeof window !== 'undefined')
        window.localStorage.setItem(STORE_KEY, JSON.stringify(this.vol));
    } catch {
      /* storage unavailable */
    }
    try {
      const g = this.g;
      if (!g) return;
      const t = g.ctx.currentTime;
      g.master.gain.setTargetAtTime(this.vol.muted ? 0 : 1, t, 0.02);
      g.music.gain.setTargetAtTime(this.vol.music, t, 0.02);
      g.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.02);
    } catch {
      /* never throw */
    }
  }

  private load(): void {
    try {
      if (typeof window === 'undefined') return;
      const raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<{
        music: unknown;
        sfx: unknown;
        muted: unknown;
      }> | null;
      if (!saved || typeof saved !== 'object') return;
      if (typeof saved.music === 'number') this.vol.music = clamp01(saved.music);
      if (typeof saved.sfx === 'number') this.vol.sfx = clamp01(saved.sfx);
      if (typeof saved.muted === 'boolean') this.vol.muted = saved.muted;
    } catch {
      /* storage unavailable or corrupt */
    }
  }
}

export const audio: AudioManager = new AudioManager();
