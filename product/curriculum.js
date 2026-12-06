// Zetto's curriculum is a graph, not a phrase list.
//
// Lexemes are the vocabulary atoms. Grammar entries are the constructions that
// combine them. Competencies are the communicative things a learner can do,
// each expressed by one or more frames. A frame is a reusable sentence pattern
// with slots; filling a slot with a different known lexeme produces a new,
// meaningful utterance. Scenarios place competencies in an unscripted exchange.
//
// The 30 reviewed phrases are preserved exactly as the default instances of
// their frames. They are surface forms of competencies, not the unit of
// progression.

export const lexemes = [
  { id: 'sumimasen', kana: 'すみません', romaji: 'sumimasen', en: 'Excuse me.' },
  { id: 'kore', kana: 'これ', romaji: 'kore', en: 'This one' },
  { id: 'menu', kana: 'メニュー', romaji: 'menyū', en: 'The menu' },
  { id: 'water', kana: 'お水', romaji: 'omizu', en: 'Water' },
  { id: 'tea', kana: 'お茶', romaji: 'ocha', en: 'Tea' },
  { id: 'osusume', kana: 'おすすめ', romaji: 'osusume', en: 'recommendation' },
  { id: 'nan', kana: '何', romaji: 'nan', en: 'what' },
  { id: 'ikura', kana: 'いくら', romaji: 'ikura', en: 'How much' },
  { id: 'oishii', kana: 'おいしい', romaji: 'oishii', en: 'delicious' },
  { id: 'gochisosama', kana: 'ごちそうさま', romaji: 'gochisōsama', en: 'Thank you for the meal' },
  { id: 'card', kana: 'カード', romaji: 'kādo', en: 'card' },
  { id: 'cash', kana: '現金', romaji: 'genkin', en: 'cash' },
  { id: 'fukuro', kana: '袋', romaji: 'fukuro', en: 'bag' },
  { id: 'hajimemashite', kana: 'はじめまして', romaji: 'hajimemashite', en: 'Nice to meet you.' },
  { id: 'yoroshiku', kana: 'よろしく', romaji: 'yoroshiku', en: 'Pleased to meet you.' },
  { id: 'meruborun', kana: 'メルボルン', romaji: 'Meruborun', en: 'Melbourne' },
  { id: 'shidoni', kana: 'シドニー', romaji: 'Shidōnī', en: 'Sydney' },
  { id: 'osaka', kana: '大阪', romaji: 'Ōsaka', en: 'Osaka' },
  { id: 'osutoraria', kana: 'オーストラリア', romaji: 'Ōsutoraria', en: 'Australian' },
  { id: 'nihon', kana: '日本', romaji: 'Nihon', en: 'Japanese' },
  { id: 'amerika', kana: 'アメリカ', romaji: 'Amerika', en: 'American' },
  { id: 'nihongo', kana: '日本語', romaji: 'Nihongo', en: 'Japanese' },
  { id: 'benkyo', kana: '勉強', romaji: 'benkyō', en: 'studying' },
  { id: 'sukoshi', kana: '少し', romaji: 'sukoshi', en: 'a little' },
  { id: 'yukkuri', kana: 'ゆっくり', romaji: 'yukkuri', en: 'slowly' },
  { id: 'moichido', kana: 'もう一度', romaji: 'mō ichido', en: 'once more' },
  { id: 'namae', kana: '名前', romaji: 'namae', en: 'name' },
  { id: 'enjinia', kana: 'エンジニア', romaji: 'enjinia', en: 'an engineer' },
  { id: 'gakusei', kana: '学生', romaji: 'gakusei', en: 'a student' },
  { id: 'sensei', kana: '先生', romaji: 'sensei', en: 'a teacher' },
  { id: 'eki', kana: '駅', romaji: 'eki', en: 'station' },
  { id: 'toire', kana: 'トイレ', romaji: 'toire', en: 'toilet' },
  { id: 'deguchi', kana: '出口', romaji: 'deguchi', en: 'exit' },
  { id: 'kippu', kana: '切符', romaji: 'kippu', en: 'ticket' },
  { id: 'shinkansen', kana: '新幹線', romaji: 'shinkansen', en: 'shinkansen' },
  { id: 'nanbansen', kana: '何番線', romaji: 'nanbansen', en: 'which platform' },
  { id: 'tokyo', kana: '東京', romaji: 'Tōkyō', en: 'Tokyo' },
  { id: 'shibuya', kana: '渋谷', romaji: 'Shibuya', en: 'Shibuya' },
  { id: 'shinjuku', kana: '新宿', romaji: 'Shinjuku', en: 'Shinjuku' },
  { id: 'densha', kana: '電車', romaji: 'densha', en: 'train' },
  { id: 'michi', kana: '道', romaji: 'michi', en: 'lost' },
  { id: 'mayoi', kana: '迷いました', romaji: 'mayoimashita', en: "I'm lost" },
  { id: 'tasukete', kana: '助けて', romaji: 'tasukete', en: 'help' },
  { id: 'eigo', kana: '英語', romaji: 'eigo', en: 'English' },
  { id: 'daijobu', kana: '大丈夫', romaji: 'daijōbu', en: 'okay' },
];

