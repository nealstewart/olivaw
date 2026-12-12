/**
 * ARPAbet phoneme acoustic table + English Grapheme-to-Phoneme (G2P) converter.
 * Designed for single-cycle wavetable speech synthesis on Elektron Digitakt II.
 */

export const PHONEMES = {
  // Pause / silence
  _:  { f: [300, 1200, 2500, 3500], b: [200, 300, 400, 500], voiced: 0.0, noise: 0.0,  noiseFreq: 2000, amp: 0.02, dur: 0.45, cat: 'pause', ex: 'pause / gap' },

  // Monophthong vowels
  IY: { f: [270, 2290, 3010, 3500], b: [60,  90,  150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 3200, amp: 1.00, dur: 1.35, cat: 'vowel', ex: 'bEEt' },
  IH: { f: [390, 1990, 2550, 3400], b: [65,  95,  150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 3000, amp: 0.96, dur: 1.05, cat: 'vowel', ex: 'bIt' },
  EH: { f: [530, 1840, 2480, 3400], b: [70,  100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2800, amp: 1.00, dur: 1.15, cat: 'vowel', ex: 'bEt' },
  AE: { f: [660, 1720, 2410, 3350], b: [75,  110, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2600, amp: 1.00, dur: 1.25, cat: 'vowel', ex: 'bAt' },
  AA: { f: [730, 1090, 2440, 3300], b: [80,  100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2400, amp: 1.00, dur: 1.30, cat: 'vowel', ex: 'bOt / fAther' },
  AO: { f: [570, 840,  2410, 3300], b: [75,  95,  150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2400, amp: 1.00, dur: 1.30, cat: 'vowel', ex: 'bOUght' },
  UH: { f: [440, 1020, 2240, 3300], b: [70,  100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2400, amp: 0.95, dur: 1.05, cat: 'vowel', ex: 'bOOk' },
  UW: { f: [300, 870,  2240, 3300], b: [60,  85,  140, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2200, amp: 0.95, dur: 1.35, cat: 'vowel', ex: 'bOOt' },
  AH: { f: [640, 1190, 2390, 3350], b: [75,  100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2500, amp: 0.96, dur: 1.00, cat: 'vowel', ex: 'bUt / schwa' },
  ER: { f: [490, 1350, 1690, 3200], b: [70,  100, 130, 200], voiced: 1.0, noise: 0.03, noiseFreq: 2200, amp: 0.96, dur: 1.25, cat: 'vowel', ex: 'bIRd' },

  // Diphthongs (glide from f -> f2)
  EY: { f: [530, 1840, 2480, 3400], f2: [280, 2260, 2980, 3500], b: [70, 95, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 3000, amp: 1.00, dur: 1.55, cat: 'vowel', ex: 'bAIt / sAY' },
  AY: { f: [730, 1120, 2440, 3350], f2: [380, 2020, 2600, 3400], b: [75, 100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2800, amp: 1.00, dur: 1.60, cat: 'vowel', ex: 'bIte / tIme' },
  OW: { f: [560, 880,  2400, 3300], f2: [310, 780,  2240, 3300], b: [70, 90, 145, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2300, amp: 1.00, dur: 1.55, cat: 'vowel', ex: 'bOAt / gO' },
  AW: { f: [680, 1550, 2420, 3350], f2: [410, 920,  2240, 3300], b: [75, 100, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2500, amp: 1.00, dur: 1.55, cat: 'vowel', ex: 'nOW / sOUnd' },
  OY: { f: [550, 840,  2400, 3300], f2: [360, 2060, 2650, 3400], b: [75, 95, 150, 200], voiced: 1.0, noise: 0.02, noiseFreq: 2800, amp: 1.00, dur: 1.60, cat: 'vowel', ex: 'vOIce / bOY' },

  // Liquids & glides
  L:  { f: [360, 1050, 2650, 3400], b: [70,  110, 160, 220], voiced: 0.92, noise: 0.03, noiseFreq: 2800, amp: 0.80, dur: 0.75, cat: 'liquid', ex: 'Light' },
  R:  { f: [420, 1300, 1650, 3150], b: [75,  110, 130, 220], voiced: 0.92, noise: 0.04, noiseFreq: 2000, amp: 0.82, dur: 0.75, cat: 'liquid', ex: 'Robot' },
  W:  { f: [290, 680,  2220, 3250], b: [65,  85,  150, 220], voiced: 0.95, noise: 0.02, noiseFreq: 2000, amp: 0.82, dur: 0.80, cat: 'liquid', ex: 'Wave' },
  Y:  { f: [270, 2250, 3000, 3550], b: [65,  90,  150, 220], voiced: 0.95, noise: 0.02, noiseFreq: 3200, amp: 0.84, dur: 0.75, cat: 'liquid', ex: 'Yes' },

  // Nasals
  M:  { f: [260, 950,  2150, 3200], b: [80,  180, 240, 300], voiced: 0.88, noise: 0.01, noiseFreq: 1800, amp: 0.68, dur: 0.80, cat: 'nasal', ex: 'Machine' },
  N:  { f: [260, 1450, 2350, 3250], b: [80,  180, 240, 300], voiced: 0.88, noise: 0.02, noiseFreq: 2200, amp: 0.68, dur: 0.75, cat: 'nasal', ex: 'No' },
  NG: { f: [260, 1950, 2600, 3300], b: [80,  200, 250, 300], voiced: 0.86, noise: 0.02, noiseFreq: 2500, amp: 0.65, dur: 0.80, cat: 'nasal', ex: 'siNG' },

  // Unvoiced fricatives
  HH: { f: [500, 1500, 2500, 3500], b: [140, 220, 280, 350], voiced: 0.15, noise: 0.75, noiseFreq: 2200, amp: 0.55, dur: 0.65, cat: 'fricative', ex: 'Hello' },
  F:  { f: [350, 1250, 2450, 3500], b: [150, 250, 350, 400], voiced: 0.06, noise: 0.88, noiseFreq: 4200, amp: 0.52, dur: 0.75, cat: 'fricative', ex: 'Filter' },
  TH: { f: [350, 1450, 2550, 3600], b: [150, 250, 350, 400], voiced: 0.06, noise: 0.85, noiseFreq: 4800, amp: 0.48, dur: 0.70, cat: 'fricative', ex: 'THree' },
  S:  { f: [350, 1650, 2700, 4200], b: [140, 220, 300, 400], voiced: 0.04, noise: 1.00, noiseFreq: 6400, amp: 0.68, dur: 0.85, cat: 'fricative', ex: 'Synth' },
  SH: { f: [350, 1850, 2600, 3500], b: [140, 200, 280, 350], voiced: 0.05, noise: 1.00, noiseFreq: 3600, amp: 0.70, dur: 0.85, cat: 'fricative', ex: 'SHift' },

  // Voiced fricatives
  V:  { f: [260, 1150, 2300, 3400], b: [100, 180, 260, 320], voiced: 0.60, noise: 0.55, noiseFreq: 3800, amp: 0.65, dur: 0.75, cat: 'fricative', ex: 'Voice' },
  DH: { f: [260, 1400, 2450, 3400], b: [100, 180, 260, 320], voiced: 0.62, noise: 0.48, noiseFreq: 4200, amp: 0.62, dur: 0.65, cat: 'fricative', ex: 'THis / THe' },
  Z:  { f: [260, 1600, 2650, 4100], b: [100, 180, 260, 320], voiced: 0.58, noise: 0.80, noiseFreq: 6000, amp: 0.74, dur: 0.80, cat: 'fricative', ex: 'Zero' },
  ZH: { f: [260, 1800, 2550, 3500], b: [100, 180, 250, 320], voiced: 0.58, noise: 0.78, noiseFreq: 3500, amp: 0.72, dur: 0.80, cat: 'fricative', ex: 'viSion' },

  // Plosives (modeled with brief closure + burst in DSP)
  P:  { f: [240, 820,  2100, 3200], b: [120, 200, 280, 350], voiced: 0.05, noise: 0.85, noiseFreq: 1800, amp: 0.55, dur: 0.55, cat: 'plosive', closure: 0.55, ex: 'Pulse' },
  T:  { f: [250, 1750, 2700, 3800], b: [120, 200, 280, 350], voiced: 0.05, noise: 0.95, noiseFreq: 4600, amp: 0.62, dur: 0.55, cat: 'plosive', closure: 0.55, ex: 'Techno' },
  K:  { f: [250, 1450, 2350, 3400], b: [120, 200, 280, 350], voiced: 0.05, noise: 0.90, noiseFreq: 2800, amp: 0.60, dur: 0.55, cat: 'plosive', closure: 0.55, ex: 'Kick' },
  B:  { f: [220, 800,  2100, 3200], b: [95,  170, 240, 300], voiced: 0.55, noise: 0.45, noiseFreq: 1600, amp: 0.68, dur: 0.55, cat: 'plosive', closure: 0.45, ex: 'Bass' },
  D:  { f: [220, 1700, 2600, 3500], b: [95,  170, 240, 300], voiced: 0.55, noise: 0.52, noiseFreq: 3800, amp: 0.70, dur: 0.55, cat: 'plosive', closure: 0.45, ex: 'Digitakt' },
  G:  { f: [220, 1450, 2300, 3300], b: [95,  170, 240, 300], voiced: 0.55, noise: 0.48, noiseFreq: 2500, amp: 0.68, dur: 0.55, cat: 'plosive', closure: 0.45, ex: 'Go' },

  // Affricates
  CH: { f: [280, 1850, 2600, 3600], b: [130, 200, 280, 350], voiced: 0.05, noise: 0.98, noiseFreq: 3900, amp: 0.68, dur: 0.75, cat: 'plosive', closure: 0.35, ex: 'CHeck' },
  JH: { f: [240, 1800, 2550, 3500], b: [100, 180, 250, 320], voiced: 0.55, noise: 0.75, noiseFreq: 3500, amp: 0.72, dur: 0.75, cat: 'plosive', closure: 0.35, ex: 'diGit / Jam' },
};

// High-frequency English & electronic-music dictionary for crisp pronunciation
const DICTIONARY = {
  robot: 'R OW B AA T',
  robots: 'R OW B AA T S',
  voice: 'V OY S',
  voices: 'V OY S IH Z',
  digitakt: 'D IH JH IH T AE K T',
  elektron: 'IH L EH K T R AA N',
  hello: 'HH EH L OW',
  world: 'W ER L D',
  techno: 'T EH K N OW',
  acid: 'AE S IH D',
  bass: 'B EY S',
  synth: 'S IH N TH',
  synthesizer: 'S IH N TH AH S AY Z ER',
  wavetable: 'W EY V T EY B AH L',
  machine: 'M AH SH IY N',
  machines: 'M AH SH IY N Z',
  future: 'F Y UW CH ER',
  system: 'S IH S T AH M',
  computer: 'K AH M P Y UW T ER',
  human: 'HH Y UW M AH N',
  music: 'M Y UW Z IH K',
  rhythm: 'R IH DH AH M',
  beat: 'B IY T',
  beats: 'B IY T S',
  sound: 'S AW N D',
  sounds: 'S AW N D Z',
  audio: 'AO D IY OW',
  signal: 'S IH G N AH L',
  frequency: 'F R IY K W AH N S IY',
  vocal: 'V OW K AH L',
  speak: 'S P IY K',
  speech: 'S P IY CH',
  talk: 'T AO K',
  talking: 'T AO K IH NG',
  say: 'S EY',
  yes: 'Y EH S',
  no: 'N OW',
  stop: 'S T AA P',
  go: 'G OW',
  check: 'CH EH K',
  test: 'T EH S T',
  testing: 'T EH S T IH NG',
  zero: 'Z IY R OW',
  one: 'W AH N',
  two: 'T UW',
  three: 'TH R IY',
  four: 'F AO R',
  five: 'F AY V',
  six: 'S IH K S',
  seven: 'S EH V AH N',
  eight: 'EY T',
  nine: 'N AY N',
  ten: 'T EH N',
  i: 'AY',
  am: 'AE M',
  a: 'AH',
  an: 'AE N',
  the: 'DH AH',
  is: 'IH Z',
  are: 'AA R',
  was: 'W AH Z',
  be: 'B IY',
  you: 'Y UW',
  your: 'Y AO R',
  we: 'W IY',
  they: 'DH EY',
  it: 'IH T',
  this: 'DH IH S',
  that: 'DH AE T',
  to: 'T UW',
  of: 'AH V',
  in: 'IH N',
  on: 'AA N',
  at: 'AE T',
  for: 'F AO R',
  from: 'F R AH M',
  with: 'W IH DH',
  my: 'M AY',
  me: 'M IY',
  all: 'AO L',
  now: 'N AW',
  here: 'HH IY R',
  there: 'DH EH R',
  where: 'W EH R',
  what: 'W AH T',
  who: 'HH UW',
  why: 'W AY',
  how: 'HH AW',
  can: 'K AE N',
  will: 'W IH L',
  not: 'N AA T',
  do: 'D UW',
  dont: 'D OW N T',
  time: 'T AY M',
  space: 'S P EY S',
  dream: 'D R IY M',
  love: 'L AH V',
  power: 'P AW ER',
  energy: 'EH N ER JH IY',
  control: 'K AH N T R OW L',
  electric: 'IH L EH K T R IH K',
  electronic: 'IH L EH K T R AA N IH K',
  automatic: 'AO T AH M AE T IH K',
  cyber: 'S AY B ER',
  matrix: 'M EY T R IH K S',
  data: 'D EY T AH',
  digital: 'D IH JH IH T AH L',
  analog: 'AE N AH L AO G',
  filter: 'F IH L T ER',
  oscillator: 'AA S AH L EY T ER',
  delay: 'D IH L EY',
  reverb: 'R IY V ER B',
  distortion: 'D IH S T AO R SH AH N',
  groove: 'G R UW V',
  dance: 'D AE N S',
  move: 'M UW V',
  feel: 'F IY L',
  listen: 'L IH S AH N',
  night: 'N AY T',
  light: 'L AY T',
  dark: 'D AA R K',
  fire: 'F AY ER',
  water: 'W AO T ER',
  earth: 'ER TH',
  air: 'EH R',
  high: 'HH AY',
  low: 'L OW',
  fast: 'F AE S T',
  slow: 'S L OW',
  up: 'AH P',
  down: 'D AW N',
  left: 'L EH F T',
  right: 'R AY T',
  more: 'M AO R',
  less: 'L EH S',
  good: 'G UH D',
  bad: 'B AE D',
  new: 'N UW',
  old: 'OW L D',
  real: 'R IY L',
  fake: 'F EY K',
  wave: 'W EY V',
  table: 'T EY B AH L',
  sequence: 'S IY K W AH N S',
  sequencer: 'S IY K W AH N S ER',
  sample: 'S AE M P AH L',
  sampler: 'S AE M P L ER',
  loop: 'L UW P',
  kick: 'K IH K',
  snare: 'S N EH R',
  hat: 'HH AE T',
  acidic: 'AH S IH D IH K',
  welcome: 'W EH L K AH M',
  goodbye: 'G UH D B AY',
  bye: 'B AY',
  hey: 'HH EY',
  yo: 'Y OW',
  yeah: 'Y AE',
  ok: 'OW K EY',
  okay: 'OW K EY',
  please: 'P L IY Z',
  thanks: 'TH AE NG K S',
  warning: 'W AO R N IH NG',
  danger: 'D EY N JH ER',
  alert: 'AH L ER T',
  ready: 'R EH D IY',
  activate: 'AE K T AH V EY T',
  override: 'OW V ER R AY D',
  transmit: 'T R AE N Z M IH T',
  transmission: 'T R AE N Z M IH SH AH N',
  destroy: 'D IH S T R OY',
  create: 'K R IY EY T',
  infinite: 'IH N F AH N IH T',
  echo: 'EH K OW',
  pulse: 'P AH L S',
  laser: 'L EY Z ER',
  alien: 'EY L IY AH N',
  galaxy: 'G AE L AH K S IY',
  cosmic: 'K AA Z M IH K',
  void: 'V OY D',
  ghost: 'G OW S T',
  neon: 'N IY AA N',
};

const DIGITS = {
  '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four',
  '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine',
};

const VOWEL_LETTERS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

/**
 * Fallback English letter-to-sound rules for words not in DICTIONARY.
 */
function wordToPhonemesRule(rawWord) {
  const w = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return [];
  if (DICTIONARY[w]) return DICTIONARY[w].split(' ');

  const out = [];
  let i = 0;
  const len = w.length;

  // Check if word ends with silent 'e' (e.g., "make", "code", "tube")
  const hasSilentE = len >= 3 && w[len - 1] === 'e' && !VOWEL_LETTERS.has(w[len - 2]) && w[len - 2] !== 'l';

  while (i < len) {
    const rest = w.slice(i);
    const ch = w[i];
    const next = w[i + 1] || '';
    const next2 = w[i + 2] || '';

    // Skip final silent 'e'
    if (i === len - 1 && ch === 'e' && hasSilentE) {
      i += 1;
      continue;
    }

    // Multi-letter suffixes & clusters
    if (rest.startsWith('tion')) { out.push('SH', 'AH', 'N'); i += 4; continue; }
    if (rest.startsWith('sion')) { out.push('ZH', 'AH', 'N'); i += 4; continue; }
    if (rest.startsWith('eigh')) { out.push('EY'); i += 4; continue; }
    if (rest.startsWith('ough')) { out.push('AO'); i += 4; continue; }
    if (rest.startsWith('igh'))  { out.push('AY'); i += 3; continue; }
    if (rest.startsWith('tch'))  { out.push('CH'); i += 3; continue; }
    if (rest.startsWith('dge'))  { out.push('JH'); i += 3; continue; }
    if (rest.startsWith('ing') && i + 3 === len) { out.push('IH', 'NG'); i += 3; continue; }

    // Consonant digraphs
    if (rest.startsWith('ch')) { out.push('CH'); i += 2; continue; }
    if (rest.startsWith('sh')) { out.push('SH'); i += 2; continue; }
    if (rest.startsWith('th')) { out.push(i === 0 && len <= 4 ? 'DH' : 'TH'); i += 2; continue; }
    if (rest.startsWith('ph')) { out.push('F');  i += 2; continue; }
    if (rest.startsWith('wh')) { out.push('W');  i += 2; continue; }
    if (rest.startsWith('ng')) { out.push('NG'); i += 2; continue; }
    if (rest.startsWith('ck')) { out.push('K');  i += 2; continue; }
    if (rest.startsWith('qu')) { out.push('K', 'W'); i += 2; continue; }
    if (rest.startsWith('kn') && i === 0) { out.push('N'); i += 2; continue; }
    if (rest.startsWith('wr') && i === 0) { out.push('R'); i += 2; continue; }

    // Vowel digraphs & r-controlled vowels
    if (rest.startsWith('ee')) { out.push('IY'); i += 2; continue; }
    if (rest.startsWith('ea')) { out.push('IY'); i += 2; continue; }
    if (rest.startsWith('oo')) { out.push('UW'); i += 2; continue; }
    if (rest.startsWith('ai') || rest.startsWith('ay')) { out.push('EY'); i += 2; continue; }
    if (rest.startsWith('oi') || rest.startsWith('oy')) { out.push('OY'); i += 2; continue; }
    if (rest.startsWith('ou')) { out.push('AW'); i += 2; continue; }
    if (rest.startsWith('ow')) { out.push(i + 2 === len ? 'OW' : 'AW'); i += 2; continue; }
    if (rest.startsWith('au') || rest.startsWith('aw')) { out.push('AO'); i += 2; continue; }
    if (rest.startsWith('oa')) { out.push('OW'); i += 2; continue; }
    if (rest.startsWith('ie')) { out.push('IY'); i += 2; continue; }
    if (rest.startsWith('ei')) { out.push('EY'); i += 2; continue; }
    if (rest.startsWith('eu') || rest.startsWith('ew')) { out.push('UW'); i += 2; continue; }

    if (rest.startsWith('ar')) { out.push('AA', 'R'); i += 2; continue; }
    if (rest.startsWith('or')) { out.push('AO', 'R'); i += 2; continue; }
    if (rest.startsWith('er') || rest.startsWith('ir') || rest.startsWith('ur')) { out.push('ER'); i += 2; continue; }

    // Collapse double consonants
    if (!VOWEL_LETTERS.has(ch) && ch === next) {
      i += 1;
      continue;
    }

    // Magic-e long vowel check (V + C + final e)
    const isLongBySilentE = hasSilentE && i === len - 3;

    // Single letters
    switch (ch) {
      case 'a': out.push(isLongBySilentE ? 'EY' : (next === 'l' && next2 === 'l' ? 'AO' : 'AE')); break;
      case 'e': out.push(isLongBySilentE ? 'IY' : (i === len - 1 ? 'IY' : 'EH')); break;
      case 'i': out.push(isLongBySilentE ? 'AY' : 'IH'); break;
      case 'o': out.push(isLongBySilentE || i === len - 1 ? 'OW' : 'AA'); break;
      case 'u': out.push(isLongBySilentE ? 'UW' : 'AH'); break;
      case 'y': out.push(i === 0 ? 'Y' : (len <= 3 ? 'AY' : 'IY')); break;
      case 'b': out.push('B'); break;
      case 'c': out.push((next === 'e' || next === 'i' || next === 'y') ? 'S' : 'K'); break;
      case 'd': out.push('D'); break;
      case 'f': out.push('F'); break;
      case 'g': out.push((next === 'e' || next === 'i' || next === 'y') ? 'JH' : 'G'); break;
      case 'h': out.push('HH'); break;
      case 'j': out.push('JH'); break;
      case 'k': out.push('K'); break;
      case 'l': out.push('L'); break;
      case 'm': out.push('M'); break;
      case 'n': out.push('N'); break;
      case 'p': out.push('P'); break;
      case 'q': out.push('K'); break;
      case 'r': out.push('R'); break;
      case 's': out.push(i > 0 && VOWEL_LETTERS.has(w[i - 1]) && i === len - 1 ? 'Z' : 'S'); break;
      case 't': out.push('T'); break;
      case 'v': out.push('V'); break;
      case 'w': out.push('W'); break;
      case 'x': out.push('K', 'S'); break;
      case 'z': out.push('Z'); break;
      default: break;
    }
    i += 1;
  }

  return out;
}

/**
 * Convert free English text into an array of ARPAbet phoneme symbols.
 */
export function textToPhonemes(text) {
  const cleaned = (text || '')
    .trim()
    .replace(/[0-9]/g, (d) => ` ${DIGITS[d]} `)
    .replace(/['’]/g, '')
    .replace(/[^a-zA-Z\s,.-]/g, ' ');

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const result = [];

  tokens.forEach((tok, idx) => {
    const hasPauseAfter = /[,.]$/.test(tok);
    const word = tok.replace(/[^a-zA-Z]/g, '');
    const ph = wordToPhonemesRule(word);
    if (ph.length) {
      if (result.length > 0 && result[result.length - 1] !== '_') {
        result.push('_');
      }
      result.push(...ph);
      if (hasPauseAfter && idx < tokens.length - 1) {
        result.push('_');
      }
    }
  });

  return result.length ? result : ['AH'];
}

/**
 * Parse a user-edited phoneme string (e.g. "R OW B AA T _ V OY S") into valid symbols.
 */
export function parsePhonemeString(str) {
  const tokens = (str || '').toUpperCase().trim().split(/[\s,]+/).filter(Boolean);
  const valid = tokens.filter((t) => Object.prototype.hasOwnProperty.call(PHONEMES, t));
  return valid.length ? valid : ['AH'];
}

export function formatPhonemeString(phonemes) {
  return phonemes.join(' ');
}
