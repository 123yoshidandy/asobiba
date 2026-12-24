/**
 * 闘地主（ドウディズー）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方はシードから決まる）
 *
 * カードは「ランク＋マーク」の2文字（例：'3S'・'TD'・'2H'）。T は10。マークは S♠・H♥・D♦・C♣。
 * ジョーカーは小が 'x1'、大が 'x2'。席は 0・1・2 の3人で、時計回りに回る。
 *
 * ルール
 * - 3人。ジョーカー2枚を入れた54枚から、各17枚を配り、3枚を伏せて残す（地主札）
 * - 強さは 3 < 4 < … < K < A < 2 < 小ジョーカー < 大ジョーカー。マークに強い弱いはない
 * - 叫び（ビッド）：最初の人から順に1回ずつ、「パス」か、今より高い 1〜3 点を叫ぶ。3点が出たらそこで終わる。
 *   最も高く叫んだ人が地主になり、地主札を受け取って20枚で始める（地主札は全員に見せる）。ほかの2人は農民（協力する）
 *   全員がパスしたら配り直す（続けて2回配り直したあとの3回目は、最初の人が1点で地主になる）
 * - 地主から出し始める。出せる形：
 *   単騎（1枚）・ペア（同じ数字2枚）・3枚・3枚＋1枚・3枚＋ペア・順子（3〜A の連続した5枚以上）・
 *   連続ペア（連続した3組以上）・飛行機（連続した3枚組が2組以上。そのまま、または翼として1枚ずつ・ペアずつを付ける）・
 *   爆弾（同じ数字4枚）・ロケット（2枚のジョーカー）
 * - 場に札があるときは、同じ形・同じ枚数で、より強い札を出す（順子・連続ペア・飛行機は、いちばん弱い所で比べる）。
 *   爆弾はほかの形に勝ち、爆弾どうしは数字で比べる。ロケットはすべてに勝つ。出せない・出したくないときはパス
 * - 続けて2人がパスしたら場を流し、最後に出した人が好きな形から始める
 * - 先に手札をなくした人の側が勝ち（地主が出し切れば地主、農民のどちらかが出し切れば農民2人）
 * - 得点：地主の叫んだ点（1〜3）が基本。爆弾かロケットが1つ出るごとに2倍（だれが出しても）。
 *   さらに春（農民が1度も出さないまま地主が勝つ、または地主が最初の1回しか出せないまま農民が勝つ）も2倍
 *   地主が勝てば 地主 +基本×2、農民は −基本 ずつ。農民が勝てば逆
 * - 局数（1・3・5）が終わったとき、点の合計がいちばん多い人が勝ち（同点なら全員）
 *
 * 細かい所で決めたこと
 * - 四つ札＋2枚（四带二）は入れない（爆弾は、4枚そのままだけ）
 * - 3枚＋1枚・飛行機の翼に、その形の数字と同じ数字は付けられない。翼にジョーカー2枚を両方付けることもできない
 * - 順子・連続ペア・飛行機の列に 2 とジョーカーは入れられない（A まで）
 * - 飛行機の分け方が2通りあるとき（例：333444555666）は、組の多いほう（この例では4組のそのままの飛行機）として数える
 * - 局が終わるたびに、叫び始める席が1つずつ回る
 *
 * 設定（options.laizi）：ワイルド（癩子）。配るたびに数字を1つ（3〜2）選び、その4枚はジョーカー以外のどの数字にもなる
 * - ワイルドだけで出すときは、もとの数字として数える。爆弾はワイルド入りでも数字で比べる
 * - 読み方が複数ある札の組は、場に勝てる読み方のうち、形の一覧（ALL_KINDS）の後ろのもの・長いもの・強いものを取る
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 3;
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANKS = ['3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A', '2'];
export const SMALL_JOKER = 'x1';
export const BIG_JOKER = 'x2';
export const JOKERS = [SMALL_JOKER, BIG_JOKER];
export const DECK = [...SUITS.flatMap(s => RANKS.map(r => r + s)), ...JOKERS];
export const HAND_SIZE = 17;
export const BOTTOM_SIZE = 3;
export const TOP_RUN_RANK = 11;       // 順子・連続ペア・飛行機に入れられるいちばん強い数字（A）
export const STRAIGHT_MIN = 5;
export const PAIRS_MIN = 3;
export const PLANE_MIN = 2;
export const MAX_BID = 3;
export const MAX_REDEALS = 2;         // 全員がパスしたとき、配り直す回数（続けて）
export const ROUND_CHOICES = [1, 3, 5];
export const DEFAULT_ROUNDS = 3;
const MAX_LOGS = 300;
const MAX_EVENTS = 120;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { bid: ['points'], play: ['cards'], pass: [] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isJoker = (card) => JOKERS.includes(card);
export const rankOf = (card) => (card === SMALL_JOKER ? 13 : card === BIG_JOKER ? 14 : RANKS.indexOf(card[0])); // 0（3）〜12（2）、小ジョーカー 13、大ジョーカー 14
export const suitOf = (card) => (isJoker(card) ? null : card[1]);
export const rankLabel = (card) => (card === SMALL_JOKER ? '小ジョーカー' : card === BIG_JOKER ? '大ジョーカー' : card[0] === 'T' ? '10' : card[0]);
export const rankText = (rank) => (rank === 13 ? '小ジョーカー' : rank === 14 ? '大ジョーカー' : RANKS[rank] === 'T' ? '10' : RANKS[rank]);
export const cardText = (card) => (isJoker(card) ? rankLabel(card) : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
const isCard = (card) => typeof card === 'string' && DECK.includes(card);

// 手札の並び（弱い順。同じ数字はマークの順。ジョーカーは最後）
export const sortCards = (cards) => [...cards].sort((a, b) => rankOf(a) - rankOf(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));

export const normalizeRounds = (rounds) => (ROUND_CHOICES.includes(Number(rounds)) ? Number(rounds) : DEFAULT_ROUNDS);

// ---- 出せる形 ----

export const KIND_NAMES = {
    single: '単騎', pair: 'ペア', triple: '3枚', triple1: '3枚＋1枚', triple2: '3枚＋ペア',
    straight: '順子', pairs: '連続ペア', plane: '飛行機', plane1: '飛行機＋1枚ずつ', plane2: '飛行機＋ペアずつ',
    bomb: '爆弾', rocket: 'ロケット'
};

export const isBombLike = (play) => play.kind === 'bomb' || play.kind === 'rocket';

/**
 * 札の組が、出せる形かを調べる。形でなければ null
 * 返す値：{ kind, key（比べる数字。順子などはいちばん弱い所）, len（順子は枚数、連続ペアは組数、飛行機は3枚組の数。ほかは1）, count, cards }
 */