export const lexemeById = new Map(lexemes.map((lexeme) => [lexeme.id, lexeme]));

// Markers are required function words. Soft markers are particles that a
// recogniser may drop; they are hints, not pass/fail gates.
export const grammar = [
  { id: 'request-object', name: 'Request an object', pattern: 'N を ください', markers: ['ください', 'kudasai'], soft: [], explanation: 'object + を + ください = "please give me ..."' },
  { id: 'question', name: 'Ask a question', pattern: '... ですか', markers: ['か', 'ka'], soft: ['は', 'wa'], explanation: 'a falling か at the end turns a statement into a polite question' },
  { id: 'copula', name: 'State what something is', pattern: 'N です', markers: ['です', 'desu'], soft: [], explanation: 'です links a noun to its meaning, politely' },
  { id: 'topic-wa', name: 'Mark the topic', pattern: 'X は', markers: [], soft: ['は', 'wa'], explanation: 'は marks what the sentence is about' },
  { id: 'from-kara', name: 'Say where from', pattern: 'X から', markers: ['から', 'kara'], soft: [], explanation: 'から means "from"' },
  { id: 'want-tai', name: 'Say what you want to do', pattern: 'V たいです', markers: ['たい', 'tai'], soft: [], explanation: '行きたい = "want to go"' },
  { id: 'negative-masen', name: 'Say what you do not need', pattern: 'V ません', markers: ['ません', 'masen'], soft: ['は', 'wa'], explanation: 'いりません = "do not need"' },
  { id: 'location-doko', name: 'Ask where', pattern: 'どこ', markers: ['どこ', 'doko'], soft: [], explanation: 'どこ means "where"' },
  { id: 'onegaishi', name: 'Make a polite request', pattern: 'お願いします', markers: ['お願いします', 'おねがいします', 'onegai shimasu'], soft: [], explanation: 'the polite closer on a request' },
];

export const grammarById = new Map(grammar.map((item) => [item.id, item]));

