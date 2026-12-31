/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 手の強さ（strengthOf）：5枚の手が、ランダムな5枚の手の何割に勝つか（0〜1）。役ごとの出やすさの表に、役の中の数字の大きさを足して出す
 * - 交換の前は、その手が交換でどこまで伸びるか（見込み）で判断する（planDraw：捨てる札の組み合わせごとに、山札から引いた手の強さの平均を調べる）
 * - 相手に勝つ確率（equity）は、相手ごとに「自分が上回る確率」を掛け合わせて出し、ポットオッズ（コールに出す額 ÷ コールしたあとのポット）と比べる
 *
 * - easy（やさしい）は、いまの手の強さだけで素直に動く（強ければ賭ける・弱ければ降りる。ポットオッズは見ない）。半分より多くは、でたらめな手を打つ（60%）
 *   交換は、ペアなどを残す決まりきったやり方
 * - normal（ふつう）は、ポットオッズと手の強さで判断する。相手は「ふつうの手」とみなす（何枚替えたかや賭け方は読まない）。判断に少し揺れがある
 *   交換は、ペアなどを残す決まりきったやり方
 * - strong（つよい）は、ふつうに加えて、相手が何枚替えたか・賭けてきたかから相手の手を読み、交換は見込みを数えて決める。
 *   よく上げる席の賭けや、替えないことが多い席の「そのまま」は軽く読み、めったに上げない席の賭けは強く読む（全員に見える記録だけを使う）。
 *   ときどきブラフ（弱い手での賭け）とスロー（強い手で、わざと控えめに見せる）を使う。ヒントは、ブラフもスローも打ち方の記録も使わない
 */

import { BADUGI_DRAWS, BADUGI_HAND, HAND_SIZE, SUITS, bestBadugi, deckFor, evaluate, isWild, lowValue, maxDraw, rankValue, ruleKey, sortCards } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { simple: true, wild: 0.6, ruleDraw: true },
    normal: { noise: 0.12, ruleDraw: true },
    strong: { samples: 48, model: true, bluff: 0.18, slow: 0.2, foldFactor: 1.5, raiseMargin: 0.3 }, // 割に合わないコールは早めに降り、上げるのは勝ちが固いときだけ
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    if (profile.model) view.habits = game.habits;
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (!game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, simplest(game.legalFor(seat)));
}

// ---- 手の強さ ----

// 役ごとの「それより弱い手の割合」（below）と「その役の割合」（width）。ワイルドの設定ごとに、5枚の手の全通りを数えた値
const TABLES = {
    none: { // 2,598,960 通り
        below: [0, 0.501177, 0.923746, 0.971274, 0.992402, 0.996327, 0.998292, 0.999733, 0.999973, 0.999987],
        width: [0.501177, 0.422569, 0.047528, 0.021128, 0.003925, 0.001965, 0.001441, 0.00024, 0.000014, 0.000013]
    },
    joker: { // 2,869,685 通り
        below: [0, 0.453897, 0.895788, 0.938842, 0.98668, 0.993835, 0.996554, 0.998837, 0.999924, 0.999987, 0.999995],
        width: [0.453897, 0.441891, 0.043054, 0.047838, 0.007155, 0.002719, 0.002283, 0.001087, 0.000063, 0.000008, 0.000005]
    },
    deuces: { // 2,598,960 通り
        below: [0, 0.307692, 0.779038, 0.815606, 0.95223, 0.976175, 0.981743, 0.986619, 0.99876, 0.999555, 0.999741],
        width: [0.307692, 0.471345, 0.036568, 0.136624, 0.023945, 0.005568, 0.004876, 0.01214, 0.000796, 0.000186, 0.000259]
    }
};

// 役の中の大きさ（0〜1）。決め手の最初の数字で見る
const within = (ev) => Math.min(1, Math.max(0, ((ev.tiebreak[0] ?? 2) - 2) / 12));

