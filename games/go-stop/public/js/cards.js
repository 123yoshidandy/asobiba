/**
 * 花札48枚の定義（DOM に依存しない）
 * 札は 0〜47 の番号。月は 1〜12 で、1つの月に4枚（番号 ÷ 4 の商 + 1 が月）
 * 種類は、光（hikari）・タネ（tane）・短冊（tan）・カス（kasu）
 * カスには、2枚分に数える「双ピ」が2枚ある（柳のカスと、桐の金カス）。pi はカスとしての枚数（カス以外は0）
 */

export const MONTH_NAMES = [null, '松', '梅', '桜', '藤', '菖蒲', '牡丹', '萩', '芒', '菊', '紅葉', '柳', '桐'];
export const KIND_NAMES = { hikari: '光', tane: 'タネ', tan: '短冊', kasu: 'カス' };
export const KINDS = ['hikari', 'tane', 'tan', 'kasu'];

// 月ごとの4枚：[種類, 絵の名前, 印]。印は役の判定と絵の描き分けに使う
const DEFS = [
    [['hikari', '鶴', 'crane'], ['tan', '赤短', 'red'], ['kasu'], ['kasu']],
    [['tane', '鶯', 'warbler'], ['tan', '赤短', 'red'], ['kasu'], ['kasu']],
    [['hikari', '幕', 'curtain'], ['tan', '赤短', 'red'], ['kasu'], ['kasu']],
    [['tane', '不如帰', 'cuckoo'], ['tan', '短冊', 'plain'], ['kasu'], ['kasu']],
    [['tane', '八橋', 'bridge'], ['tan', '短冊', 'plain'], ['kasu'], ['kasu']],
    [['tane', '蝶', 'butterfly'], ['tan', '青短', 'blue'], ['kasu'], ['kasu']],
    [['tane', '猪', 'boar'], ['tan', '短冊', 'plain'], ['kasu'], ['kasu']],
    [['hikari', '月', 'moon'], ['tane', '雁', 'geese'], ['kasu'], ['kasu']],
    [['tane', '盃', 'sake'], ['tan', '青短', 'blue'], ['kasu'], ['kasu']],
    [['tane', '鹿', 'deer'], ['tan', '青短', 'blue'], ['kasu'], ['kasu']],
    [['hikari', '小野道風', 'rain'], ['tane', '燕', 'swallow'], ['tan', '短冊', 'plain'], ['kasu']],
    [['hikari', '鳳凰', 'phoenix'], ['kasu'], ['kasu'], ['kasu']]
];

export const CARDS = DEFS.flatMap((month, m) => month.map(([kind, label, tag], i) => ({
    id: m * 4 + i,
    month: m + 1,
    kind,
    tag: tag ?? 'kasu',
    variant: month.slice(0, i).filter(def => def[0] === kind).length, // 同じ月の同じ種類の中で何枚目か（カスの描き分け）
    pi: kind !== 'kasu' ? 0 : (m === 10 || (m === 11 && i === 3)) ? 2 : 1,
    name: kind === 'kasu' ? `${MONTH_NAMES[m + 1]}のカス${(m === 10 || (m === 11 && i === 3)) ? '（2枚分）' : ''}` : `${MONTH_NAMES[m + 1]}に${label}`
})));

export const DECK = CARDS.map(card => card.id);
export const isCard = (id) => Number.isInteger(id) && id >= 0 && id < CARDS.length;
export const monthOf = (id) => CARDS[id].month;
export const kindOf = (id) => CARDS[id].kind;
export const cardName = (id) => CARDS[id].name;
export const idByTag = (tag) => CARDS.filter(card => card.tag === tag).map(card => card.id);

// 並べる順（月の順。同じ月は光 → タネ → 短冊 → カス）
export const sortCards = (cards) => [...cards].sort((a, b) => a - b);
// 取った札の並び（種類ごと）
export const byKind = (cards, kind) => sortCards(cards.filter(id => kindOf(id) === kind));