// Frames. `{id}` placeholders are filled from lexemes. Slots are the parts a
// learner can legitimately change; a pinned slot is the one the English prompt
// asks for, while an open slot is any option the learner already knows.
export const frames = [
  { id: 'f-attention', competency: 'attention', lexemes: ['sumimasen'], slots: {}, grammar: [], kana: '{sumimasen}。', romaji: '{sumimasen}', en: 'Excuse me.', chunks: ['すみません'], instances: [{ id: 'ask-1', assignment: {}, tip: 'Works for a server, a stranger, or a shop assistant. Slightly formal, always safe.' }] },
  { id: 'f-request', competency: 'request', lexemes: [], slots: { obj: ['kore', 'menu', 'water', 'tea'] }, grammar: ['request-object'], kana: '{obj}をください。', romaji: '{obj} o kudasai', en: '{obj}, please.', chunks: ['{obj}を', 'ください'], instances: [
    { id: 'ask-2', assignment: { obj: 'kore' }, tip: 'Point at the thing while you say it. Pointing is normal here.' },
    { id: 'ask-4', assignment: { obj: 'menu' }, tip: 'Use the English loanword. Nobody expects you to know the kanji yet.' },
    { id: 'ask-5', assignment: { obj: 'water' }, tip: 'Usually free and already on the table. Ask anyway if it is empty.' },
  ] },
  { id: 'f-recommend', competency: 'recommend', lexemes: ['osusume', 'nan'], slots: {}, grammar: ['topic-wa', 'question'], kana: '{osusume}は{nan}ですか。', romaji: '{osusume} wa {nan} desu ka', en: 'What do you recommend?', chunks: ['おすすめは', '何ですか'], instances: [{ id: 'ask-3', assignment: {}, tip: 'The single most useful restaurant sentence. It invites a real answer.' }] },
  { id: 'f-price', competency: 'price', lexemes: ['ikura'], slots: {}, grammar: ['question'], kana: '{ikura}ですか。', romaji: '{ikura} desu ka', en: 'How much is it?', chunks: ['いくら', 'ですか'], instances: [{ id: 'ask-6', assignment: {}, tip: 'Three words. You will use it every day of the trip.' }] },
  { id: 'f-compliment', competency: 'compliment', lexemes: ['oishii'], slots: {}, grammar: ['copula'], kana: '{oishii}です。', romaji: '{oishii} desu', en: "It's delicious.", chunks: ['おいしい', 'です'], instances: [{ id: 'ask-7', assignment: {}, tip: 'Say it to the person who made the food. It lands well.' }] },
  { id: 'f-closing', competency: 'closing', lexemes: ['gochisosama'], slots: {}, grammar: [], kana: '{gochisosama}でした。', romaji: '{gochisosama} deshita', en: 'Thank you for the meal.', chunks: ['ごちそうさま', 'でした'], instances: [{ id: 'ask-8', assignment: {}, tip: 'Said when you leave the table or the restaurant. The standard closing.' }] },
  { id: 'f-payment', competency: 'payment', lexemes: [], slots: { method: ['card', 'cash'] }, grammar: ['question'], kana: '{method}で払えますか。', romaji: '{method} de haraemasu ka', en: 'Can I pay by {method}?', chunks: ['{method}で', '払えますか'], instances: [{ id: 'ask-9', assignment: { method: 'card' }, tip: 'Many small places are still cash-only, so ask before you order.' }] },
  { id: 'f-decline', competency: 'decline', lexemes: ['fukuro'], slots: {}, grammar: ['topic-wa', 'negative-masen'], kana: '{fukuro}はいりません。', romaji: '{fukuro} wa irimasen', en: "I don't need a bag.", chunks: ['袋は', 'いりません'], instances: [{ id: 'ask-10', assignment: {}, tip: 'Useful at a convenience store, where a bag costs a few yen.' }] },

  { id: 'f-hajimemashite', competency: 'greet', lexemes: ['hajimemashite'], slots: {}, grammar: [], kana: '{hajimemashite}。', romaji: '{hajimemashite}', en: 'Nice to meet you.', chunks: ['はじめまして'], instances: [{ id: 'intro-1', assignment: {}, tip: 'The first thing you say when you meet someone for the first time.' }] },
  { id: 'f-yoroshiku', competency: 'greet', lexemes: ['yoroshiku'], slots: {}, grammar: ['onegaishi'], kana: '{yoroshiku}お願いします。', romaji: '{yoroshiku} onegai shimasu', en: 'Pleased to meet you.', chunks: ['よろしく', 'お願いします'], instances: [{ id: 'intro-8', assignment: {}, tip: 'The second half of an introduction. Hard to translate, easy to use.' }] },
  { id: 'f-origin', competency: 'origin', lexemes: [], slots: { place: ['meruborun', 'shidoni', 'osaka'] }, grammar: ['topic-wa', 'from-kara'], kana: '私は{place}から来ました。', romaji: 'watashi wa {place} kara kimashita', en: "I'm from {place}.", chunks: ['私は', '{place}から', '来ました'], instances: [{ id: 'intro-2', assignment: { place: 'meruborun' }, tip: 'Swap the city and the sentence still works. から means "from".' }] },
  { id: 'f-nationality', competency: 'nationality', lexemes: [], slots: { country: ['osutoraria', 'nihon', 'amerika'] }, grammar: ['copula'], kana: '{country}人です。', romaji: '{country}-jin desu', en: "I'm {country}.", chunks: ['{country}人', 'です'], instances: [{ id: 'intro-3', assignment: { country: 'osutoraria' }, tip: 'Nationality plus 人 (-jin) is the pattern.' }] },
  { id: 'f-studying', competency: 'studying', lexemes: ['nihongo', 'benkyo'], slots: {}, grammar: [], kana: '{nihongo}を{benkyo}しています。', romaji: '{nihongo} o {benkyo} shite imasu', en: "I'm studying Japanese.", chunks: ['日本語を', '勉強しています'], instances: [{ id: 'intro-4', assignment: {}, tip: 'The honest answer to "your Japanese is good".' }] },
  { id: 'f-level', competency: 'level', lexemes: ['sukoshi'], slots: {}, grammar: [], kana: '{sukoshi}だけ話せます。', romaji: '{sukoshi} dake hanasemasu', en: 'I can speak only a little.', chunks: ['少しだけ', '話せます'], instances: [{ id: 'intro-5', assignment: {}, tip: 'Slightly self-deprecating, which is the polite register here.' }] },
  { id: 'f-slow', competency: 'slow', lexemes: ['yukkuri'], slots: {}, grammar: ['onegaishi'], kana: '{yukkuri}お願いします。', romaji: '{yukkuri} onegai shimasu', en: 'Slowly, please.', chunks: ['ゆっくり', 'お願いします'], instances: [{ id: 'intro-6', assignment: {}, tip: 'Say it before you are lost, not after. It keeps the conversation alive.' }] },
  { id: 'f-repeat', competency: 'repeat', lexemes: ['moichido'], slots: {}, grammar: ['onegaishi'], kana: '{moichido}お願いします。', romaji: '{moichido} onegai shimasu', en: 'Once more, please.', chunks: ['もう一度', 'お願いします'], instances: [{ id: 'intro-7', assignment: {}, tip: 'For when you caught the shape of the sentence but not the words.' }] },
  { id: 'f-ask-name', competency: 'ask-name', lexemes: ['namae', 'nan'], slots: {}, grammar: ['topic-wa', 'question'], kana: '{namae}は{nan}ですか。', romaji: '{namae} wa {nan} desu ka', en: 'What is your name?', chunks: ['名前は', '何ですか'], instances: [{ id: 'intro-9', assignment: {}, tip: 'Direct but polite. Add お (お名前) if you want to be extra careful.' }] },
  { id: 'f-job', competency: 'job', lexemes: [], slots: { job: ['enjinia', 'gakusei', 'sensei'] }, grammar: ['copula'], kana: '私は{job}です。', romaji: 'watashi wa {job} desu', en: "I'm {job}.", chunks: ['私は', '{job}です'], instances: [{ id: 'intro-10', assignment: { job: 'enjinia' }, tip: 'Job plus です. Swap in your own job and keep the shape.' }] },

  { id: 'f-location', competency: 'location', lexemes: [], slots: { place: ['eki', 'toire', 'deguchi'] }, grammar: ['topic-wa', 'location-doko', 'question'], kana: '{place}はどこですか。', romaji: '{place} wa doko desu ka', en: 'Where is the {place}?', chunks: ['{place}は', 'どこですか'], instances: [
    { id: 'around-1', assignment: { place: 'eki' }, tip: 'どこ (doko) means where. Put any place before は and ask again.' },
    { id: 'around-6', assignment: { place: 'toire' }, tip: 'Same shape as the station question. Train stations always have one.' },
  ] },
  { id: 'f-where-buy', competency: 'where-buy', lexemes: ['kippu'], slots: {}, grammar: ['location-doko'], kana: '{kippu}はどこで買えますか。', romaji: '{kippu} wa doko de kaemasu ka', en: 'Where can I buy a ticket?', chunks: ['切符は', 'どこで', '買えますか'], instances: [{ id: 'around-2', assignment: {}, tip: 'で marks where an action happens. The machines usually have an English button.' }] },
  { id: 'f-platform', competency: 'platform', lexemes: ['shinkansen', 'nanbansen'], slots: {}, grammar: ['question'], kana: '{shinkansen}は{nanbansen}ですか。', romaji: '{shinkansen} wa {nanbansen} desu ka', en: 'Which platform is the shinkansen?', chunks: ['新幹線は', '何番線ですか'], instances: [{ id: 'around-3', assignment: {}, tip: '何番線 (nanbansen) is "which numbered platform". Point at your ticket too.' }] },
  { id: 'f-destination', competency: 'destination', lexemes: [], slots: { place: ['tokyo', 'osaka', 'shibuya'] }, grammar: ['want-tai'], kana: '{place}まで行きたいです。', romaji: '{place} made ikitai desu', en: 'I want to go to {place}.', chunks: ['{place}まで', '行きたいです'], instances: [{ id: 'around-4', assignment: { place: 'tokyo' }, tip: 'まで means "as far as". 行きたい is "want to go".' }] },
  { id: 'f-stop', competency: 'stop', lexemes: ['densha'], slots: { place: ['shibuya', 'tokyo', 'shinjuku'] }, grammar: ['question'], kana: 'この{densha}は{place}に止まりますか。', romaji: 'kono densha wa {place} ni tomarimasu ka', en: 'Does this train stop at {place}?', chunks: ['この電車は', '{place}に', '止まりますか'], instances: [{ id: 'around-5', assignment: { place: 'shibuya' }, tip: 'Ask before the doors close. 止まります means "stops".' }] },
  { id: 'f-lost', competency: 'lost', lexemes: ['michi', 'mayoi'], slots: {}, grammar: [], kana: '{michi}に{mayoi}。', romaji: '{michi} ni {mayoi}', en: "I'm lost.", chunks: ['道に', '迷いました'], instances: [{ id: 'around-7', assignment: {}, tip: 'A complete confession. People help faster when you say it plainly.' }] },
  { id: 'f-help', competency: 'help', lexemes: ['tasukete'], slots: {}, grammar: ['request-object'], kana: '{tasukete}ください。', romaji: '{tasukete} kudasai', en: 'Please help me.', chunks: ['助けて', 'ください'], instances: [{ id: 'around-8', assignment: {}, tip: 'Reserve it for genuine trouble. It is strong and direct.' }] },
  { id: 'f-english', competency: 'english', lexemes: ['eigo'], slots: {}, grammar: ['question'], kana: '{eigo}を話せますか。', romaji: '{eigo} o hanasemasu ka', en: 'Do you speak English?', chunks: ['英語を', '話せますか'], instances: [{ id: 'around-9', assignment: {}, tip: 'Ask, then wait. Many people understand more than they will claim.' }] },
  { id: 'f-ok', competency: 'ok', lexemes: ['daijobu'], slots: {}, grammar: ['copula'], kana: '{daijobu}です。', romaji: '{daijobu} desu', en: "I'm okay.", chunks: ['大丈夫', 'です'], instances: [{ id: 'around-10', assignment: {}, tip: 'Also means "no thank you" and "it is fine". Tone does the work.' }] },
];

