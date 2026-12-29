/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）は、ほとんどでたらめに叫び・出し、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、強い札（ジョーカー・2・A・爆弾）の数で叫び、弱い札から出す。場には、いちばん弱い札で付いていく
 *   農民のときは、味方が出している間は出さない。ときどき（1割）誤る。札の組み分けや残りの手数は考えない
 * - strong（つよい）は、手札を「組」に分けて、あがるまでの手数（minTurns）を数える
 *   - 叫びは、強い札の数に、手数の少なさを足して決める
 *   - 出すときは、出したあとの手札の手数がいちばん少なくなる手を選ぶ。手数を増やす手は出さずにパスする
 *   - 爆弾・ロケットは、あがりが近いときや、相手があがりそうなときに使い、普段は温存する
 *   - 農民は、味方が場を取っているときは譲る。相手があがりそうなときは、強い札でも惜しまずに止める
 *   - ワイルドなしでは、見積もりのよい出し方とパスを、見えていない札を配り直して局の終わりまで打ち比べて選ぶ（search.js）
 * - ヒントは打ち比べをせず、手数の見積もりだけで選ぶ
 * ワイルドがあるとき：ワイルドは強い札として叫びに数え、手数は1枚ずつ得な数字に当てはめて数える。出すときは、なるべく温存する
 */

import { legalPlays, isBombLike, isWild, rankOf, MAX_BID } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';
import { choose } from './search.js';

export const PROFILES = {
    easy: { sensible: 0.15 },   // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { smart: false, blunder: 0.1 },
    // search（ワイルドなしだけ）：試し打ちの回数の合計・最初に全部の候補に使う割合・残す候補の数・調べる出し方の数・
    // 読みの中の打ち方（枚数の多い組を先に出す重み・揺れ・2を出し惜しむ割合・爆弾を使う相手の枚数）・爆弾が出た局の重み・手数の見積もりを足す重み
    strong: { smart: true, blunder: 0, search: { rollouts: 2000, first: 0.4, keepers: 3, width: 16, many: 2, noise: 6, hold: 0.2, bombAt: 8, double: 0, prior: 0.03 } },
    hint: { smart: true, blunder: 0 }, // ヒントの決め方（試し打ちをしない。選べる強さではない）
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

const PASS_PENALTY = 3;      // 手数が減らない出し方より、パスのほうがわずかに損（番を取り返すため）
const DANGER_COUNT = 2;        // 相手の手札がこの枚数以下なら、あがられそうなので止めにいく
const DANGER_PASS = 6;         // あがられそうなとき、パスの損
const BOMB_HOLD = 1.2;         // 爆弾・ロケットを、普段は温存する分の損
const BID_NORMAL = [5, 8, 11];       // ふつうが 1・2・3 点を叫ぶ強さ（強い札の点）
const BID_STRONG = [5.5, 8.5, 11.5]; // つよいが 1・2・3 点を叫ぶ強さ（強い札の点 + 手数の少なさ）

// やさしいは、1手ごとに「でたらめ」か「ふつう」かを引く
const resolve = (profile, random) => (profile.sensible === undefined ? profile : random() < profile.sensible ? PROFILES.normal : PROFILES.random);

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logTotal, events: false });
    const random = cpuRandom(game, seat);
    if (view.phase === 'bid') return { type: 'bid', points: decideBid(view, random, profile) };
    return decidePlay(view, random, profile);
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
    if (game.phase === 'bid') return game.applyCommand(seat, { type: 'bid', points: 0 });
    if (game.field) return game.applyCommand(seat, { type: 'pass' });
    return game.applyCommand(seat, { type: 'play', cards: [game.players[seat].hand[0]] });
}

// ---- 手札の見方 ----

// 手札の枚数（ランクごと）。0〜12 が 3〜2、13・14 がジョーカー
export function countsOf(hand) {
    const counts = Array(15).fill(0);
    hand.forEach(card => { counts[rankOf(card)]++; });
    return counts;
}

const memo = new Map();
const MEMO_LIMIT = 200000;