// 弱い手が勝つときのハイカードは、数字の組の順位で細かく分ける（ストレートでない5つの数字の組を、弱い順の札で並べる）
let lowRanks = null;
function lowIndex(tiebreak) {
    if (!lowRanks) {
        const keys = [];
        for (let mask = 0; mask < 1 << 13; mask++) {
            const values = [];
            for (let v = 14; v >= 2; v--) if (mask & (1 << (v - 2))) values.push(v);
            if (values.length !== HAND_SIZE || values[0] - values[4] === 4) continue;
            keys.push(values.reduce((k, v) => k * 15 + v, 0));
        }
        lowRanks = new Map(keys.sort((a, b) => a - b).map((key, i) => [key, i]));
    }
    return { index: lowRanks.get(tiebreak.reduce((k, v) => k * 15 + v, 0)) ?? 0, size: lowRanks.size };
}

export function strengthOf(ev, wild = 'none') {
    if (wild === 'badugi') return badugiStrength(ev);
    if (wild === 'low') {
        // 良い手（小さい手）ほど 1 に近い。役の出やすさは、ワイルドなしの表を使う
        const { below, width } = TABLES.none;
        if (ev.category === 0) {
            const { index, size } = lowIndex(ev.tiebreak);
            return 1 - width[0] * (index + 0.5) / size;
        }
        return Math.max(0, 1 - below[ev.category] - width[ev.category] * within(ev));
    }
    const { below, width } = TABLES[wild];
    return below[ev.category] + width[ev.category] * within(ev);
}

// バドゥーギの枚数ごとの割合（4枚の手の全270,725通りを数えた値）と、同じ枚数の中の順位（数の組を、小さいほうから数える）
const BADUGI_BELOW = [0, 0.010612, 0.366146, 0.936615];
const BADUGI_WIDTH = [0.010612, 0.355534, 0.570469, 0.063385];
const choose = (n, k) => { let v = 1; for (let i = 1; i <= k; i++) v = v * (n - k + i) / i; return n < k ? 0 : v; };

function badugiStrength(ev) {
    const size = ev.tiebreak.length;
    const index = ev.tiebreak.reduce((sum, v, i) => sum + choose(v - 1, size - i), 0);
    return BADUGI_BELOW[size - 1] + BADUGI_WIDTH[size - 1] * (1 - (index + 0.5) / choose(13, size));
}

export const strength = (hand, wild = 'none') => strengthOf(evaluate(hand, wild), wild);

// 「上位○%」（画面に出す）
export const topPercent = (s) => Math.max(1, Math.round((1 - s) * 100));

// ---- 勝つ確率 ----

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
// 自分の強さ s が、平均 mu・幅 w（mu±w に散らばる）の相手を上回る確率
const beat = (s, mu, w) => {
    const lo = Math.max(0, mu - w);
    const hi = Math.min(1, mu + w);
    return clamp((s - lo) / Math.max(1e-6, hi - lo), 0.01, 0.99);
};

// 交換のあとの「ふつうの手」の強さの平均と散らばり（交換のあとの手は、配られたままの手より強い）
const MU_GENERIC = 0.7;
const W_GENERIC = 0.38;

// ---- 交換 ----