export const frameById = new Map(frames.map((frame) => [frame.id, frame]));

export const competencies = [
  { id: 'attention', title: 'Get someone’s attention', lesson: 'ask', prereq: [] },
  { id: 'request', title: 'Ask for an item', lesson: 'ask', prereq: ['attention'] },
  { id: 'recommend', title: 'Ask for a recommendation', lesson: 'ask', prereq: ['request'] },
  { id: 'price', title: 'Ask the price', lesson: 'ask', prereq: ['attention'] },
  { id: 'compliment', title: 'Compliment the food', lesson: 'ask', prereq: [] },
  { id: 'closing', title: 'Close a meal', lesson: 'ask', prereq: [] },
  { id: 'payment', title: 'Ask how to pay', lesson: 'ask', prereq: ['request', 'price'] },
  { id: 'decline', title: 'Decline a bag', lesson: 'ask', prereq: ['request'] },
  { id: 'greet', title: 'Greet someone', lesson: 'intro', prereq: [] },
  { id: 'origin', title: 'Say where you are from', lesson: 'intro', prereq: ['greet'] },
  { id: 'nationality', title: 'Say your nationality', lesson: 'intro', prereq: ['greet'] },
  { id: 'studying', title: 'Say you are studying', lesson: 'intro', prereq: ['greet'] },
  { id: 'level', title: 'Say how much you speak', lesson: 'intro', prereq: ['greet'] },
  { id: 'slow', title: 'Ask someone to slow down', lesson: 'intro', prereq: ['greet'] },
  { id: 'repeat', title: 'Ask someone to repeat', lesson: 'intro', prereq: ['slow'] },
  { id: 'ask-name', title: 'Ask a name', lesson: 'intro', prereq: ['greet'] },
  { id: 'job', title: 'Say your job', lesson: 'intro', prereq: ['greet', 'nationality'] },
  { id: 'location', title: 'Ask where a place is', lesson: 'around', prereq: ['attention'] },
  { id: 'where-buy', title: 'Ask where to buy a ticket', lesson: 'around', prereq: ['location'] },
  { id: 'platform', title: 'Ask which platform', lesson: 'around', prereq: ['location'] },
  { id: 'destination', title: 'Say where you want to go', lesson: 'around', prereq: ['request'] },
  { id: 'stop', title: 'Ask if a train stops', lesson: 'around', prereq: ['location'] },
  { id: 'lost', title: 'Say you are lost', lesson: 'around', prereq: [] },
  { id: 'help', title: 'Ask for help', lesson: 'around', prereq: ['attention'] },
  { id: 'english', title: 'Ask if they speak English', lesson: 'around', prereq: ['greet'] },
  { id: 'ok', title: 'Say you are okay', lesson: 'around', prereq: [] },
];