export function analyzePlay(cards) {
    if (!Array.isArray(cards) || cards.length === 0 || !cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    const sorted = sortCards(cards);
    const shape = shapeOf(sorted.map(rankOf));
    return shape && { ...shape, count: sorted.length, cards: sorted };
}

// 数字の並びから形を調べる（札そのものは見ない）。{ kind, key, len } か null
function shapeOf(list) {
    const n = list.length;
    const counts = new Map();
    list.forEach(rank => counts.set(rank, (counts.get(rank) ?? 0) + 1));
    const ranks = [...counts.keys()].sort((a, b) => a - b);
    const countList = ranks.map(r => counts.get(r));
    const make = (kind, key, len = 1) => ({ kind, key, len });
    const consecutive = (list) => list.every((r, i) => i === 0 || r === list[i - 1] + 1);
    const lowEnough = ranks.at(-1) <= TOP_RUN_RANK;

    if (n === 1) return make('single', ranks[0]);
    if (n === 2 && counts.has(13) && counts.has(14)) return make('rocket', 14);
    if (ranks.length === 1) {
        if (ranks[0] > 12) return null;
        if (n === 2) return make('pair', ranks[0]);
        if (n === 3) return make('triple', ranks[0]);
        if (n === 4) return make('bomb', ranks[0]);
        return null;
    }
    if (n === 4 && ranks.length === 2 && countList.includes(3)) return make('triple1', ranks[countList.indexOf(3)]);
    if (n === 5 && ranks.length === 2 && countList.includes(3) && countList.includes(2)) return make('triple2', ranks[countList.indexOf(3)]);
    if (n >= STRAIGHT_MIN && countList.every(c => c === 1) && consecutive(ranks) && lowEnough) return make('straight', ranks[0], n);
    if (n >= PAIRS_MIN * 2 && n % 2 === 0 && countList.every(c => c === 2) && consecutive(ranks) && lowEnough) return make('pairs', ranks[0], n / 2);

    // 飛行機：3枚組が連続して k 組（翼なし・1枚ずつ・ペアずつ）。組の多いほうを先に試す
    for (let k = Math.floor(n / 3); k >= PLANE_MIN; k--) {
        const kind = n === 3 * k ? 'plane' : n === 4 * k ? 'plane1' : n === 5 * k ? 'plane2' : null;
        if (!kind) continue;
        for (let start = 0; start + k - 1 <= TOP_RUN_RANK; start++) {
            const body = Array.from({ length: k }, (_, i) => start + i);
            if (!body.every(r => (counts.get(r) ?? 0) >= 3)) continue;
            // 組の数字には、翼の札を足せない（組の数字の札は、ちょうど3枚）
            if (body.some(r => counts.get(r) !== 3)) continue;
            const wings = ranks.filter(r => !body.includes(r));
            const wingCount = wings.reduce((s, r) => s + counts.get(r), 0);
            if (kind === 'plane' && wingCount === 0) return make(kind, start, k);
            if (kind === 'plane1' && wingCount === k && !(counts.has(13) && counts.has(14))) return make(kind, start, k);
            if (kind === 'plane2' && wingCount === 2 * k && wings.every(r => r <= 12 && counts.get(r) % 2 === 0)) return make(kind, start, k);
        }
    }
    return null;
}

// play が field に勝つか（field が null なら、どんな形でも出せる）
export function beats(play, field) {
    if (!play) return false;
    if (!field) return true;
    if (field.kind === 'rocket') return false;
    if (play.kind === 'rocket') return true;
    if (play.kind === 'bomb') return field.kind !== 'bomb' || play.key > field.key;
    if (field.kind === 'bomb') return false;
    return play.kind === field.kind && play.len === field.len && play.key > field.key;
}

export function shapeText(play) {
    switch (play.kind) {
    case 'straight': return `順子（${play.count}枚）`;
    case 'pairs': return `連続ペア（${play.len}組）`;
    case 'plane': return `飛行機（${play.len}組）`;
    case 'plane1': return `飛行機＋1枚ずつ（${play.len}組）`;
    case 'plane2': return `飛行機＋ペアずつ（${play.len}組）`;
    default: return KIND_NAMES[play.kind];
    }
}

// ワイルドが何の数字になったかの添え書き（ワイルドを使っていなければ空）
export const wildText = (play) => (play?.as?.length ? `、ワイルドは${play.as.map(rankText).join('・')}` : '');

// 出せない理由を返す（出せるなら null）。play は analyzePlay の結果（形でなければ null）、field は場の札（なければ null）
export function whyNot(play, field) {
    if (!play) return 'その組み合わせは出せません';
    if (!field) return null;
    if (field.kind === 'rocket') return 'ロケットに勝てる札はありません';
    if (play.kind === 'rocket') return null;
    if (play.kind === 'bomb') return beats(play, field) ? null : '場の爆弾より強い爆弾を出します';
    if (field.kind === 'bomb') return '爆弾には、より強い爆弾かロケットだけが勝てます';
    if (play.kind !== field.kind || play.len !== field.len) return `場と同じ形（${shapeText(field)}）で出します`;
    return play.key > field.key ? null : '場より強い札を出します';
}

// ---- ワイルド（癩子） ----

export const isWild = (card, laizi) => laizi !== null && laizi !== undefined && rankOf(card) === laizi;

// 読み方を選ぶ順（大きいほど先）
const preference = (p) => ALL_KINDS.indexOf(p.kind) * 10000 + p.len * 100 + p.key;

// 本物の数字の並びと、ワイルドの枚数から、読み方をすべて挙げる
const readings = new Map();
function readingsOf(naturals, wilds) {
    const key = `${naturals.join(',')}/${wilds}`;
    let list = readings.get(key);
    if (list) return list;
    list = [];
    const counts = Array(15).fill(0);
    naturals.forEach(r => counts[r]++);
    const as = [];
    const fill = (from) => {
        if (as.length === wilds) {
            const shape = shapeOf([...naturals, ...as].sort((a, b) => a - b));
            if (shape) list.push({ ...shape, as: [...as] });
            return;
        }
        for (let r = from; r <= 12; r++) {
            if (counts[r] >= 4) continue;
            counts[r]++;
            as.push(r);
            fill(r);
            as.pop();
            counts[r]--;
        }
    };
    fill(0);
    if (readings.size > 5000) readings.clear();
    readings.set(key, list);
    return list;
}

/**
 * 選んだ札を、場に出すときの形に読む。{ play（形。出せないときも、読めればその形）, why（出せない理由。出せるなら null） }
 * laizi がなければ analyzePlay と whyNot のまま
 */
export function readPlay(cards, field, laizi = null) {
    const base = analyzePlay(cards);
    const wilds = base ? base.cards.filter(card => isWild(card, laizi)) : null;
    const plain = () => ({ play: base, why: whyNot(base, field) });
    if (!Array.isArray(cards) || cards.length === 0 || laizi === null || laizi === undefined) return plain();
    if (!cards.every(isCard) || new Set(cards).size !== cards.length) return plain();
    const sorted = sortCards(cards);
    const count = wilds ? wilds.length : sorted.filter(card => isWild(card, laizi)).length;
    if (count === 0 || count === sorted.length) return plain();
    const naturals = sorted.filter(card => !isWild(card, laizi)).map(rankOf);
    const all = readingsOf(naturals, count).map(r => ({ ...r, count: sorted.length, cards: sorted }))
        .sort((a, b) => preference(b) - preference(a));
    const play = all.find(p => beats(p, field)) ?? all[0] ?? null;
    return { play, why: whyNot(play, field) };
}

// ワイルドがあるときの、出せる形の一覧（形ごとに、足りない札をワイルドで埋める）
function wildPlays(hand, field, laizi) {
    const wild = sortCards(hand.filter(card => isWild(card, laizi)));
    const by = bucketOf(hand.filter(card => !isWild(card, laizi)));
    const found = new Map(); // 札の組 → いちばん先に取る読み方
    const add = (cards, ranks) => {
        const shape = shapeOf([...ranks].sort((a, b) => a - b));
        if (!shape || !beats(shape, field)) return;
        const sorted = sortCards(cards);
        const key = sorted.join(' ');
        const old = found.get(key);
        if (!old || preference(shape) > preference(old)) found.set(key, { ...shape, count: sorted.length, cards: sorted, wings: null });
    };
    // ranks の数字を need 枚ずつそろえる。{ cards, ranks, spare（残りのワイルド） } か null
    const body = (ranks, need) => {
        const cards = [];
        let used = 0;
        for (const r of ranks) {
            const own = by[r].slice(0, need);
            cards.push(...own);
            used += need - own.length;
        }
        if (used > wild.length) return null;
        cards.push(...wild.slice(0, used));
        return { cards, ranks: ranks.flatMap(r => Array(need).fill(r)), spare: wild.slice(used) };
    };
    // 翼を count 組（size 枚ずつ）。弱い数字から選び、足りない分をワイルドで埋める
    const addWings = (made, exclude, count, size) => {
        const groups = [];
        by.forEach((cards, r) => {
            if (exclude.includes(r) || (size === 2 && r > 12)) return;
            for (let i = 0; i + size <= cards.length; i += size) groups.push({ cards: cards.slice(i, i + size), rank: r, own: cards.length });
        });
        groups.sort((a, b) => a.own - b.own || a.rank - b.rank);
        const spare = [...made.spare];
        const picked = [];
        for (const group of groups) {
            if (picked.length === count) break;
            if (group.rank === 14 && picked.some(p => p.rank === 13)) continue;
            picked.push(group);
        }
        const free = () => Array.from({ length: 13 }, (_, r) => r).find(r => !exclude.includes(r) && !picked.some(p => p.rank === r));
        if (size === 2) {
            by.forEach((cards, r) => {
                if (picked.length < count && spare.length > 0 && r <= 12 && !exclude.includes(r) && cards.length % 2 === 1) picked.push({ cards: [cards.at(-1), spare.shift()], rank: r });
            });
        }
        while (picked.length < count && spare.length >= size) picked.push({ cards: spare.splice(0, size), rank: free() });
        if (picked.length < count) return;
        add([...made.cards, ...picked.flatMap(p => p.cards)], [...made.ranks, ...picked.flatMap(p => Array(size).fill(p.rank))]);
    };

    by.forEach((cards, r) => { if (cards.length) add([cards[0]], [r]); });
    if (wild.length) add([wild[0]], [laizi]);
    if (by[13].length && by[14].length) add([by[13][0], by[14][0]], [13, 14]);
    for (let r = 0; r <= 12; r++) {
        for (let need = 2; need <= 4; need++) {
            const made = body([r], need);
            // 本物が1枚もない組は、ワイルドのもとの数字としてだけ読む
            if (made && (by[r].length > 0 || r === laizi)) add(made.cards, made.ranks);
            if (need !== 3 || !made || (by[r].length === 0 && r !== laizi)) continue;
            by.forEach((c, w) => {
                if (w === r) return;
                if (c.length >= 1) add([...made.cards, c[0]], [...made.ranks, w]);
                if (w <= 12 && c.length >= 1 && c.length + made.spare.length >= 2) {
                    const pair = [...c.slice(0, 2), ...made.spare].slice(0, 2);
                    add([...made.cards, ...pair], [...made.ranks, w, w]);
                }
            });
            if (made.spare.length >= 1) add([...made.cards, made.spare[0]], [...made.ranks, r === 0 ? 1 : 0]);
        }
    }
    const runs = (need, min) => {
        for (let len = min; len * need <= hand.length; len++) {
            for (let start = 0; start + len - 1 <= TOP_RUN_RANK; start++) {
                const ranks = Array.from({ length: len }, (_, i) => start + i);
                const made = body(ranks, need);
                if (!made) continue;
                add(made.cards, made.ranks);
                if (need === 3) {
                    addWings(made, ranks, len, 1);
                    addWings(made, ranks, len, 2);
                }
            }
        }
    };
    runs(1, STRAIGHT_MIN);
    runs(2, PAIRS_MIN);
    runs(3, PLANE_MIN);
    return [...found.values()];
}

// ---- 手札から出せる形を挙げる ----

// ランクごとの札の束
export function bucketOf(hand) {
    const by = Array.from({ length: 15 }, () => []);
    sortCards(hand).forEach(card => by[rankOf(card)].push(card));
    return by;
}

// 翼にする札を選ぶ（残りの札を崩さないよう、枚数の少ない数字から。ジョーカー2枚は両方使わない）
function pickWings(by, exclude, count, pairs) {
    const ranks = by.map((cards, rank) => ({ rank, cards })).filter(({ rank, cards }) =>
        !exclude.includes(rank) && cards.length >= (pairs ? 2 : 1) && (!pairs || rank <= 12));
    ranks.sort((a, b) => a.cards.length - b.cards.length || a.rank - b.rank);
    const picked = [];
    if (pairs) {
        for (const { cards } of ranks) {
            if (picked.length >= count * 2) break;
            picked.push(...cards.slice(0, 2));
        }
        return picked.length === count * 2 ? picked : null;
    }
    for (const { cards } of ranks) {
        for (const card of cards) {
            if (picked.length >= count) break;
            if (card === BIG_JOKER && picked.includes(SMALL_JOKER)) continue;
            if (card === SMALL_JOKER && picked.includes(BIG_JOKER)) continue;
            picked.push(card);
        }
    }
    return picked.length === count ? picked : null;
}

// 形ごとの、手札から作れる札の組（数字や翼の選び方は、代表的なものだけ）。wings は、その形の翼にできる札の全部
export function movesOfKind(by, kind, len = 1) {
    const moves = [];
    const add = (cards, wings = null) => moves.push({ cards: sortCards(cards), wings });
    const runs = (need, length, from = 0) => {
        const result = [];
        for (let start = from; start + length - 1 <= TOP_RUN_RANK; start++) {
            const ranks = Array.from({ length }, (_, i) => start + i);
            if (ranks.every(r => by[r].length >= need)) result.push(ranks);
        }
        return result;
    };
    switch (kind) {
    case 'single':
        by.forEach(cards => { if (cards.length >= 1) add([cards[0]]); });
        break;
    case 'pair':
        by.forEach((cards, r) => { if (r <= 12 && cards.length >= 2) add(cards.slice(0, 2)); });
        break;
    case 'triple':
        by.forEach((cards, r) => { if (r <= 12 && cards.length >= 3) add(cards.slice(0, 3)); });
        break;
    case 'triple1':
        by.forEach((cards, r) => {
            if (r > 12 || cards.length < 3) return;
            const pool = by.flatMap((c, w) => (w === r ? [] : c));
            by.forEach((c, w) => { if (w !== r && c.length >= 1) add([...cards.slice(0, 3), c[0]], pool); });
        });
        break;
    case 'triple2':
        by.forEach((cards, r) => {
            if (r > 12 || cards.length < 3) return;
            const pool = by.flatMap((c, w) => (w === r || w > 12 || c.length < 2 ? [] : c));
            by.forEach((c, w) => { if (w !== r && w <= 12 && c.length >= 2) add([...cards.slice(0, 3), ...c.slice(0, 2)], pool); });
        });
        break;
    case 'straight': {
        const lengths = len > 1 ? [len] : Array.from({ length: TOP_RUN_RANK + 1 - STRAIGHT_MIN + 1 }, (_, i) => STRAIGHT_MIN + i);
        lengths.forEach(length => runs(1, length).forEach(ranks => add(ranks.map(r => by[r][0]))));
        break;
    }
    case 'pairs': {
        const lengths = len > 1 ? [len] : Array.from({ length: 10 }, (_, i) => PAIRS_MIN + i);
        lengths.forEach(length => runs(2, length).forEach(ranks => add(ranks.flatMap(r => by[r].slice(0, 2)))));
        break;
    }
    case 'plane':
    case 'plane1':
    case 'plane2': {
        const lengths = len > 1 ? [len] : Array.from({ length: 5 }, (_, i) => PLANE_MIN + i);
        lengths.forEach(length => runs(3, length).forEach(ranks => {
            const body = ranks.flatMap(r => by[r].slice(0, 3));
            if (kind === 'plane') return add(body);
            const pairs = kind === 'plane2';
            const wings = pickWings(by, ranks, length, pairs);
            if (!wings) return;
            const pool = by.flatMap((c, w) => (ranks.includes(w) || (pairs && (w > 12 || c.length < 2)) ? [] : c));
            add([...body, ...wings], pool);
        }));
        break;
    }
    case 'bomb':
        by.forEach((cards, r) => { if (r <= 12 && cards.length === 4) add(cards); });
        break;
    case 'rocket':
        if (by[13].length && by[14].length) add([by[13][0], by[14][0]]);
        break;
    default:
    }
    return moves;
}

const ALL_KINDS = ['single', 'pair', 'triple', 'triple1', 'triple2', 'straight', 'pairs', 'plane', 'plane1', 'plane2', 'bomb', 'rocket'];

// 今出せる形をすべて挙げる（analyzePlay の形に、翼にできる札の全部 wings を足したものの配列）
// 翼などの選び方は、代表的なものだけ。画面は、選んだ札を analyzePlay・whyNot で確かめる
export function legalPlays(hand, field, laizi = null) {
    if (laizi !== null && field?.kind !== 'rocket') return wildPlays(hand, field, laizi);
    const by = bucketOf(hand);
    let kinds = ALL_KINDS;
    if (field) {
        if (field.kind === 'rocket') return [];
        kinds = field.kind === 'bomb' ? ['bomb', 'rocket'] : [field.kind, 'bomb', 'rocket'];
    }
    const plays = [];
    kinds.forEach(kind => {
        movesOfKind(by, kind, field && kind === field.kind ? field.len : 1).forEach(({ cards, wings }) => {
            const play = analyzePlay(cards);
            if (play && beats(play, field)) plays.push({ ...play, wings });
        });
    });
    return plays;
}

// 今出せる形のどれかに入りうる札（翼にできる札も含む）
export function usableCards(hand, field, laizi = null) {
    const usable = new Set();
    legalPlays(hand, field, laizi).forEach(play => {
        // ワイルドがあるときは、翼の選び方が多いので、翼の付く形が出せるなら全部の札を選べるようにする
        if (laizi !== null && ['triple1', 'triple2', 'plane1', 'plane2'].includes(play.kind)) hand.forEach(card => usable.add(card));
        play.cards.forEach(card => usable.add(card));
        play.wings?.forEach(card => usable.add(card));
    });
    return usable;
}

// ---- 得点 ----

// 地主の叫んだ点 base・爆弾とロケットの数 bombs・春かどうか・地主が勝ったかから、1局の点を求める
export function settleScore({ base, bombs = 0, spring = false, landlordWon }) {
    const multiplier = 2 ** bombs * (spring ? 2 : 1);
    const unit = base * multiplier;
    return { multiplier, unit, landlord: (landlordWon ? 2 : -2) * unit, farmer: landlordWon ? -unit : unit };
}

// ---- ゲーム ----

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, rounds, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== MIN_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, rounds: normalizeRounds(options.rounds) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        if (options.laizi === true) this.options.laizi = true;
        this.laizi = null;           // ワイルドの数字（使わないときは null）
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0
        }));
        this.firstStarter = Math.floor(this.random() * this.players.length);
        this.round = 0;
        this.redeals = 0;
        this.phase = 'bid';          // bid：叫ぶ / play：出す / end：終わり
        this.starter = 0;            // この局の叫び始め
        this.bidTurn = null;
        this.bids = [];              // 叫びの記録 [{ seat, points }]
        this.highBid = null;         // 今いちばん高い叫び { seat, points }
        this.bottom = [];            // 地主札
        this.landlord = null;
        this.base = 0;               // 地主の叫んだ点
        this.turn = null;
        this.field = null;           // 場の札（analyzePlay の形に seat を足したもの）
        this.passes = 0;             // 場の札が出てから続けたパスの数
        this.played = [];            // この局で表になった札
        this.plays = [0, 0, 0];      // この局で、席ごとに出した回数
        this.bombs = 0;              // この局に出た爆弾・ロケットの数
        this.winners = [];
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        this.deal();
    }

    isOver() {
        return this.phase === 'end';
    }

    get count() {
        return this.players.length;
    }

    // 今操作が必要な人
    actors() {
        if (this.phase === 'bid') return [this.bidTurn];
        if (this.phase === 'play') return [this.turn];
        return [];
    }

    isFarmer(seat) {
        return this.landlord !== null && seat !== this.landlord;
    }

    legalFor(seat) {
        if (this.phase !== 'play' || seat !== this.turn) return [];
        return legalPlays(this.players[seat].hand, this.field, this.laizi);
    }

    // 叫べる点（パスの 0 を含む）
    bidChoices() {
        const high = this.highBid?.points ?? 0;
        return [0, ...[1, 2, 3].filter(p => p > high)];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handler = { bid: { bid: this.bid }, play: { play: this.play, pass: this.pass } }[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key]; });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // { type: 'bid', points }：叫ぶ（0 はパス）。3点が出るか、全員が1回ずつ叫んだら、地主が決まる
    bid(seat, { points }) {
        if (seat !== this.bidTurn) return this.fail('あなたの叫ぶ番ではありません');
        if (!Number.isInteger(points) || !this.bidChoices().includes(points)) return this.fail('その点は叫べません');
        const player = this.players[seat];
        this.bids.push({ seat, points });
        if (points > 0) this.highBid = { seat, points };
        this.emit({ type: 'bid', seat, points });
        this.log(`${player.name}：${points === 0 ? 'パス' : `${points}点`}`);
        if (points === MAX_BID || this.bids.length === this.count) {
            if (this.highBid) this.decideLandlord();
            else this.allPassed();
        } else {
            this.bidTurn = (seat + 1) % this.count;
        }
        return true;
    }

    // { type: 'play', cards }：手番の人が札を出す
    play(seat, { cards }) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        const player = this.players[seat];
        if (!Array.isArray(cards) || cards.length === 0 || new Set(cards).size !== cards.length) return this.fail('出す札を選んでください');
        if (!cards.every(c => player.hand.includes(c))) return this.fail('持っていない札です');
        const { play, why } = readPlay(cards, this.field, this.laizi);
        if (why) return this.fail(why);

        player.hand = player.hand.filter(c => !cards.includes(c));
        this.played.push(...play.cards);
        this.plays[seat]++;
        this.field = { seat, ...play };
        this.passes = 0;
        const bomb = isBombLike(play);
        if (bomb) this.bombs++;
        const out = player.hand.length === 0;
        this.emit({ type: 'play', seat, cards: [...play.cards], shape: play.kind, bomb, out });
        this.log(`${player.name}：${play.cards.map(cardText).join(' ')}（${shapeText(play)}${wildText(play)}）`);
        if (out) this.finishRound(seat);
        else this.turn = (seat + 1) % this.count;
        return true;
    }

    // { type: 'pass' }：出さずに次の人へ。続けて2人がパスしたら場を流す
    pass(seat) {
        if (seat !== this.turn) return this.fail('あなたの番ではありません');
        if (!this.field) return this.fail('場に札がないときは、パスできません');
        this.passes++;
        this.emit({ type: 'pass', seat });
        this.log(`${this.players[seat].name}：パス`);
        if (this.passes >= this.count - 1) this.flush();
        else this.turn = (seat + 1) % this.count;
        return true;
    }

    // ---- 進行 ----

    // 配る。redeal：全員がパスしたための配り直し（局の数は増やさない）
    deal({ redeal = false } = {}) {
        if (!redeal) {
            this.round++;
            this.redeals = 0;
        }
        const deck = shuffle([...DECK], this.random);
        this.players.forEach((p, i) => { p.hand = sortCards(deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE)); });
        this.bottom = sortCards(deck.slice(this.count * HAND_SIZE));
        // ワイルドの数字は、配るたびに選ぶ（使わないときは乱数を進めない）
        if (this.options.laizi) this.laizi = Math.floor(this.random() * RANKS.length);
        this.starter = (this.firstStarter + this.round - 1 + this.redeals) % this.count;
        this.phase = 'bid';
        this.bidTurn = this.starter;
        this.bids = [];
        this.highBid = null;
        this.landlord = null;
        this.base = 0;
        this.turn = null;
        this.field = null;
        this.passes = 0;
        this.played = [];
        this.plays = [0, 0, 0];
        this.bombs = 0;
        if (!redeal) this.log(`第${this.round}局`);
        if (this.options.laizi) this.log(`ワイルドは${rankText(this.laizi)}`);
        this.emit({ type: 'deal', round: this.round, redeal, hands: this.hands() });
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    allPassed() {
        if (this.redeals < MAX_REDEALS) {
            this.log('全員がパスしたので、配り直します');
            this.emit({ type: 'redeal' });
            this.redeals++;
            this.deal({ redeal: true });
            return;
        }
        // 続けて配り直したあとは、最初の人が1点で地主になる
        this.highBid = { seat: this.starter, points: 1 };
        this.log(`${this.players[this.starter].name}が、1点で地主になります`);
        this.decideLandlord();
    }

    decideLandlord() {
        const { seat, points } = this.highBid;
        const player = this.players[seat];
        this.landlord = seat;
        this.base = points;
        player.hand = sortCards([...player.hand, ...this.bottom]);
        this.phase = 'play';
        this.turn = seat;
        this.emit({ type: 'landlord', seat, points, bottom: [...this.bottom], hands: this.hands() });
        this.log(`${player.name}が地主になりました（${points}点）。地主札：${this.bottom.map(cardText).join(' ')}`);
    }

    // 場を流す。最後に出した人から始める
    flush() {
        this.turn = this.field.seat;
        this.field = null;
        this.passes = 0;
        this.emit({ type: 'flush', leader: this.turn });
    }

    // 倍率（爆弾・ロケットの数だけ2倍。春があればさらに2倍）
    multiplierOf(spring = false) {
        return 2 ** this.bombs * (spring ? 2 : 1);
    }

    // seat が出し切って、局が終わった
    finishRound(seat) {
        const landlordWon = seat === this.landlord;
        const farmers = this.players.filter(p => p.id !== this.landlord).map(p => p.id);
        // 春：農民が1度も出さないまま地主が勝つ／地主が最初の1回しか出せないまま農民が勝つ
        const spring = landlordWon ? farmers.every(id => this.plays[id] === 0) : this.plays[this.landlord] === 1;
        const settled = settleScore({ base: this.base, bombs: this.bombs, spring, landlordWon });
        const multiplier = settled.multiplier;
        const delta = this.players.map(p => (p.id === this.landlord ? settled.landlord : settled.farmer));
        this.players.forEach(p => { p.score += delta[p.id]; });
        const result = {
            round: this.round, winner: seat, landlord: this.landlord, landlordWon, base: this.base,
            bombs: this.bombs, spring, multiplier, delta, scores: this.players.map(p => p.score),
            hands: this.hands()
        };
        this.phase = 'between';
        this.field = null;
        this.passes = 0;
        this.turn = null;
        this.emit({ type: 'roundEnd', ...result });
        this.log(`第${this.round}局の結果：${landlordWon ? '地主' : '農民'}の勝ち（${this.base}点×${multiplier}${spring ? '、春' : ''}）。`
            + this.players.map(p => `${p.name} ${delta[p.id] >= 0 ? '+' : ''}${delta[p.id]}`).join('、'));
        if (this.round >= this.options.rounds) this.endGame();
        else this.deal();
    }

    endGame() {
        this.phase = 'end';
        const best = Math.max(...this.players.map(p => p.score));
        this.winners = this.players.filter(p => p.score === best).map(p => p.id);
        this.emit({ type: 'end', winners: [...this.winners], scores: this.players.map(p => p.score) });
        this.log(`${this.winners.map(id => this.players[id].name).join('と')}の勝ちです`);
    }

    // ---- 道具 ----

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        return {
            phase: this.phase === 'between' ? 'play' : this.phase,
            round: this.round,
            rounds: this.options.rounds,
            ...(this.options.laizi ? { laizi: this.laizi } : {}),
            starter: this.starter,
            bidTurn: this.phase === 'bid' ? this.bidTurn : null,
            bids: this.bids.map(b => ({ ...b })),
            highBid: this.highBid ? { ...this.highBid } : null,
            landlord: this.landlord,
            base: this.base,
            bombs: this.bombs,
            multiplier: this.multiplierOf(),
            bottom: this.landlord === null ? null : [...this.bottom],
            turn: this.turn,
            field: this.field ? { ...this.field, cards: [...this.field.cards] } : null,
            passes: this.passes,
            plays: [...this.plays],
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                role: this.landlord === null ? null : p.id === this.landlord ? 'landlord' : 'farmer'
            }))
        };
    }

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event, state: this.publicState() });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    // 保存する形（参加者・設定・操作の記録）。オンライン対戦のサーバーもこの形で保存する
    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    // 操作の記録から同じゲームを作り直す
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}