// いまの手に、どの札を残して引くか。限り（limit）枚までの捨て方を全部試し、山札から引いた手が、n 人の相手に勝つ確率の平均が最大のものを選ぶ
// 相手は、交換のあとの「ふつうの手」（平均 MU_GENERIC）とみなす
// 戻り値：{ discard: 捨てる札, equity: 勝つ確率の平均, value: 強さの平均 }
export function planDraw(hand, random, samples, limit = maxDraw(hand), n = 1, mu = MU_GENERIC, w = W_GENERIC, wild = 'none') {
    const pool = deckFor(wild).filter(card => !hand.includes(card));
    // 捨てる枚数の少ない順に並べる（同じ見込みなら、残すほうを選ぶ）
    const masks = Array.from({ length: 32 }, (_, mask) => mask)
        .filter(mask => HAND_SIZE - popcount(mask) <= limit)
        .sort((a, b) => popcount(b) - popcount(a));
    const wins = masks.map(() => 0);
    const values = masks.map(() => 0);
    const keeps = masks.map(mask => hand.filter((_, i) => mask & (1 << i)));
    for (let s = 0; s < samples; s++) {
        // 先頭の limit 枚だけを入れ替える（部分的なシャッフル）。どの捨て方も、同じ引き方で比べる
        for (let i = 0; i < limit; i++) {
            const j = i + Math.floor(random() * (pool.length - i));
            [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        masks.forEach((_, k) => {
            const v = strength([...keeps[k], ...pool.slice(0, HAND_SIZE - keeps[k].length)], wild);
            values[k] += v;
            wins[k] += beat(v, mu, w) ** n;
        });
    }
    let best = 0;
    wins.forEach((win, k) => { if (win > wins[best] + 1e-9) best = k; });
    return { discard: hand.filter(card => !keeps[best].includes(card)), equity: wins[best] / samples, value: values[best] / samples };
}

function popcount(n) {
    let count = 0;
    for (; n; n >>= 1) count += n & 1;
    return count;
}

// 決まりきった交換（やさしい・ふつう）：役になっている札を残す。あと1枚で伸びる4枚（フラッシュ・つながった4枚）も残す
export function ruleDiscard(hand, wild = 'none') {
    const ev = evaluate(hand, wild);
    const discards = (keep) => hand.filter(c => !keep.includes(c));
    if (wild === 'low') return lowDiscard(hand, ev);
    // ワイルドがあるとき：ストレート以上（フォーカードを除く）はそのまま。それ以外は、ワイルドといちばん多い数字（なければ一番強い札）を残す
    const wilds = hand.filter(c => isWild(c, wild));
    if (wilds.length > 0) {
        if (ev.category >= 4 && ev.category !== 7) return [];
        const naturals = sortCards(hand.filter(c => !wilds.includes(c)));
        const same = naturals.map(card => naturals.filter(c => c[0] === card[0])).sort((a, b) => b.length - a.length)[0] ?? [];
        return discards([...wilds, ...same]);
    }
    if (ev.category >= 4 && ev.category !== 7) return []; // ストレート以上（フォーカードを除く）は、そのまま
    const byRank = new Map();
    hand.forEach(c => byRank.set(c[0], [...(byRank.get(c[0]) ?? []), c]));
    const groups = [...byRank.values()].sort((a, b) => b.length - a.length || rankValue(b[0]) - rankValue(a[0]));
    if (ev.category === 7 || ev.category === 3 || ev.category === 1) return discards(groups[0]);
    if (ev.category === 2) return discards([...groups[0], ...groups[1]]);
    for (const suit of SUITS) {
        const same = hand.filter(c => c[1] === suit);
        if (same.length === 4) return discards(same);
    }
    const values = [...new Set(hand.map(rankValue))].sort((a, b) => b - a);
    for (let i = 0; i + 3 < values.length; i++) {
        if (values[i] - values[i + 3] === 3) return discards(hand.filter(c => rankValue(c) <= values[i] && rankValue(c) >= values[i + 3]));
    }
    // 何もなければ、強い札を残す（Aがあれば A だけ、なければ上の2枚）
    const sorted = sortCards(hand);
    return discards(sorted[0][0] === 'A' ? [sorted[0]] : sorted.slice(0, 2));
}

// 弱い手が勝つときの決まりきった交換：9以下のハイカードはそのまま。ほかは、8以下の数字を1枚ずつ残し、大きい札から替える
function lowDiscard(hand, ev) {
    if (ev.category === 0 && ev.tiebreak[0] <= 9) return [];
    const keep = [];
    for (const card of [...hand].sort((a, b) => rankValue(a) - rankValue(b))) {
        if (rankValue(card) <= 8 && !keep.some(c => c[0] === card[0])) keep.push(card);
    }
    // 残した5枚がストレートやフラッシュなら、いちばん大きい札を外す
    if (keep.length === HAND_SIZE) keep.pop();
    return hand.filter(c => !keep.includes(c)).sort((a, b) => rankValue(b) - rankValue(a)).slice(0, maxDraw(hand));
}

// ---- バドゥーギの交換 ----

// 残りの交換の回数（今の回を含む）ごとの、残してよい札の上限と、4枚そろった手をそのまま持つ上限
const KEEP_TOP = { 3: 8, 2: 9, 1: 10 };
const PAT_TOP = { 3: 9, 2: 11, 1: 13 };

// 決まりきった交換：いちばん強い組のうち、小さい札を残す
export function badugiDiscard(hand, left) {
    const best = bestBadugi(hand);
    if (best.cards.length === BADUGI_HAND && best.values[0] <= PAT_TOP[left]) return [];
    const keep = best.cards.filter(c => lowValue(c) <= KEEP_TOP[left]);
    return hand.filter(c => !keep.includes(c));
}

// ---- つよいの読みで使う、速い版（bestBadugi・badugiDiscard と同じ答えを、配列や Set を作らずに出す） ----

// 札を番号にする：上の位が数（A は 0、K は 12）、下の2ビットがマーク
export const badugiCode = (card) => ((lowValue(card) - 1) << 2) | SUITS.indexOf(card[1]);

// 数の組（13ビット）ごとの、組の良さ（bestBadugi の score と同じ）と強さ（strength と同じ）。最初に使うときに作る
let badugiTables = null;
function buildBadugiTables() {
    const score = new Int32Array(1 << 13);
    const power = new Float64Array(1 << 13);
    for (let bits = 1; bits < 1 << 13; bits++) {
        const values = [];
        for (let v = 13; v >= 1; v--) if (bits & (1 << (v - 1))) values.push(v);
        if (values.length > BADUGI_HAND) continue;
        let s = values.length;
        for (let i = 0; i < BADUGI_HAND; i++) s = s * 15 + (i < values.length ? 14 - values[i] : 0);
        score[bits] = s;
        power[bits] = badugiStrength({ tiebreak: values });
    }
    return { score, power };
}

// 札の組（位置のビット）ごとの、使っている数とマーク（重なりがあれば数は 0）
const setRanks = new Int32Array(1 << BADUGI_HAND);
const setSuits = new Int32Array(1 << BADUGI_HAND);

// いちばん強い組を調べる。返すのは、組の位置のビット。数の組は setRanks に残る
export function badugiBestMask(codes) {
    const { score } = badugiTables ??= buildBadugiTables();
    let best = 0, top = 0;
    for (let i = 0, mask = 1; i < BADUGI_HAND; i++) {
        const rank = 1 << (codes[i] >> 2), suit = 1 << (codes[i] & 3);
        // i 番目の札を、これまでの組のそれぞれに足す（mask の小さい順になる。同じ良さなら、先の組を残す）
        for (let rest = 0; rest < 1 << i; rest++, mask++) {
            const ok = (rest === 0 || setRanks[rest] !== 0) && !(setRanks[rest] & rank) && !(setSuits[rest] & suit);
            setRanks[mask] = ok ? setRanks[rest] | rank : 0;
            setSuits[mask] = ok ? setSuits[rest] | suit : 0;
            if (ok && score[setRanks[mask]] > top) {
                top = score[setRanks[mask]];
                best = mask;
            }
        }
    }
    return best;
}

export const badugiPower = (mask) => badugiTables.power[setRanks[mask]];

// badugiDiscard と同じ決まりで、残す札の位置のビットを返す
export function badugiKeepMask(codes, left) {
    const best = badugiBestMask(codes);
    const ranks = setRanks[best];
    if (best === (1 << BADUGI_HAND) - 1 && ranks < 1 << PAT_TOP[left]) return best;
    let keep = 0;
    for (let i = 0; i < BADUGI_HAND; i++) if (best & (1 << i) && (codes[i] >> 2) < KEEP_TOP[left]) keep |= 1 << i;
    return keep;
}

// つよい：残し方を全部試し、残りの交換まで引いてみて、勝つ確率の平均がいちばん高いものを選ぶ
function planBadugi(hand, random, samples, left, n) {
    const pool = deckFor('none').filter(card => !hand.includes(card)).map(badugiCode);
    const masks = Array.from({ length: 1 << BADUGI_HAND }, (_, mask) => mask).sort((a, b) => popcount(b) - popcount(a));
    const keeps = masks.map(mask => hand.filter((_, i) => mask & (1 << i)));
    const codes = keeps.map(keep => keep.map(badugiCode));
    const wins = masks.map(() => 0);
    const need = BADUGI_HAND * left;
    const cards = new Int32Array(BADUGI_HAND);
    for (let s = 0; s < samples; s++) {
        for (let i = 0; i < need; i++) {
            const j = i + Math.floor(random() * (pool.length - i));
            const card = pool[i];
            pool[i] = pool[j];
            pool[j] = card;
        }
        for (let k = 0; k < codes.length; k++) {
            const keep = codes[k];
            let used = 0;
            for (let i = 0; i < BADUGI_HAND; i++) cards[i] = i < keep.length ? keep[i] : pool[used++];
            for (let rest = left - 1; rest > 0; rest--) {
                // 残す札を前に詰めて（順はそのまま）、足りない分を引く
                const mask = badugiKeepMask(cards, rest);
                let size = 0;
                for (let i = 0; i < BADUGI_HAND; i++) if (mask & (1 << i)) cards[size++] = cards[i];
                while (size < BADUGI_HAND) cards[size++] = pool[used++];
            }
            wins[k] += beat(badugiPower(badugiBestMask(cards)), BADUGI_MU[BADUGI_DRAWS], 0.16) ** n;
        }
    }
    let best = 0;
    wins.forEach((win, k) => { if (win > wins[best] + 1e-9) best = k; });
    return hand.filter(card => !keeps[best].includes(card));
}

// バドゥーギで、交換を重ねたあとの相手の手の強さの見込み（交換の回数ごと）
const BADUGI_MU = [0.5, 0.66, 0.76, 0.83];

// ---- 賭け ----

// 交換のあとの相手の手の強さの平均（何枚替えたかで見込む）と、交換の前の見込み
// （この CPU どうしで、替えた枚数ごとの交換後の強さの平均を測って決めた。交換のあとの手は、配られたままの手より強い）
const CHECK_DROP = 0.1;
export const MU_AFTER_DRAW = { 0: 0.97, 1: 0.8, 2: 0.78, 3: 0.7, 4: 0.66 };

// 相手の癖の読み（全員に見える記録 view.habits から出す。記録がないか、回数が少ないうちは、決まりどおりに読む）
// pat：1枚も替えない割合が patBase を超える席は、替えないことを強さのしるしとして軽く見る
// raise：よく上げる席の賭けは軽く見る。shown：上げて開いた手の強さの平均に、shownWeight 回分の決まりの読みを足して混ぜる
export const READ = { minDraws: 3, patPrior: 0.01, patWeight: 4, patBase: 0.1, minTurns: 12, raiseFrom: 0.55, raiseSpan: 0.25, tightFrom: 0.25, tightSpan: 0.15, tightMu: 0.9, minShown: 2, shownWeight: 3 };

export function patTrust(habit, t = READ) {
    if (!habit || habit.draws < t.minDraws) return 1;
    const rate = (habit.pats + t.patPrior * t.patWeight) / (habit.draws + t.patWeight);
    return Math.min(1, t.patBase / rate);
}

export function raiseTrust(habit, t = READ) {
    if (!habit || habit.turns < t.minTurns) return 1;
    return clamp(1 - (habit.raises / habit.turns - t.raiseFrom) / t.raiseSpan, 0, 1);
}

// 賭けてきた相手の強さの平均の見込み。mu は交換の枚数からの見込み、boosted は決まりの読みで強めた値
function bettorMu(habit, mu, boosted, key, t = READ) {
    let read = mu + (boosted - mu) * raiseTrust(habit, t);
    // めったに上げない席の賭けは、その分だけ強く見る
    if (habit && habit.turns >= t.minTurns) read += Math.max(0, t.tightMu - read) * clamp((t.tightFrom - habit.raises / habit.turns) / t.tightSpan, 0, 1);
    if (!habit || habit.shown.length < t.minShown) return read;
    const sum = habit.shown.reduce((total, hand) => total + strength(hand, key), 0);
    return clamp((read * t.shownWeight + sum) / (t.shownWeight + habit.shown.length), 0.3, 0.98);
}

// 相手の人数（降りていない人）
const opponentsOf = (view) => view.players.filter(p => p.id !== view.you && p.inHand);

// 勝つ確率（相手ごとに上回る確率の積）。s：自分のいまの強さ
// model：つよいだけ。相手が何枚替えたか・賭けてきたかで、相手の強さを見込む。ほかは、交換のあとなら「ふつうの手」、交換の前ならランダムな手とみなす
export function equityOf(view, s, model) {
    if (view.rules.badugi) return badugiEquity(view, s, model);
    const drawn = view.phase === 'bet2';
    return opponentsOf(view).reduce((eq, p) => {
        const habit = view.habits?.[p.id];
        let mu = drawn && model ? (MU_AFTER_DRAW[p.drew ?? 3] ?? MU_GENERIC) : drawn ? MU_GENERIC : 0.5;
        if (drawn && model && p.drew === 0) mu = 0.5 + (mu - 0.5) * patTrust(habit);
        let w = drawn && model ? Math.min(mu, 1 - mu, 0.4) + 0.08 : drawn ? W_GENERIC : 0.5;
        if (model && view.current > 0 && p.street > 0) {
            mu = bettorMu(habit, mu, Math.min(0.98, mu + 0.05 + 0.05 * view.raises), ruleKey(view.rules)); // 賭けてきた相手は、強めに見る（よく上げる席は軽く）
            w = Math.min(mu, 1 - mu, 0.4) + 0.08;
        } else if (model && drawn && view.current === 0 && p.acted) {
            mu = Math.max(0.3, mu - CHECK_DROP); // 先にチェックした相手は、弱めに見る
            w = Math.min(mu, 1 - mu, 0.4) + 0.08;
        }
        return eq * beat(s, mu, w);
    }, 1);
}

function badugiEquity(view, s, model) {
    return opponentsOf(view).reduce((eq, p) => {
        let mu = BADUGI_MU[view.draws];
        // つよいは、相手の交換の枚数（少ないほど強そう）と、賭け方を読む
        if (model && p.drew !== null && p.drew !== undefined) mu += [0.14, 0.04, -0.05, -0.12, -0.2][p.drew] * (view.draws / BADUGI_DRAWS);
        if (model && view.current > 0 && p.street > 0 && view.draws > 0) mu += 0.04 + 0.03 * view.raises;
        mu = clamp(mu, 0.3, 0.96);
        return eq * beat(s, mu, Math.min(mu, 1 - mu, 0.34) + 0.06);
    }, 1);
}

// 意図（'fold'・'passive'・'aggressive'）を、いま打てる手にする
function finalize(legal, intent) {
    if (intent === 'fold' && legal.fold) return { type: 'fold' };
    if (intent === 'aggressive') {
        if (legal.bet !== null) return { type: 'bet' };
        if (legal.raise !== null) return { type: 'raise' };
    }
    return simplest(legal);
}

// いちばん単純な手（チェックできればチェック、なければコール、できなければ降りる、交換なら替えない）
function simplest(legal) {
    if (legal.draw !== null) return { type: 'draw', cards: [] };
    if (legal.check) return { type: 'check' };
    if (legal.call !== null) return { type: 'call' };
    return { type: 'fold' };
}

// 打てる手のうち、でたらめに1つ
function randomMove(legal, random) {
    if (legal.draw !== null) {
        return { type: 'draw', cards: [] };
    }
    const moves = [];
    if (legal.fold) moves.push({ type: 'fold' });
    if (legal.check) moves.push({ type: 'check' });
    if (legal.call !== null) moves.push({ type: 'call' });
    if (legal.bet !== null) moves.push({ type: 'bet' });
    if (legal.raise !== null) moves.push({ type: 'raise' });
    return moves[Math.floor(random() * moves.length)];
}

// やさしい：いまの手の強さだけで素直に動く
function simpleBet(view, s) {
    const { legal } = view;
    if (legal.call !== null) {
        if (s >= 0.92) return 'aggressive';
        return s >= 0.5 ? 'passive' : 'fold';
    }
    return s >= 0.6 ? 'aggressive' : 'passive';
}

// 交換のあとの賭け：勝つ確率とポットオッズで決める。意図を返す
function oddsBet(view, equity, profile) {
    const { legal } = view;
    const n = opponentsOf(view).length;
    const fair = 1 / (n + 1);
    if (legal.call !== null) {
        const odds = legal.call / (view.pot + legal.call);
        // 早めに降りる分は、よく上げる席が賭けているときは小さくする
        const bettors = opponentsOf(view).filter(p => p.street > 0);
        const trust = bettors.length ? Math.max(...bettors.map(p => raiseTrust(view.habits?.[p.id]))) : 1;
        if (equity < odds * (1 + ((profile.foldFactor ?? 1) - 1) * trust)) return 'fold';
        return equity > fair + (profile.raiseMargin ?? 0.15) ? 'aggressive' : 'passive';
    }
    return equity > fair + (profile.betMargin ?? 0.08) ? 'aggressive' : 'passive';
}

// ブラフ・スロー（つよいだけ）：意図をひっくり返す
function showy(view, s, equity, intent, profile, random) {
    const { legal } = view;
    const n = opponentsOf(view).length;
    const late = view.phase === 'bet2' && (!view.rules.badugi || view.draws === BADUGI_DRAWS);
    // スロー：とても強い手で、控えめに見せる（賭けずに待つ・上げずにコールする）
    if (s >= 0.97 && intent === 'aggressive' && random() < profile.slow) return 'passive';
    // ブラフ：誰も賭けていない場面で、弱い手でも賭ける。相手が少なく、替えた枚数が多い（弱そうな）ときだけ
    if (late && legal.check && legal.bet !== null && s < 0.5 && n <= 2 && intent === 'passive'
        && opponentsOf(view).every(p => (p.drew ?? 0) >= 2) && random() < profile.bluff) return 'aggressive';
    return intent;
}

// ビューから手を決める（その席から見える情報だけ）
// profile.hint：ヒントのとき（ブラフとスローを使わない）
export function decide(view, random, profile = PROFILES.normal) {
    const { legal, hand } = view;
    const key = ruleKey(view.rules);
    if (profile.random) return randomMove(legal, random);
    if (legal.draw !== null && view.rules.badugi) {
        const left = BADUGI_DRAWS - view.draws + 1;
        if (profile.wild && random() < profile.wild) {
            return { type: 'draw', cards: hand.slice(0, Math.floor(random() * (BADUGI_HAND + 1))) };
        }
        const cards = profile.ruleDraw ? badugiDiscard(hand, left) : planBadugi(hand, random, profile.samples * 3, left, Math.max(1, opponentsOf(view).length));
        return { type: 'draw', cards };
    }
    if (legal.draw !== null) {
        if (profile.ruleDraw) {
            // 決まりきった交換。やさしいは、ときどき適当に捨てる
            if (profile.wild && random() < profile.wild) {
                const count = Math.floor(random() * (legal.draw + 1));
                return { type: 'draw', cards: sortCards(hand).slice(HAND_SIZE - count) };
            }
            return { type: 'draw', cards: ruleDiscard(hand, key) };
        }
        return { type: 'draw', cards: planDraw(hand, random, profile.samples, undefined, 1, undefined, undefined, key).discard };
    }
    if (profile.wild && random() < profile.wild) return randomMove(legal, random);
    if (profile.simple) return finalize(legal, simpleBet(view, strength(hand, key)));
    // 交換の前は、見込み（つよい）かいまの手の強さ（ふつう）。交換のあとは、いまの手の強さ
    const foresee = view.phase === 'bet1' && !!profile.foresee && !view.rules.badugi;
    const s = strength(hand, key);
    let equity = foresee
        ? planDraw(hand, random, profile.samples, undefined, opponentsOf(view).length, profile.foreMu, profile.foreW, key).equity
        : equityOf(view, s, !!profile.model);
    if (profile.noise) equity = clamp(equity + (random() * 2 - 1) * profile.noise, 0, 1);
    let intent = oddsBet(view, equity, profile);
    if (profile.model && !profile.hint) intent = showy(view, s, equity, intent, profile, random);
    return finalize(legal, intent);
}

// ヒント：人が操作する番に、CPU（つよい）が選ぶ手と、いまの手の強さを返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない。CPU の強さの設定には左右されない
export function adviceFromView(view) {
    if (!view || view.phase === 'end' || view.you === null || view.turn !== view.you) return null;
    const random = cpuRandom(view.pot * 131 + view.hand.length, view.moves ?? 0, view.you);
    const command = decide(view, random, { ...PROFILES.strong, hint: true });
    const key = ruleKey(view.rules);
    const ev = evaluate(view.hand, key);
    return { command, label: ev.label, name: ev.name, top: topPercent(strengthOf(ev, key)) };
}

export const suggestFromView = (view) => adviceFromView(view)?.command ?? null;

export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logTotal, events: false }));
}
