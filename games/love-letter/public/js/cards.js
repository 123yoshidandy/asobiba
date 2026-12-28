/**
 * カードの定義（2019年の改訂版。21枚、0〜9）
 * カードは値（0〜9）で表す。値ごとに種類が1つなので、値がそのまま種類になる
 * 名前は日本語版（アークライト）の名前に合わせ、改訂版で増えたスパイ・宰相は一般的な訳にした
 */

export const CARDS = [
    { value: 0, name: 'スパイ', en: 'Spy', count: 2, text: '効果なし。ラウンドの終わりに、残っている人のうち自分だけがスパイを捨てていれば、好意の印を1つもらう' },
    { value: 1, name: '兵士', en: 'Guard', count: 6, text: 'ほかの人を1人選び、兵士以外のカードを言い当てる。当たればその人は脱落' },
    { value: 2, name: '道化', en: 'Priest', count: 2, text: 'ほかの人を1人選び、その人の手札をこっそり見る' },
    { value: 3, name: '騎士', en: 'Baron', count: 2, text: 'ほかの人を1人選び、手札をこっそり比べる。小さい方が脱落（同じなら何もない）' },
    { value: 4, name: '僧侶', en: 'Handmaid', count: 2, text: '次の自分の番まで、ほかの人のカードの効果を受けない' },
    { value: 5, name: '魔術師', en: 'Prince', count: 2, text: '自分を含めて1人選び、その人は手札を捨てて1枚引く（姫を捨てたら脱落）' },
    { value: 6, name: '宰相', en: 'Chancellor', count: 2, text: '山札から2枚引き、手札と合わせた3枚から1枚を残して、2枚を山札の下に戻す' },
    { value: 7, name: '将軍', en: 'King', count: 1, text: 'ほかの人を1人選び、手札を交換する' },
    { value: 8, name: '大臣', en: 'Countess', count: 1, text: '将軍か魔術師と一緒に持っていたら、大臣を出さなければならない' },
    { value: 9, name: '姫', en: 'Princess', count: 1, text: '出したり捨てたりしたら脱落' }
];

export const SPY = 0, GUARD = 1, PRIEST = 2, BARON = 3, HANDMAID = 4, PRINCE = 5, CHANCELLOR = 6, KING = 7, COUNTESS = 8, PRINCESS = 9;
// ---------- 追加の役（5〜8人の32枚。「ラブレター プレミアム」の構成） ----------

// カードは id（value）で表す。今の10種類は id と数が同じ。追加の役は id 10 から
export const BISHOP = 10, DOWAGER = 11, CONSTABLE = 12, COUNT = 13, SYCOPHANT = 14, BARONESS = 15, CARDINAL = 16, JESTER = 17, ASSASSIN = 18;

export const EXTRA_CARDS = [
    { value: BISHOP, name: '大司教', text: 'ほかの人を1人選び、数を言う。その人の手札の数が当たれば好意の印を1つもらう（当てられた人は引き直せる）。終わりの比べ合いでは姫に負ける' },
    { value: DOWAGER, name: '王太后', text: 'ほかの人を1人選び、手札をこっそり比べる。大きい方が脱落（同じなら何もない）' },
    { value: CONSTABLE, name: '衛兵長', text: 'これを出したか捨てたあとで脱落すると、好意の印を1つもらう' },
    { value: COUNT, name: '伯爵', text: 'これを出したか捨てて最後まで残ると、終わりの比べ合いで手札の数に1足す' },
    { value: SYCOPHANT, name: '取り巻き', text: '1人を選ぶ（自分でもよい）。次に出されるカードが人を選ぶものなら、その人を選ばなければならない' },
    { value: BARONESS, name: '占い師', text: 'ほかの人を1人か2人選び、手札をこっそり見る' },
    { value: CARDINAL, name: '枢機卿', text: '自分を含めて2人選び、手札を入れ替える。そのあと、選んだ順の早い方（自分でない人）の手札を見る' },
    { value: JESTER, name: '吟遊詩人', text: 'ほかの人を1人選ぶ。その人がこのラウンドに勝つと、好意の印を1つもらう' },
    { value: ASSASSIN, name: '刺客', text: '出しても効果なし。手札にあるとき兵士に指されると、指した人が脱落し、刺客を捨てて引き直す' }
];

export const ALL_CARDS = [];
[...CARDS, ...EXTRA_CARDS].forEach(c => { ALL_CARDS[c.value] = c; });

// [id, 枚数, 追加の役の組での数]
const PREMIUM = [
    [JESTER, 1, 0], [ASSASSIN, 1, 0], [GUARD, 8, 1], [PRIEST, 2, 2], [CARDINAL, 2, 2], [BARON, 2, 3], [BARONESS, 2, 3],
    [HANDMAID, 2, 4], [SYCOPHANT, 2, 4], [PRINCE, 2, 5], [COUNT, 2, 5], [KING, 1, 6], [CONSTABLE, 1, 6],
    [COUNTESS, 1, 7], [DOWAGER, 1, 7], [PRINCESS, 1, 8], [BISHOP, 1, 9]
];
const PREMIUM_NUMBERS = [];
PREMIUM.forEach(([value, , number]) => { PREMIUM_NUMBERS[value] = number; });
export const PREMIUM_MIN_PLAYERS = 5;
export const PREMIUM_REQUIRED_PLAYERS = 7;
export const PREMIUM_TOKENS = 4;
// この人数と設定で、追加の役を使うか
export const usesPremium = (players, wanted) => players >= PREMIUM_REQUIRED_PLAYERS || (players >= PREMIUM_MIN_PLAYERS && wanted === true);

export const numberOf = (value, premium = false) => (premium ? PREMIUM_NUMBERS[value] : value);
export const cardName = value => ALL_CARDS[value].name;
export function cardText(value, premium = false) {
    if (premium && value === GUARD) return 'ほかの人を1人選び、1以外の数を言う。その数の札を持っていれば脱落';
    return ALL_CARDS[value].text;
}
// 使う札の一覧：{ value, name, count, number, text }（数の小さい順）
export function deckCards(premium = false) {
    const list = premium ? PREMIUM.map(([value, count]) => ({ ...ALL_CARDS[value], count })) : CARDS;
    return list.map(c => ({ ...c, number: numberOf(c.value, premium), text: cardText(c.value, premium) }));
}
export const TOTAL_CARDS = CARDS.reduce((sum, c) => sum + c.count, 0);

// 人数ごとの、勝つのに要る好意の印の数（2019年版）
export const TOKENS_TO_WIN = { 2: 6, 3: 5, 4: 4, 5: 3, 6: 3 };

export function fullDeck(premium = false) {
    return deckCards(premium).flatMap(c => Array(c.count).fill(c.value));
}

// 相手を選ぶカード（自分は選べない）
export const TARGETS_OTHER = [GUARD, PRIEST, BARON, KING, DOWAGER, JESTER, BISHOP, BARONESS];
// 自分も選べるカード
export const TARGETS_ANY = [PRINCE, SYCOPHANT, CARDINAL];
export const choosesPlayer = value => TARGETS_OTHER.includes(value) || TARGETS_ANY.includes(value);
// 選ぶ人数 [少なくとも, 多くとも]
export const targetCount = value => (value === CARDINAL ? [2, 2] : value === BARONESS ? [1, 2] : [1, 1]);
export const needsNumber = value => value === GUARD || value === BISHOP;
// 言える数の一覧
export function guessNumbers(value, premium = false) {
    const numbers = [...new Set(deckCards(premium).map(c => c.number))].sort((a, b) => a - b);
    return value === BISHOP ? numbers : numbers.filter(n => n !== 1);
}