// ジョーカーを除いた 3〜2 の枚数から、あがるまでの最少の手数を求める（組の分け方を探す）
// 数える形：単騎・ペア・3枚・3枚＋1枚・3枚＋ペア・順子・連続ペア・飛行機（翼つき）・爆弾。いちばん弱い数字を含む組から決める
function minMoves(c) {
    let r = 0;
    while (r < 13 && c[r] === 0) r++;
    if (r === 13) return 0;
    const key = c.join('');
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let best = Infinity;
    const tryMove = (change) => {
        const next = c.slice();
        change(next);
        best = Math.min(best, 1 + minMoves(next));
    };
    const k = c[r];
    // 翼にできる、いちばん弱い札（r と組の数字をのぞく）
    const lowestOther = (skip, need) => {
        for (let w = 0; w < 13; w++) if (!skip.includes(w) && c[w] >= need) return w;
        return -1;
    };
    tryMove(n => { n[r] -= 1; });
    if (k >= 2) tryMove(n => { n[r] -= 2; });
    if (k >= 3) {
        tryMove(n => { n[r] -= 3; });
        const w1 = lowestOther([r], 1);
        if (w1 >= 0) tryMove(n => { n[r] -= 3; n[w1] -= 1; });
        const w2 = lowestOther([r], 2);
        if (w2 >= 0) tryMove(n => { n[r] -= 3; n[w2] -= 2; });
    }
    if (k === 4) tryMove(n => { n[r] = 0; });
    // いちばん弱い札が、ほかの数字の3枚組の「翼」になる
    for (let t = r + 1; t < 13; t++) {
        if (c[t] < 3) continue;
        tryMove(n => { n[t] -= 3; n[r] -= 1; });
        if (k >= 2) tryMove(n => { n[t] -= 3; n[r] -= 2; });
    }
    // 順子・連続ペア：r から続く
    for (const [need, minLen, take] of [[1, 5, 1], [2, 3, 2]]) {
        for (let len = 1; r + len - 1 <= 11 && c[r + len - 1] >= need; len++) {
            if (len < minLen) continue;
            const body = Array.from({ length: len }, (_, i) => r + i);
            tryMove(n => { body.forEach(b => { n[b] -= take; }); });
        }
    }
    // 飛行機：r から続く（翼なし・翼つき）。r より上から続く飛行機は、r を翼にするものだけ
    for (let start = r; start <= 11; start++) {
        if (c[start] < 3) continue;
        for (let len = 1; start + len - 1 <= 11 && c[start + len - 1] >= 3; len++) {
            if (len < 2) continue;
            const body = Array.from({ length: len }, (_, i) => start + i);
            if (start === r) tryMove(n => { body.forEach(b => { n[b] -= 3; }); });
            // 翼：1枚ずつ・ペアずつ（残りのうち、弱い数字から）
            for (const wingSize of [1, 2]) {
                const picks = [];
                for (let w = 0; w < 13 && picks.length < len; w++) {
                    if (body.includes(w)) continue;
                    const avail = Math.floor(c[w] / wingSize);
                    for (let i = 0; i < avail && picks.length < len; i++) picks.push(w);
                }
                if (picks.length === len && (start === r || picks.includes(r))) {
                    tryMove(n => { body.forEach(b => { n[b] -= 3; }); picks.forEach(w => { n[w] -= wingSize; }); });
                }
            }
        }
    }
    if (memo.size > MEMO_LIMIT) memo.clear();
    memo.set(key, best);
    return best;
}

// あがるまでの最少の手数（ジョーカーは、2枚そろえばロケット1手、そうでなければ1枚ごとに1手）
// ワイルドは、1枚ずつ、手数がいちばん少なくなる数字に当てはめる（すべての当てはめ方は調べない）
export function minTurns(hand, laizi = null) {
    const wilds = hand.filter(card => isWild(card, laizi)).length;
    const counts = countsOf(hand.filter(card => !isWild(card, laizi)));
    const jokers = counts[13] + counts[14];
    const ranks = counts.slice(0, 13);
    for (let i = 0; i < wilds; i++) {
        let best = null;
        for (let r = 0; r < 13; r++) {
            if (ranks[r] >= 4) continue;
            ranks[r]++;
            const moves = minMoves(ranks);
            ranks[r]--;
            if (!best || moves < best.moves) best = { r, moves };
        }
        ranks[best.r]++;
    }
    return minMoves(ranks) + (jokers === 2 ? 1 : jokers);
}

// 叫びの目安になる、強い札の点
export function powerOf(hand, laizi = null) {
    const counts = countsOf(hand.filter(card => !isWild(card, laizi)));
    let power = hand.filter(card => isWild(card, laizi)).length * 2;
    if (counts[13] && counts[14]) power += 6;
    else if (counts[14]) power += 3;
    else if (counts[13]) power += 2;
    for (let r = 0; r < 13; r++) {
        if (counts[r] === 4) power += 4;
        else if (r === 12) power += counts[r] * 1.5;
        else if (r === 11) power += counts[r] * 0.7;
        else if (r === 10) power += counts[r] * 0.2;
    }
    return power;
}

// 4枚そろった数字は、爆弾が1つ。そのときの 2 の点は二重に数えない（powerOf は 4枚なら +4 だけ）
export function handValue(hand, smart, laizi = null) {
    const power = powerOf(hand, laizi);
    return smart ? power + (10 - minTurns(hand, laizi)) * 1.0 : power;
}

// ---- 叫び ----

export function decideBid(view, random, profile = PROFILES.normal) {
    profile = resolve(profile, random);
    const high = view.highBid?.points ?? 0;
    const choices = [0, ...[1, 2, 3].filter(p => p > high)];
    if (profile.random) return choices[Math.floor(random() * choices.length)];
    const value = handValue(view.hand, profile.smart, view.laizi ?? null);
    const thresholds = profile.smart ? BID_STRONG : BID_NORMAL;
    let target = 0;
    thresholds.forEach((t, i) => { if (value >= t) target = i + 1; });
    if (random() < (profile.blunder ?? 0)) target = Math.min(MAX_BID, Math.max(0, target + (random() < 0.5 ? -1 : 1)));
    return target > high ? target : 0;
}

