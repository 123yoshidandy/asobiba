/**
 * カナスタ（2人用）のゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（配り方・山札の並びはシードから決まる）
 *
 * カードは「数字・マーク・デッキ番号」の3文字（例：'AS0'・'7H1'・'TD0'）。数字は A 2〜9 T J Q K（T は10）。マークは S♠・H♥・D♦・C♣。
 * ジョーカーは 'XJ0'〜'XJ3'（数字 X）。2組＋ジョーカー4枚の108枚。同じ数字・マークの札が2枚あるので、デッキ番号で区別する。席は 0 と 1 の2人。
 *
 * ルール（遊び方は README.md にも書いた。決めたことと簡略化した点もそこにまとめてある）
 * - 各自に15枚を配り、1枚を表にして捨て札の始まりにし、残りを山札にする。配る人は1ラウンドごとに交代し、配る人でない人から始める
 * - 自分の番：①山札から1枚引く、または、捨て札の山をまるごと取る → ②手札を組（メルド）にして出す（何回でも） → ③1枚捨てて、番を終える
 * - 組：同じ数字の札を3枚以上。2とジョーカーはワイルド（何の数字の代わりにもなる）で、ワイルドは組の半分未満（ワイルド < 本物）かつ3枚まで。
 *   同じ数字の組は1つだけで、あとから足していく。3は組にできない（黒の3は捨てる札、赤の3は配られたり引いたりしたら自動で出る）
 * - カナスタ：7枚以上の組。ワイルドなしなら「ナチュラル」で500点、ワイルドを含めば300点のボーナス
 * - はじめの組（初メルド）：そのラウンドで最初に組を出す番は、出した札の点の合計が、持ち点で決まる点以上でないといけない
 *   （持ち点がマイナスなら15点・0〜1499点なら50点・1500〜2999点なら90点・3000点以上なら120点）
 * - 捨て札の山を取る：いちばん上の札が、黒の3・ワイルドなら取れない（止め）。山にワイルドが入っているか、自分がまだ組を出していないときは「凍結」で、
 *   手札のナチュラル2枚以上と上の札で新しい組を作るときだけ取れる。凍結していなければ、自分の組に上の札を足すか、手札の2枚以上と新しい組を作って取れる。
 *   取った山は、上の札を組に使い、残りは手札に入る。そのあと、ふつうに組を出したり、捨てたりする
 * - 上がり：手札がなくなる（組にしきるか、最後の1枚を捨てる）。カナスタが1つもないと上がれない（手札を0枚・1枚にするような出し方も、カナスタがなければできない）。上がるとラウンドが終わる
 * - 山札がなくなったら、次の番になるときにラウンドが終わる
 * - 点：出した組の札の点・カナスタのボーナス・赤の3（1枚100点、4枚そろうと800点。組を1つも出していなければマイナス）・上がりのボーナス100点を足し、
 *   手札に残った札の点を引く。札の点は、ジョーカー50・2と A は20・8〜K は10・4〜7 と黒の3は5
 * - 先に目標の点に着いた人の勝ち（ラウンドの終わりに判定する。2人とも着いたら多いほう。同点なら次のラウンドへ）
 *
 * ハンド・アンド・フット（options.variant = 'handfoot'。ないものは、ふつうのカナスタ）
 * - 3組＋ジョーカー6枚の162枚。手札11枚と、裏向きの「フット」11枚を配る。番の初めに2枚引く
 * - 手札をなくすと、フットを手札にする（組に出しきったら、そのまま番を続ける。最後の1枚を捨てたら、次の番から）。フットの赤の3は、取ったときに出して引き直す
 * - 山は、上の札と同じ数字のナチュラル2枚以上を持つときに、上から7枚までを取る。上の札は、はじめの組の点に数えない
 * - 上がるには、フットを使っていて、ワイルドなしとワイルド入りのカナスタが1つずつ必要
 * - 4ラウンド。はじめの組は、ラウンドの順に50・90・120・150点。合計の多い人の勝ち（同点ならもう1ラウンド）
 * - 赤の3は1枚100点（組がなければマイナス。取らなかったフットに残った分もマイナス）
 *
 * 簡略化したこと（README.md の「簡略化したこと」と同じ）
 * - 引くのは1枚（本来の2人用は2枚）／黒の3の組（上がるときだけ）・隠しの上がり（コンシールド）・閉じたカナスタの区別・「取れる山」の細かい条件は入れない
 * - 最初の上札が、ワイルドか3だったら、山の底に戻して、次の札をめくる
 * - 山札が尽きたときは、山を取れても取らずにラウンドを終える
 */

