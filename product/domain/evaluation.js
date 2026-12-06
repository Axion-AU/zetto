// Japanese speech evaluation. Pure string rules with no DOM, storage or clock.
// Kept separate from scheduling so a recogniser's output can be judged in a
// unit test without building a learning state.

// A recogniser can write the same Japanese in kanji, kana or katakana, and it
// can drop a particle. These forms are folded together before comparison so a
// correct answer is not marked wrong for a spelling difference. A *different*
// word is not folded: 水 and 茶 must stay different.
const KANJI_READINGS = Object.freeze({
  新: 'しん', 幹: 'かん', 線: 'せん', 番: 'ばん',
  大: 'だい', 丈: 'じょう', 夫: 'ぶ',
  勉: 'べん', 強: 'きょう', 日: 'に', 本: 'ほん', 語: 'ご',
  切: 'き', 符: 'ぷ', 東: 'とう', 京: 'きょう', 行: 'い',
  電: 'でん', 車: 'しゃ', 渋: 'しぶ', 谷: 'や', 止: 'と',
  道: 'みち', 迷: 'まよ', 助: 'たす', 英: 'えい',
  何: 'なん', 水: 'みず', 払: 'はら', 袋: 'ふくろ',
  私: 'わたし', 来: 'き', 人: 'じん', 少: 'すこ', 話: 'はな',
  度: 'ど', 名: 'な', 前: 'まえ', 駅: 'えき', 買: 'か',
});

const PARTICLES = /[をはが]/g;

export function normalizeSpeech(value) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u30a1-\u30f6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .toLowerCase()
    .replace(/[\s。、．・！？!?.,'"’“”〜~ー]/g, '');
}

function readingForm(value) {
  return String(value || '').replace(/[\u4e00-\u9fff]/g, (char) => KANJI_READINGS[char] || char);
}

function withoutParticles(value) {
  return String(value || '').replace(PARTICLES, '');
}

function acceptableForms(phrase) {
  const forms = [];
  for (const raw of [phrase.kana, phrase.romaji]) {
    const text = normalizeSpeech(raw);
    if (text) forms.push({ text, key: withoutParticles(readingForm(text)) });
  }
  return forms;
}

function near(left, right, min) {
  if (!left || !right) return false;
  if (left === right) return true;
  const short = Math.min(left.length, right.length);
  return short >= min && (left.includes(right) || right.includes(left));
}

// The ways a recogniser can write the same content: as heard, with kanji read
// as kana, and with particles dropped. A content unit is only satisfied when
// the whole unit appears, so a short tail cannot stand in for a missing word.
function contentForms(value) {
  const text = normalizeSpeech(value);
  if (!text) return [];
  const reading = readingForm(text);
  return [...new Set([text, reading, withoutParticles(reading)])];
}

function containsContent(heardForms, form) {
  return heardForms.some((heard) => near(heard, form, form.length));
}

// Returns match, mismatch or unavailable. A match needs either the whole phrase
// on one surface (kana or romaji) or every chunk of its distinguishing content.
// On a mismatch it names the chunks that were absent.
export function checkTranscript(transcript, phrase) {
  const heard = normalizeSpeech(transcript);
  const expected = phrase ? phrase.kana : '';
  if (!heard || !phrase) return { status: 'unavailable', heard, expected, missing: [] };

  const heardForms = contentForms(heard);
  const wholeForms = acceptableForms(phrase).flatMap((form) => contentForms(form.text));
  const whole = wholeForms.some((form) => heardForms.includes(form));

  const chunks = phrase.chunks || [];
  const missing = [];
  for (const chunk of chunks) {
    const forms = contentForms(chunk);
    if (!forms.some((form) => containsContent(heardForms, form))) missing.push(chunk);
  }

  if (whole || (chunks.length > 0 && missing.length === 0)) {
    return { status: 'match', heard, expected, missing: [] };
  }
  return { status: 'mismatch', heard, expected, missing };
}