export const competencyById = new Map(competencies.map((item) => [item.id, item]));
export const framesByCompetency = new Map(
  competencies.map((item) => [item.id, frames.filter((frame) => frame.competency === item.id)])
);

const LESSON_META = {
  ask: { id: 'ask', title: 'Ask and get', subtitle: 'Food, prices, thanks', topic: 'ORDERING', blurb: 'The competencies that open a counter conversation and keep it moving.' },
  intro: { id: 'intro', title: 'Say who you are', subtitle: 'Introductions and repair', topic: 'INTRODUCTIONS', blurb: 'Meet someone, say where you are from, and ask them to slow down.' },
  around: { id: 'around', title: 'Get around and get help', subtitle: 'Trains, directions, rescue', topic: 'GETTING AROUND', blurb: 'Find the platform, admit you are lost, and ask for help without panic.' },
};

export const lessons = Object.values(LESSON_META).map((meta) => ({
  ...meta,
  competencies: competencies.filter((item) => item.lesson === meta.id),
  phrases: [],
}));

function fillField(template, assignment, field) {
  return String(template).replace(/\{([a-z]+)\}/g, (whole, key) => {
    const id = assignment[key];
    if (id == null) return whole;
    const lexeme = lexemeById.get(id);
    return lexeme ? String(lexeme[field]) : whole;
  });
}