import { createSeed, createRandom, shuffle } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;
export const HAND_SIZE = 15;
export const HF_HAND_SIZE = 11;          // ハンド・アンド・フット：手札とフットの枚数
export const HF_ROUNDS = 4;
export const HF_DRAW = 2;
export const HF_TAKE = 7;                // 山から取る枚数の上限
export const HF_MIN_MELDS = [50, 90, 120, 150];
export const SUITS = ['S', 'H', 'D', 'C'];
export const RANK_CHARS = 'A23456789TJQK';
export const MELD_RANKS = ['A', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'];   // 組にできる数字（3 と 2・ジョーカーは入らない）
export const DECK = [0, 1].flatMap(copy => SUITS.flatMap(s => [...RANK_CHARS].map(r => `${r}${s}${copy}`)))
    .concat([0, 1, 2, 3].map(n => `XJ${n}`));
export const HF_DECK = [0, 1, 2].flatMap(copy => SUITS.flatMap(s => [...RANK_CHARS].map(r => `${r}${s}${copy}`)))
    .concat([0, 1, 2, 3, 4, 5].map(n => `XJ${n}`));
const ALL_CARDS = new Set(HF_DECK); // カナスタの札も、すべてこの中にある
export const VARIANTS = { canasta: 'カナスタ', handfoot: 'ハンド&フット' };
export const normalizeVariant = (variant) => (variant === 'handfoot' ? 'handfoot' : 'canasta');
export const TARGET_CHOICES = [1500, 3000, 5000];
export const DEFAULT_TARGET = 3000;
export const CANASTA_SIZE = 7;           // カナスタになる枚数
export const NATURAL_CANASTA = 500;      // ナチュラルのカナスタのボーナス
export const MIXED_CANASTA = 300;        // ワイルドを含むカナスタのボーナス
export const OUT_BONUS = 100;            // 上がりのボーナス
export const RED3_BONUS = 100;           // 赤の3（1枚）
export const RED3_ALL_BONUS = 800;       // 赤の3（4枚）
export const MAX_WILDS = 3;              // 1つの組に入れられるワイルドの上限
const MAX_LOGS = 400;
const MAX_EVENTS = 150;
const MAX_GROUPS = 12;
const MAX_GROUP_CARDS = 20;
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { draw: [], takePile: ['groups'], meld: ['groups'], discard: ['card'] };

const SUIT_MARKS = { S: '♠', H: '♥', D: '♦', C: '♣' };

export const isCard = (card) => typeof card === 'string' && ALL_CARDS.has(card);
export const rankOf = (card) => card[0];
export const suitOf = (card) => card[1];
export const isJoker = (card) => card[0] === 'X';
export const isWild = (card) => card[0] === '2' || card[0] === 'X';
export const isRed3 = (card) => card[0] === '3' && (card[1] === 'H' || card[1] === 'D');
export const isBlack3 = (card) => card[0] === '3' && (card[1] === 'S' || card[1] === 'C');
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0] === 'X' ? 'JK' : card[0]);
export const cardText = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_MARKS[card[1]]}${rankLabel(card)}`);
export const rankText = (rank) => (rank === 'T' ? '10' : rank);

// 札の点（ジョーカー50・2と A は20・8〜K は10・4〜7 と黒の3は5。赤の3は手札に残らない）
export function cardPoints(card) {
    const r = card[0];
    if (r === 'X') return 50;
    if (r === '2' || r === 'A') return 20;
    if (r === '3') return isRed3(card) ? 100 : 5;
    if ('89TJQK'.includes(r)) return 10;
    return 5;
}
export const handPoints = (cards) => cards.reduce((sum, c) => sum + cardPoints(c), 0);

// 手札の並び：数字順（同じ数字はマークの順）か、マーク順。ワイルドはどちらでも最後に置く（2、ジョーカーの順）
const ORDER = 'A456789TJQK32X';
export function sortCards(cards, mode = 'rank') {
    const key = (c) => {
        const wild = isWild(c) ? 1 : 0;
        const r = ORDER.indexOf(c[0]);
        const s = SUITS.indexOf(c[1]);
        return wild ? [1, r, s, c[2]] : mode === 'suit' ? [0, s, r, c[2]] : [0, r, s, c[2]];
    };
    return [...cards].sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        for (let i = 0; i < 4; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
        return 0;
    });
}

export const normalizeTarget = (target) => (TARGET_CHOICES.includes(Number(target)) ? Number(target) : DEFAULT_TARGET);

// ---- 組 ----

export const meldCounts = (meld) => {
    const wilds = meld.cards.filter(isWild).length;
    return { wilds, naturals: meld.cards.length - wilds };
};
export const isCanasta = (meld) => meld.cards.length >= CANASTA_SIZE;
export const isNaturalCanasta = (meld) => isCanasta(meld) && meldCounts(meld).wilds === 0;
export const meldPoints = (meld) => handPoints(meld.cards);
export const canastaBonus = (meld) => (!isCanasta(meld) ? 0 : isNaturalCanasta(meld) ? NATURAL_CANASTA : MIXED_CANASTA);

// 組の形として正しいか（3枚以上・ワイルドは本物より少なく3枚まで）。正しくなければ理由の文を返す
export function meldProblem(meld) {
    const { wilds, naturals } = meldCounts(meld);
    if (meld.cards.length < 3) return `${rankText(meld.rank)}の組は、3枚以上にします`;
    if (wilds >= naturals) return 'ワイルドは、組の半分より少なくします';
    if (wilds > MAX_WILDS) return `ワイルドは、1つの組に${MAX_WILDS}枚までです`;
    return null;
}

// はじめの組に必要な点（持ち点で決まる）
export function minMeldFor(score) {
    if (score < 0) return 15;
    if (score < 1500) return 50;
    if (score < 3000) return 90;
    return 120;
}

const copyMelds = (melds) => melds.map(m => ({ rank: m.rank, cards: [...m.cards] }));

/**
 * 組を出せるかを調べる（Game の外でも、画面・CPU から使えるように分けてある）
 * ctx：{ hand, melds, minMeld, top }。melds は今の自分の組（{ rank, cards }[]）、top は山を取るときの上の札（なければ null）
 * groups：{ rank, cards }[]。cards は手札の札（山を取るときは、top は入れない。top は top の数字の組に自動で足す）
 * 返す値：{ ok: true, melds（出したあとの組）, used（手札から出した札）, points（今回出した札の点）} か { ok: false, error }
 */
export function evaluateMeld({ hand, melds, minMeld, top = null, hf = false }, groups) {
    const no = (error) => ({ ok: false, error });
    if (!Array.isArray(groups) || groups.length === 0 || groups.length > MAX_GROUPS) return no('出す組がありません');
    const used = new Set();
    const ranks = new Set();
    const next = copyMelds(melds);
    let points = 0;
    for (const g of groups) {
        if (!g || typeof g !== 'object' || typeof g.rank !== 'string' || !MELD_RANKS.includes(g.rank)
            || !Array.isArray(g.cards) || g.cards.length > MAX_GROUP_CARDS) return no('組の形が正しくありません');
        if (ranks.has(g.rank)) return no('同じ数字の組は、1つにまとめます');
        ranks.add(g.rank);
        const cards = [];
        for (const c of g.cards) {
            if (!isCard(c) || !hand.includes(c)) return no('持っていない札です');
            if (used.has(c)) return no('同じ札を2回使えません');
            used.add(c);
            if (!isWild(c) && c[0] !== g.rank) return no('数字の違う札が入っています');
            cards.push(c);
            points += cardPoints(c);
        }
        if (top && g.rank === top[0]) {
            cards.push(top);
            points += cardPoints(top);
        }
        let meld = next.find(m => m.rank === g.rank);
        if (meld) meld.cards.push(...cards);
        else {
            meld = { rank: g.rank, cards };
            next.push(meld);
        }
        const problem = meldProblem(meld);
        if (problem) return no(problem);
    }
    if (top && !ranks.has(top[0])) return no('取る札を使う組がありません');
    const counted = hf && top ? points - cardPoints(top) : points;
    if (melds.length === 0 && counted < minMeld) return no(`はじめの組は、${minMeld}点以上にします（今 ${counted}点）`);
    return { ok: true, melds: next, used: [...used], points };
}

/**
 * 山を取れるかを調べる。top が山の一番上、pile が山全体
 * 返す値：{ ok: true, frozen } か { ok: false, error }
 */
export function pileProblem({ pile, melds }) {
    const top = pile.at(-1);
    if (top === undefined) return '捨て札がありません';
    if (isBlack3(top) || isRed3(top)) return '黒の3が上にあるので、山は取れません';
    if (isWild(top)) return 'ワイルドが上にあるので、山は取れません';
    return null;
}

// 山が凍結しているか（山にワイルドが入っている、または、自分がまだ組を出していない）
export const isFrozen = (pile, melds) => melds.length === 0 || pile.some(isWild);

// 山を取るときの組の決まり（凍結しているときは、手札のナチュラル2枚以上と新しい組を作る）。groups は evaluateMeld と同じ
export function pileTakeProblem({ pile, melds, hf = false }, groups) {
    const top = pile.at(-1);
    const first = pileProblem({ pile, melds });
    if (first) return first;
    const group = Array.isArray(groups) ? groups.find(g => g && g.rank === top[0]) : null;
    if (!group) return '取る札を使う組がありません';
    const existing = melds.find(m => m.rank === top[0]);
    if (hf) {
        const natural = Array.isArray(group.cards) ? group.cards.filter(c => typeof c === 'string' && !isWild(c)) : [];
        return natural.length >= 2 ? null : '手札のナチュラル（ワイルドでない札）2枚と、上の札を組に出します';
    }
    if (isFrozen(pile, melds)) {
        if (existing) return '凍結中は、すでに組のある数字の札では山を取れません';
        // ナチュラルが2枚あれば、同じ組にワイルドを足してもよい（足した点は、はじめの組の点に数える）
        const natural = Array.isArray(group.cards) ? group.cards.filter(c => typeof c === 'string' && !isWild(c)) : [];
        if (natural.length < 2) return '山が凍結しているので、手札のナチュラル（ワイルドでない札）2枚と上の札で組を作ります';
    } else if (!existing && (!Array.isArray(group.cards) || group.cards.length < 2)) {
        return '上の札と、手札の2枚以上で、新しい組を作ります';
    }
    return null;
}

/**
 * 選んだ札から、出す組を作る（画面で使う）。naturals は数字ごとにまとめ、ワイルドは足りない組から割り振る
 * cards：選んだ札、melds：今の自分の組、options：{ target: ワイルドを足す組の数字（ワイルドだけを選んだとき）, top: 山を取るときの上の札 }
 * 返す値：{ groups } か { error }
 */
export function autoGroups(cards, melds, { target = null, top = null } = {}) {
    const naturals = cards.filter(c => !isWild(c));
    const wilds = cards.filter(isWild);
    const byRank = new Map();
    for (const c of naturals) {
        if (!MELD_RANKS.includes(c[0])) return { error: `${isRed3(c) || isBlack3(c) ? '3' : rankText(c[0])}は、組にできません` };
        if (!byRank.has(c[0])) byRank.set(c[0], []);
        byRank.get(c[0]).push(c);
    }
    if (top && !byRank.has(top[0])) byRank.set(top[0], []);
    if (target && !byRank.has(target)) byRank.set(target, []);
    if (byRank.size === 0) return { error: 'どの組に足すか、組を押してください' };
    const assigned = new Map();
    const state = (rank) => {
        const m = melds.find(x => x.rank === rank);
        const own = byRank.get(rank).length + (top && top[0] === rank ? 1 : 0);
        const base = m ? meldCounts(m) : { naturals: 0, wilds: 0 };
        return { n: base.naturals + own, w: base.wilds + (assigned.get(rank) ?? 0), size: (m?.cards.length ?? 0) + own + (assigned.get(rank) ?? 0) };
    };
    for (let i = 0; i < wilds.length; i++) {
        const options = [...byRank.keys()].map(rank => ({ rank, ...state(rank) }))
            .filter(s => s.w + 1 < s.n && s.w + 1 <= MAX_WILDS);    // ワイルドを足したあとも、本物のほうが多い
        if (options.length === 0) {
            // どこにも足せない。いちばん本物が多い組に足して、判定に断らせる
            const rank = [...byRank.keys()].sort((a, b) => state(b).n - state(a).n)[0];
            assigned.set(rank, (assigned.get(rank) ?? 0) + 1);
            continue;
        }
        options.sort((a, b) => (target === b.rank) - (target === a.rank) || (a.size < 3 ? 0 : 1) - (b.size < 3 ? 0 : 1) || b.n - b.w - (a.n - a.w));
        const pick = options[0].rank;
        assigned.set(pick, (assigned.get(pick) ?? 0) + 1);
    }
    let w = 0;
    const groups = [...byRank.entries()].map(([rank, list]) => {
        const count = assigned.get(rank) ?? 0;
        const mine = [...list, ...wilds.slice(w, w + count)];
        w += count;
        return { rank, cards: mine };
    });
    return { groups };
}

// ---- 点の数え方 ----

// 1人分のラウンドの点の内訳
export function scoreHand({ melds, red3, hand, out, hf = false }) {
    const meldTotal = melds.reduce((sum, m) => sum + meldPoints(m), 0);
    const canasta = melds.reduce((sum, m) => sum + canastaBonus(m), 0);
    const redBase = !hf && red3.length === 4 ? RED3_ALL_BONUS : red3.length * RED3_BONUS;
    const red = melds.length > 0 ? redBase : -redBase;
    const outBonus = out ? OUT_BONUS : 0;
    const left = handPoints(hand);
    return { meld: meldTotal, canasta, red3: red, out: outBonus, hand: left, total: meldTotal + canasta + red + outBonus - left };
}

// ハンド&フットで上がれる組：ワイルドなしとワイルド入りのカナスタが1つずつ
export const hasBothBooks = (melds) => melds.some(isNaturalCanasta) && melds.some(m => isCanasta(m) && !isNaturalCanasta(m));

/**
 * 手札が0・1枚になる出し方ができるか。できなければ理由の文（画面・CPU・ルールで同じ）
 * hf：ハンド&フット。inFoot：フットを使っている
 */
export function outProblem({ melds, restCount, hf = false, inFoot = false }) {
    if (restCount > 1) return null;
    if (!hf) return melds.some(isCanasta) ? null : 'カナスタがないと、手札を0枚・1枚にはできません';
    if (!inFoot || hasBothBooks(melds)) return null;
    return '上がるには、ワイルドなしとワイルド入りのカナスタが1つずつ必要です';
}

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, target, cpuLevel }
    constructor(players, options = {}) {
        if (players.length !== 2) throw new Error('人数は2人です');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, target: normalizeTarget(options.target) };
        // オンライン対戦の CPU の強さ（ルールには関わらない。保存して、読み込んだあとも同じ強さで続ける）
        if (typeof options.cpuLevel === 'string') this.options.cpuLevel = options.cpuLevel;
        if (options.variant === 'handfoot') this.options.variant = 'handfoot'; // ないもの（古い保存）は、ふつうのカナスタ
        this.hf = this.options.variant === 'handfoot';
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({
            id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, hand: [], score: 0, melds: [], red3: [], foot: [], inFoot: false
        }));
        this.round = 0;
        this.phase = 'draw';         // draw：引く（か山を取る） / meld：組を出す・捨てる / end：終わり
        this.turn = 0;
        this.dealer = 0;
        this.stock = [];             // 山札（上は末尾）
        this.pile = [];              // 捨て札の山（一番上は末尾）
        this.known = [];             // 山から取って、まだ手札にある札（相手が知っている）
        this.thrown = [];            // 各自がこのラウンドに捨てた札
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

    // 今操作が必要な人
    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false
    // 断る操作は状態を変えない（判定をすべて先に行い、受け付けが決まってから変える）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!this.players[playerId]) return this.fail('参加していません');
        if (!command || typeof command !== 'object') return this.fail('操作が正しくありません');
        const handlers = { draw: { draw: this.draw, takePile: this.takePile }, meld: { meld: this.meld, discard: this.discard } };
        const handler = handlers[this.phase]?.[command.type];
        if (!handler || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
            return this.fail(this.phase === 'draw' ? 'まず、山札から引くか、捨て札の山を取ります' : '組を出すか、1枚捨てます');
        }
        if (playerId !== this.turn) return this.fail('あなたの番ではありません');
        if (!handler.call(this, playerId, command)) return false;
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => {
            if (command[key] === undefined) return;
            // groups は、判定を通った形だけを記録する（余計な項目を残さない）
            recorded[key] = key === 'groups' ? command.groups.map(g => ({ rank: g.rank, cards: [...g.cards] })) : command[key];
        });
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    // そのラウンドの、はじめの組の点
    minMeld(player) {
        return this.hf ? HF_MIN_MELDS[Math.min(this.round, HF_ROUNDS) - 1] : minMeldFor(player.score);
    }

    // 手札がなくなった：フットがあれば手札にする。なければ上がり
    emptied(seat) {
        const player = this.players[seat];
        if (!this.hf || player.inFoot) {
            this.goOut(seat);
            return false;
        }
        const reds = [];
        const cards = [];
        for (const c of player.foot) {
            if (!isRed3(c)) {
                cards.push(c);
                continue;
            }
            player.red3.push(c);
            reds.push(c);
            const drawn = this.drawNonRed(seat);
            reds.push(...drawn.reds);
            if (drawn.card) cards.push(drawn.card);
        }
        player.foot = [];
        player.inFoot = true;
        player.hand = sortCards(cards);
        this.emit({ type: 'foot', seat, cards: [...player.hand], reds });
        this.log(`${player.name}：フットを手札にしました`);
        reds.forEach(c => this.log(`${player.name}：赤の3（${cardText(c)}）が出ました`));
        return true;
    }

    // 手札に札を加える（並べ直す）
    addToHand(seat, cards) {
        this.players[seat].hand = sortCards([...this.players[seat].hand, ...cards]);
    }

    // 札を手札から取り除く
    release(seat, cards) {
        const gone = new Set(cards);
        this.players[seat].hand = this.players[seat].hand.filter(c => !gone.has(c));
        this.known[seat] = this.known[seat].filter(c => !gone.has(c));
    }

    // 山札から、赤の3でない札を1枚引く（赤の3は、その場で出して、引き直す）。引けなければ null
    drawNonRed(seat) {
        const reds = [];
        let card = null;
        while (this.stock.length > 0) {
            const c = this.stock.pop();
            if (isRed3(c)) {
                this.players[seat].red3.push(c);
                reds.push(c);
                continue;
            }
            card = c;
            break;
        }
        return { card, reds };
    }

    // { type: 'draw' }：山札から1枚引く
    draw(seat) {
        const player = this.players[seat];
        if (this.stock.length === 0) return this.fail('山札がありません');
        if (this.hf) return this.drawTwo(seat);
        const { card, reds } = this.drawNonRed(seat);
        if (card) this.addToHand(seat, [card]);
        this.phase = 'meld';
        this.emit({ type: 'draw', seat, card, reds });
        this.log(`${player.name}：山札から引きました`);
        reds.forEach(c => this.log(`${player.name}：赤の3（${cardText(c)}）が出ました`));
        // 赤の3で山札が尽きて、引ける札がなかったら、そのままラウンドを終える（手札が1枚でカナスタがないと、捨てられなくなるため）
        if (!card) this.finishRound(null);
        return true;
    }

    // ハンド&フット：2枚引く（山札が足りなければ、引ける分だけ）
    drawTwo(seat) {
        const player = this.players[seat];
        const cards = [];
        const reds = [];
        for (let i = 0; i < HF_DRAW; i++) {
            const drawn = this.drawNonRed(seat);
            reds.push(...drawn.reds);
            if (drawn.card) cards.push(drawn.card);
        }
        if (cards.length > 0) this.addToHand(seat, cards);
        this.phase = 'meld';
        this.emit({ type: 'draw', seat, card: null, cards, reds });
        this.log(`${player.name}：山札から${cards.length}枚引きました`);
        reds.forEach(c => this.log(`${player.name}：赤の3（${cardText(c)}）が出ました`));
        if (cards.length === 0) this.finishRound(null);
        return true;
    }

    // 山を取るときの組の判定（取る前に、状態を変えずに調べる）
    checkTakePile(seat, groups) {
        const player = this.players[seat];
        const problem = pileTakeProblem({ pile: this.pile, melds: player.melds, hf: this.hf }, groups);
        if (problem) return { ok: false, error: problem };
        const top = this.pile.at(-1);
        const result = evaluateMeld({ hand: player.hand, melds: player.melds, minMeld: this.minMeld(player), top, hf: this.hf }, groups);
        if (!result.ok) return result;
        // 取ったあとの手札（山の残りが入る）
        const rest = player.hand.length - result.used.length + this.takeCount() - 1;
        const guard = this.outGuard(seat, result.melds, rest);
        return guard ? { ok: false, error: guard } : result;
    }

    // 手札が0・1枚になる出し方は、上がれる組があるときだけ
    outGuard(seat, melds, restCount) {
        return outProblem({ melds, restCount, hf: this.hf, inFoot: this.players[seat].inFoot });
    }

    // 山を取るときに、取る枚数
    takeCount() {
        return this.hf ? Math.min(HF_TAKE, this.pile.length) : this.pile.length;
    }

    // { type: 'takePile', groups }：捨て札の山をまるごと取って、上の札を使う組を出す
    takePile(seat, { groups }) {
        const player = this.players[seat];
        const result = this.checkTakePile(seat, groups);
        if (!result.ok) return this.fail(result.error);
        const count = this.takeCount();
        const pile = this.pile.slice(this.pile.length - count);
        const top = pile.at(-1);
        this.pile = this.pile.slice(0, this.pile.length - count);
        const others = pile.slice(0, -1);
        this.release(seat, result.used);
        this.addToHand(seat, others);
        this.known[seat].push(...others);
        player.melds = result.melds;
        this.phase = 'meld';
        this.emit({ type: 'takePile', seat, pile, top, melded: [...result.used, top], points: result.points });
        this.log(`${player.name}：捨て札の山（${pile.length}枚）を取りました`);
        if (player.hand.length === 0) this.emptied(seat);
        return true;
    }

    // { type: 'meld', groups }：手札から組を出す（新しい組を作るか、すでにある組に足す）
    meld(seat, { groups }) {
        const player = this.players[seat];
        const result = evaluateMeld({ hand: player.hand, melds: player.melds, minMeld: this.minMeld(player) }, groups);
        if (!result.ok) return this.fail(result.error);
        const guard = this.outGuard(seat, result.melds, player.hand.length - result.used.length);
        if (guard) return this.fail(guard);
        this.release(seat, result.used);
        player.melds = result.melds;
        this.emit({ type: 'meld', seat, melded: [...result.used], points: result.points });
        const canastas = result.melds.filter(isCanasta).length;
        this.log(`${player.name}：${result.used.length}枚を出しました（${result.points}点${canastas > 0 ? `・カナスタ ${canastas}` : ''}）`);
        if (player.hand.length === 0) this.emptied(seat);
        return true;
    }

    // { type: 'discard', card }：札を1枚捨てて、番を終える
    discard(seat, { card }) {
        const player = this.players[seat];
        if (!isCard(card) || !player.hand.includes(card)) return this.fail('持っていない札です');
        if (player.hand.length === 1 && this.outGuard(seat, player.melds, 0)) {
            return this.fail(this.hf ? this.outGuard(seat, player.melds, 0) : 'カナスタがないと、上がれません');
        }
        this.release(seat, [card]);
        this.pile.push(card);
        this.thrown[seat].push(card);
        this.emit({ type: 'discard', seat, card });
        this.log(`${player.name}：${cardText(card)}を捨てました`);
        // 手札の最後の1枚を捨てた：フットがあれば取って番を終える。なければ上がり
        if (player.hand.length > 0 || this.emptied(seat)) this.nextTurn(seat);
        return true;
    }

    // ---- 進行 ----

    deal() {
        this.round++;
        const deck = shuffle([...(this.hf ? HF_DECK : DECK)], this.random);
        this.players.forEach(p => {
            p.hand = [];
            p.melds = [];
            p.red3 = [];
            p.foot = [];
            p.inFoot = false;
        });
        for (let i = 0; i < (this.hf ? HF_HAND_SIZE : HAND_SIZE); i++) this.players.forEach(p => p.hand.push(deck.pop()));
        if (this.hf) for (let i = 0; i < HF_HAND_SIZE; i++) this.players.forEach(p => p.foot.push(deck.pop()));
        this.stock = deck;
        // 配られた赤の3は出して、引き直す
        this.players.forEach(p => {
            for (let i = 0; i < p.hand.length; i++) {
                if (!isRed3(p.hand[i])) continue;
                p.red3.push(p.hand[i]);
                let replacement = null;
                while (this.stock.length > 0) {
                    const c = this.stock.pop();
                    if (isRed3(c)) {
                        p.red3.push(c);
                        continue;
                    }
                    replacement = c;
                    break;
                }
                if (replacement) p.hand[i] = replacement;
                else p.hand.splice(i, 1);
                i--;
            }
            p.hand = sortCards(p.hand);
        });
        // 最初の上札：ワイルドと3は、山の底に戻して、次の札をめくる
        const first = [];
        let up = null;
        while (this.stock.length > 0) {
            const c = this.stock.pop();
            if (isWild(c) || c[0] === '3') {
                first.push(c);
                continue;
            }
            up = c;
            break;
        }
        this.stock.unshift(...first);
        this.pile = up ? [up] : [];
        this.known = this.players.map(() => []);
        this.thrown = this.players.map(() => []);
        this.dealer = this.round % 2;          // 1ラウンド目は席1が配る（席0が先に動く）
        this.turn = 1 - this.dealer;
        this.phase = 'draw';
        this.log(`第${this.round}ラウンド`);
        this.emit({ type: 'deal', round: this.round, hands: this.hands() });
    }

    hands() {
        return this.players.map(p => [...p.hand]);
    }

    nextTurn(seat) {
        this.turn = 1 - seat;
        this.phase = 'draw';
        if (this.stock.length === 0) {
            this.finishRound(null);
            return;
        }
        this.emit({ type: 'turn', seat: this.turn });
    }

    // 手札がなくなって、上がった
    goOut(seat) {
        this.log(`${this.players[seat].name}：上がりました`);
        this.finishRound(seat);
    }

    // ラウンドを終える：点を数えて足し、目標に着いていれば終わり、そうでなければ次のラウンドを配る
    finishRound(out) {
        // 取らなかったフットの札も、手札と同じく引く
        const detail = this.players.map(p => ({ ...scoreHand({ melds: p.melds, red3: p.red3, hand: [...p.hand, ...p.foot], out: p.id === out, hf: this.hf }), score: 0 }));
        this.players.forEach((p, i) => {
            p.score += detail[i].total;
            detail[i].score = p.score;
        });
        const result = {
            type: 'roundEnd', round: this.round, out, detail,
            hands: this.players.map(p => sortCards([...p.hand, ...p.foot])),
            scores: this.players.map(p => p.score)
        };
        this.emit(result);
        this.log(out === null
            ? `第${this.round}ラウンドは、山札がなくなって終わりました`
            : `第${this.round}ラウンド：${this.players[out].name}が上がりました`);
        detail.forEach((d, i) => this.log(`${this.players[i].name}：${d.total >= 0 ? '+' : ''}${d.total}点（合計 ${d.score}点）`));
        const reached = this.players.filter(p => p.score >= this.options.target);
        const best = Math.max(...this.players.map(p => p.score));
        const decided = this.hf ? this.round >= HF_ROUNDS : reached.length > 0;
        if (decided && this.players.filter(p => p.score === best).length === 1) this.endGame();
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

    // 山の様子（上の札・取れるか・凍結）
    pileState(seat = this.turn) {
        const top = this.pile.at(-1) ?? null;
        const melds = this.players[seat]?.melds ?? [];
        const blocked = top === null || pileProblem({ pile: this.pile, melds }) !== null;
        return { top, count: this.pile.length, blocked, wild: this.pile.some(isWild) };
    }

    // 全員に見せてよい状態（イベントに付けて、画面がその時点の様子を描けるようにする）
    publicState() {
        const pile = this.pileState();
        return {
            phase: this.phase,
            round: this.round,
            target: this.options.target,
            turn: this.turn,
            dealer: this.dealer,
            stockCount: this.stock.length,
            pileTop: pile.top,
            pileCount: pile.count,
            pileWild: pile.wild,
            ...(this.hf && { variant: 'handfoot' }),
            players: this.players.map(p => ({
                id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, score: p.score,
                melds: copyMelds(p.melds), red3: [...p.red3], minMeld: this.minMeld(p),
                known: [...(this.known[p.id] ?? [])], thrown: [...(this.thrown[p.id] ?? [])],
                ...(this.hf && { footCount: p.foot.length, inFoot: p.inFoot })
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