// ---- 出す ----

const enemiesOf = (view) => view.players.filter(p => p.id !== view.you && (view.landlord === view.you || p.id === view.landlord));

export function decidePlay(view, random, profile = PROFILES.normal) {
    const legal = legalPlays(view.hand, view.field, view.laizi ?? null);
    const canPass = !!view.field;
    if (legal.length === 0) return { type: 'pass' };
    profile = resolve(profile, random);
    if (profile.random || random() < (profile.blunder ?? 0)) {
        if (canPass && random() < 0.35) return { type: 'pass' };
        return { type: 'play', cards: legal[Math.floor(random() * legal.length)].cards };
    }
    const cards = profile.smart ? smartPlay(view, legal, random, view.laizi === undefined ? profile.search : null) : simplePlay(view, legal);
    return cards ? { type: 'play', cards } : { type: 'pass' };
}

// ふつう：弱い札から出す。場には、いちばん弱い札で付いていく。強い札は、手札が減るまで温存する
function simplePlay(view, legal) {
    const hand = view.hand;
    const all = legal.find(p => p.count === hand.length);
    if (all) return all.cards;
    const farmer = view.landlord !== view.you;
    // 農民は、味方が場を取っている間は出さない
    if (view.field && farmer && view.field.seat !== view.landlord) return null;
    const enemyMin = Math.min(99, ...enemiesOf(view).map(p => p.count));
    const plain = legal.filter(p => !isBombLike(p));
    const wilds = (p) => p.cards.filter(card => isWild(card, view.laizi)).length;
    if (!view.field) {
        const pool = plain.length > 0 ? plain : legal;
        const low = pool.filter(p => p.key < 12);
        return (low.length > 0 ? low : pool).sort((a, b) => wilds(a) - wilds(b) || a.key - b.key || b.count - a.count)[0].cards;
    }
    if (plain.length > 0) {
        const pick = [...plain].sort((a, b) => wilds(a) - wilds(b) || a.key - b.key || a.count - b.count)[0];
        // 2・ジョーカーで取るのは、手札が減ってから（相手があがりそうなときは別）
        if (pick.key >= 12 && hand.length > 5 && enemyMin > DANGER_COUNT + 1) return null;
        return pick.cards;
    }
    // 爆弾・ロケットは、相手があがりそうなときだけ
    if (enemyMin <= DANGER_COUNT + 1) return [...legal].sort((a, b) => (a.kind === 'rocket') - (b.kind === 'rocket') || a.key - b.key)[0].cards;
    return null;
}

// つよい：出したあとの手札の手数で選ぶ
function smartPlay(view, legal, random, search) {
    const hand = view.hand;
    const me = view.you;
    const farmer = view.landlord !== me;
    const enemies = enemiesOf(view);
    const enemyMin = Math.min(99, ...enemies.map(p => p.count));
    const danger = enemyMin <= DANGER_COUNT;
    const leading = !view.field;
    const holder = view.field?.seat;
    const laizi = view.laizi ?? null;
    const turnsNow = minTurns(hand, laizi);
    // あがれるなら、あがる
    const all = legal.find(p => p.count === hand.length);
    if (all) return all.cards;
    // 農民は、味方が場を取っている間は譲る（あがれるときは上で出している）
    if (!leading && farmer && holder !== view.landlord) return null;
    const scored = [];

    let best = leading ? null : { cards: null, cost: turnsNow + PASS_PENALTY + (danger && enemies.some(e => e.id === holder) ? DANGER_PASS : 0) };
    const maxSingle = Math.max(...hand.map(rankOf));
    for (const play of legal) {
        const rest = hand.filter(c => !play.cards.includes(c));
        const after = minTurns(rest, laizi);
        let cost = after + 1 + play.key * 0.02 - play.count * 0.01;
        if (after > 0) cost += 0.3 * play.cards.filter(card => isWild(card, laizi)).length;
        if (isBombLike(play) && after >= 2 && !danger) cost += BOMB_HOLD;
        // 相手があがりそうなときに、弱い単騎・ペアで始めると、そのまま取られてあがられる
        if (leading && danger && (play.kind === 'single' || play.kind === 'pair') && play.key < maxSingle) cost += 1.5;
        if (search) scored.push({ play, cost });
        if (!best || cost < best.cost) best = { cards: play.cards, cost };
    }
    if (!search) return best.cards;
    // 見積もりのよい出し方（とパス）を、配り直しの試し打ちで比べる
    const list = scored.sort((a, b) => a.cost - b.cost).slice(0, search.width);
    if (!leading) list.push({ play: null, cost: turnsNow + PASS_PENALTY + (danger && enemies.some(e => e.id === holder) ? DANGER_PASS : 0) });
    if (list.length === 1) return best.cards;
    const at = choose(view, list.map(c => c.play), list.map(c => -search.prior * c.cost), random, search);
    return list[at].play?.cards ?? null;
}

// ヒント：人が操作する番（叫ぶ・出す）に、CPU（つよい）が選ぶ手を返す。その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.hint);
}