// Every reviewed phrase is rebuilt exactly from its frame and assignment.
export const phrases = frames.flatMap((frame) =>
  frame.instances.map((instance) => {
    const fixed = Object.fromEntries(frame.lexemes.map((id) => [id, id]));
    const assignment = { ...fixed, ...(instance.assignment || {}) };
    const lesson = competencyById.get(frame.competency).lesson;
    return {
      id: instance.id,
      kana: fillField(frame.kana, assignment, 'kana'),
      romaji: fillField(frame.romaji, assignment, 'romaji'),
      en: fillField(frame.en, assignment, 'en'),
      chunks: frame.chunks.map((chunk) => fillField(chunk, assignment, 'kana')),
      tip: instance.tip,
      lesson,
      topic: LESSON_META[lesson].topic,
      competency: frame.competency,
      frame: frame.id,
      assignment,
    };
  })
);

for (const lesson of lessons) lesson.phrases = phrases.filter((phrase) => phrase.lesson === lesson.id);

export const phraseById = new Map(phrases.map((phrase) => [phrase.id, phrase]));

// Transfer tasks: the learner has to use a competency inside an exchange where
// the other turn is not a cue to repeat a memorised line.
export const scenarios = [
  {
    id: 'cafe',
    title: 'At the café counter',
    topic: 'ORDERING',
    beats: [
      { by: 'staff', kana: 'いらっしゃいませ。', en: 'Welcome.' },
      { by: 'learner', competency: 'request', prompt: 'Order a drink you have practised.' },
      { by: 'staff', kana: 'おすすめはこれです。', en: 'This is my recommendation.' },
      { by: 'learner', competency: 'price', prompt: 'Ask how much it is.' },
      { by: 'learner', competency: 'closing', prompt: 'Thank them for the meal as you leave.' },
    ],
  },
  {
    id: 'station',
    title: 'At the station',
    topic: 'GETTING AROUND',
    beats: [
      { by: 'staff', kana: 'どこへ行きますか。', en: 'Where are you going?' },
      { by: 'learner', competency: 'destination', prompt: 'Say where you want to go.' },
      { by: 'learner', competency: 'location', prompt: 'Ask where the exit is.' },
      { by: 'learner', competency: 'stop', prompt: 'Ask if the train stops there.' },
    ],
  },
  {
    id: 'meet',
    title: 'Meeting someone new',
    topic: 'INTRODUCTIONS',
    beats: [
      { by: 'staff', kana: 'はじめまして。', en: 'Nice to meet you.' },
      { by: 'learner', competency: 'greet', prompt: 'Greet them back.' },
      { by: 'learner', competency: 'origin', prompt: 'Say where you are from.' },
      { by: 'learner', competency: 'job', prompt: 'Say what you do.' },
    ],
  },
];

export const scenarioById = new Map(scenarios.map((scenario) => [scenario.id, scenario]));

// Which competencies a scenario can exercise, once the learner has them.
export const scenarioCompetencies = new Set(
  scenarios.flatMap((scenario) => scenario.beats.filter((beat) => beat.by === 'learner').map((beat) => beat.competency))
);

export const lexemeCompetencies = new Map(
  lexemes.map((lexeme) => [
    lexeme.id,
    competencies
      .filter((item) =>
        framesByCompetency.get(item.id).some(
          (frame) => frame.lexemes.includes(lexeme.id) || Object.values(frame.slots).some((options) => options.includes(lexeme.id))
        )
      )
      .map((item) => item.id),
  ])
);

export const curriculum = {
  lessons,
  phrases,
  frames,
  lexemes,
  grammar,
  competencies,
  scenarios,
};
