// Reviewed Japanese content truth. This file is deliberately independent of
// product/curriculum.js: the tests compare the shipped answer (kana, romaji,
// English and remediation chunks) against this table. A content edit that is
// not also reflected here fails CI, so a wrong reading cannot ship silently.
//
// A "segment" is the smallest unit whose reading a human has checked: kana or
// kanji characters plus their romanisation. Joining the segment kana must give
// the phrase kana exactly. Joining the segment romaji (after the same
// normalisation the tests apply) must give the phrase romaji.

// The kana inventory used by the course. It exists so an accidental unknown
// glyph (for example a stray katakana or a half-width kana) fails a test even
// when the romanisation happens to look plausible. The small kana and the long
// vowel mark are listed because they appear inside segments.
export const KANA_ROMAJI = Object.freeze({
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'wo', ん: 'n',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', っ: '', ー: '',
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヲ: 'wo', ン: 'n',
  ャ: 'ya', ュ: 'yu', ョ: 'yo', ッ: '', ー: '',
});

export const PHRASE_REFERENCE = Object.freeze([
  {
    id: 'ask-1',
    kana: 'すみません。',
    romaji: 'sumimasen',
    en: 'Excuse me.',
    chunks: ['すみません'],
    segments: [{ kana: 'すみません。', romaji: 'sumimasen' }],
  },
  {
    id: 'ask-2',
    kana: 'これをください。',
    romaji: 'kore o kudasai',
    en: 'This one, please.',
    chunks: ['これを', 'ください'],
    segments: [
      { kana: 'これを', romaji: 'kore o' },
      { kana: 'ください。', romaji: 'kudasai' },
    ],
  },
  {
    id: 'ask-3',
    kana: 'おすすめは何ですか。',
    romaji: 'osusume wa nan desu ka',
    en: 'What do you recommend?',
    chunks: ['おすすめは', '何ですか'],
    segments: [
      { kana: 'おすすめは', romaji: 'osusume wa' },
      { kana: '何ですか。', romaji: 'nan desu ka' },
    ],
  },
  {
    id: 'ask-4',
    kana: 'メニューをください。',
    romaji: 'menyū o kudasai',
    en: 'The menu, please.',
    chunks: ['メニューを', 'ください'],
    segments: [
      { kana: 'メニューを', romaji: 'menyū o' },
      { kana: 'ください。', romaji: 'kudasai' },
    ],
  },
  {
    id: 'ask-5',
    kana: 'お水をください。',
    romaji: 'omizu o kudasai',
    en: 'Water, please.',
    chunks: ['お水を', 'ください'],
    segments: [
      { kana: 'お水を', romaji: 'omizu o' },
      { kana: 'ください。', romaji: 'kudasai' },
    ],
  },
  {
    id: 'ask-6',
    kana: 'いくらですか。',
    romaji: 'ikura desu ka',
    en: 'How much is it?',
    chunks: ['いくら', 'ですか'],
    segments: [
      { kana: 'いくら', romaji: 'ikura' },
      { kana: 'ですか。', romaji: 'desu ka' },
    ],
  },
  {
    id: 'ask-7',
    kana: 'おいしいです。',
    romaji: 'oishii desu',
    en: "It's delicious.",
    chunks: ['おいしい', 'です'],
    segments: [
      { kana: 'おいしい', romaji: 'oishii' },
      { kana: 'です。', romaji: 'desu' },
    ],
  },
  {
    id: 'ask-8',
    kana: 'ごちそうさまでした。',
    romaji: 'gochisōsama deshita',
    en: 'Thank you for the meal.',
    chunks: ['ごちそうさま', 'でした'],
    segments: [
      { kana: 'ごちそうさま', romaji: 'gochisōsama' },
      { kana: 'でした。', romaji: 'deshita' },
    ],
  },
  {
    id: 'ask-9',
    kana: 'カードで払えますか。',
    romaji: 'kādo de haraemasu ka',
    en: 'Can I pay by card?',
    chunks: ['カードで', '払えますか'],
    segments: [
      { kana: 'カードで', romaji: 'kādo de' },
      { kana: '払えますか。', romaji: 'haraemasu ka' },
    ],
  },
  {
    id: 'ask-10',
    kana: '袋はいりません。',
    romaji: 'fukuro wa irimasen',
    en: "I don't need a bag.",
    chunks: ['袋は', 'いりません'],
    segments: [
      { kana: '袋は', romaji: 'fukuro wa' },
      { kana: 'いりません。', romaji: 'irimasen' },
    ],
  },
  {
    id: 'intro-1',
    kana: 'はじめまして。',
    romaji: 'hajimemashite',
    en: 'Nice to meet you.',
    chunks: ['はじめまして'],
    segments: [{ kana: 'はじめまして。', romaji: 'hajimemashite' }],
  },
  {
    id: 'intro-2',
    kana: '私はメルボルンから来ました。',
    romaji: 'watashi wa Meruborun kara kimashita',
    en: "I'm from Melbourne.",
    chunks: ['私は', 'メルボルンから', '来ました'],
    segments: [
      { kana: '私は', romaji: 'watashi wa' },
      { kana: 'メルボルンから', romaji: 'Meruborun kara' },
      { kana: '来ました。', romaji: 'kimashita' },
    ],
  },
  {
    id: 'intro-3',
    kana: 'オーストラリア人です。',
    romaji: 'Ōsutoraria-jin desu',
    en: "I'm Australian.",
    chunks: ['オーストラリア人', 'です'],
    segments: [
      { kana: 'オーストラリア人', romaji: 'Ōsutoraria-jin' },
      { kana: 'です。', romaji: 'desu' },
    ],
  },
  {
    id: 'intro-4',
    kana: '日本語を勉強しています。',
    romaji: 'Nihongo o benkyō shite imasu',
    en: "I'm studying Japanese.",
    chunks: ['日本語を', '勉強しています'],
    segments: [
      { kana: '日本語を', romaji: 'Nihongo o' },
      { kana: '勉強しています。', romaji: 'benkyō shite imasu' },
    ],
  },
  {
    id: 'intro-5',
    kana: '少しだけ話せます。',
    romaji: 'sukoshi dake hanasemasu',
    en: 'I can speak only a little.',
    chunks: ['少しだけ', '話せます'],
    segments: [
      { kana: '少しだけ', romaji: 'sukoshi dake' },
      { kana: '話せます。', romaji: 'hanasemasu' },
    ],
  },
  {
    id: 'intro-6',
    kana: 'ゆっくりお願いします。',
    romaji: 'yukkuri onegai shimasu',
    en: 'Slowly, please.',
    chunks: ['ゆっくり', 'お願いします'],
    segments: [
      { kana: 'ゆっくり', romaji: 'yukkuri' },
      { kana: 'お願いします。', romaji: 'onegai shimasu' },
    ],
  },
  {
    id: 'intro-7',
    kana: 'もう一度お願いします。',
    romaji: 'mō ichido onegai shimasu',
    en: 'Once more, please.',
    chunks: ['もう一度', 'お願いします'],
    segments: [
      { kana: 'もう一度', romaji: 'mō ichido' },
      { kana: 'お願いします。', romaji: 'onegai shimasu' },
    ],
  },
  {
    id: 'intro-8',
    kana: 'よろしくお願いします。',
    romaji: 'yoroshiku onegai shimasu',
    en: 'Pleased to meet you.',
    chunks: ['よろしく', 'お願いします'],
    segments: [
      { kana: 'よろしく', romaji: 'yoroshiku' },
      { kana: 'お願いします。', romaji: 'onegai shimasu' },
    ],
  },
  {
    id: 'intro-9',
    kana: '名前は何ですか。',
    romaji: 'namae wa nan desu ka',
    en: 'What is your name?',
    chunks: ['名前は', '何ですか'],
    segments: [
      { kana: '名前は', romaji: 'namae wa' },
      { kana: '何ですか。', romaji: 'nan desu ka' },
    ],
  },
  {
    id: 'intro-10',
    kana: '私はエンジニアです。',
    romaji: 'watashi wa enjinia desu',
    en: "I'm an engineer.",
    chunks: ['私は', 'エンジニアです'],
    segments: [
      { kana: '私は', romaji: 'watashi wa' },
      { kana: 'エンジニアです。', romaji: 'enjinia desu' },
    ],
  },
  {
    id: 'around-1',
    kana: '駅はどこですか。',
    romaji: 'eki wa doko desu ka',
    en: 'Where is the station?',
    chunks: ['駅は', 'どこですか'],
    segments: [
      { kana: '駅は', romaji: 'eki wa' },
      { kana: 'どこですか。', romaji: 'doko desu ka' },
    ],
  },
  {
    id: 'around-2',
    kana: '切符はどこで買えますか。',
    romaji: 'kippu wa doko de kaemasu ka',
    en: 'Where can I buy a ticket?',
    chunks: ['切符は', 'どこで', '買えますか'],
    segments: [
      { kana: '切符は', romaji: 'kippu wa' },
      { kana: 'どこで', romaji: 'doko de' },
      { kana: '買えますか。', romaji: 'kaemasu ka' },
    ],
  },
  {
    id: 'around-3',
    kana: '新幹線は何番線ですか。',
    romaji: 'shinkansen wa nanbansen desu ka',
    en: 'Which platform is the shinkansen?',
    chunks: ['新幹線は', '何番線ですか'],
    segments: [
      { kana: '新幹線は', romaji: 'shinkansen wa' },
      { kana: '何番線ですか。', romaji: 'nanbansen desu ka' },
    ],
  },
  {
    id: 'around-4',
    kana: '東京まで行きたいです。',
    romaji: 'Tōkyō made ikitai desu',
    en: 'I want to go to Tokyo.',
    chunks: ['東京まで', '行きたいです'],
    segments: [
      { kana: '東京まで', romaji: 'Tōkyō made' },
      { kana: '行きたいです。', romaji: 'ikitai desu' },
    ],
  },
  {
    id: 'around-5',
    kana: 'この電車は渋谷に止まりますか。',
    romaji: 'kono densha wa Shibuya ni tomarimasu ka',
    en: 'Does this train stop at Shibuya?',
    chunks: ['この電車は', '渋谷に', '止まりますか'],
    segments: [
      { kana: 'この電車は', romaji: 'kono densha wa' },
      { kana: '渋谷に', romaji: 'Shibuya ni' },
      { kana: '止まりますか。', romaji: 'tomarimasu ka' },
    ],
  },
  {
    id: 'around-6',
    kana: 'トイレはどこですか。',
    romaji: 'toire wa doko desu ka',
    en: 'Where is the toilet?',
    chunks: ['トイレは', 'どこですか'],
    segments: [
      { kana: 'トイレは', romaji: 'toire wa' },
      { kana: 'どこですか。', romaji: 'doko desu ka' },
    ],
  },
  {
    id: 'around-7',
    kana: '道に迷いました。',
    romaji: 'michi ni mayoimashita',
    en: "I'm lost.",
    chunks: ['道に', '迷いました'],
    segments: [
      { kana: '道に', romaji: 'michi ni' },
      { kana: '迷いました。', romaji: 'mayoimashita' },
    ],
  },
  {
    id: 'around-8',
    kana: '助けてください。',
    romaji: 'tasukete kudasai',
    en: 'Please help me.',
    chunks: ['助けて', 'ください'],
    segments: [
      { kana: '助けて', romaji: 'tasukete' },
      { kana: 'ください。', romaji: 'kudasai' },
    ],
  },
  {
    id: 'around-9',
    kana: '英語を話せますか。',
    romaji: 'eigo o hanasemasu ka',
    en: 'Do you speak English?',
    chunks: ['英語を', '話せますか'],
    segments: [
      { kana: '英語を', romaji: 'eigo o' },
      { kana: '話せますか。', romaji: 'hanasemasu ka' },
    ],
  },
  {
    id: 'around-10',
    kana: '大丈夫です。',
    romaji: 'daijōbu desu',
    en: "I'm okay.",
    chunks: ['大丈夫', 'です'],
    segments: [
      { kana: '大丈夫', romaji: 'daijōbu' },
      { kana: 'です。', romaji: 'desu' },
    ],
  },
]);
