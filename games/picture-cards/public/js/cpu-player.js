/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（相手の手札と山札の中身はのぞかない。場・取り札は全員が見ているので、数えてよい）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - strong（つよい）：見えていない札（相手の手札か山札）の数から、場に残す札を相手が取る見込みを測って選ぶ
 *   - 取る手は、取る点から、取ったあとに場に残る札を相手に取られる損を引く。場に置く手は、置く札が取られる損が小さいものを選ぶ
 *   - 場に残る札を、次に自分が取れる見込みも、少しだけ足す（高い札を手札に持ったまま、取れる場を待てる）
 * - normal（ふつう）：取れるなら、取る点（出す札＋取る札）が一番高い手を選ぶ。取れなければ、一番点の低い札を置く。ときどき（3割）でたらめに選ぶ
 * - easy（やさしい）：ほとんどでたらめに選び、15% だけふつうの決め方で選ぶ
 */

import { DECK, matches, pointsOf } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';

export const PROFILES = {
    easy: { sensible: 0.15 }, // 85% はでたらめ（random）、15% はふつう（normal）で選ぶ
    normal: { aware: false, blunder: 0.3 },
    strong: { aware: true, blunder: 0 },
    random: { random: true } // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export function normalizeLevel(id) {
    if (id === 'easy' || id === 'practice' || id === 'novice' || id === '見習い') return 'easy';
    if (id === 'strong' || id === 'hard' || id === 'expert' || id === 'master') return 'strong';
    return 'normal';
}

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
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game, seat), profile);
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
    return game.applyCommand(seat, game.legalFor(seat)[0]);
}

// ヒント：今のおすすめの操作（選んだ CPU の強さには左右されない）。操作する番でなければ null
export function suggest(game, seat) {
    if (!game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

// ---- 手を選ぶ ----

export function decide(view, random, profile = PROFILES.normal) {
    const p = resolve(profile, random);
    const legal = view.legal;
    if (legal.length === 0) return null;
    if (p.random || (p.blunder && random() < p.blunder)) return legal[Math.floor(random() * legal.length)];
    const evaluate = p.aware ? awareScore(view) : simpleScore;
    const scored = legal.map(move => ({ move, score: evaluate(move) + random() * 0.01 }));
    return scored.reduce((best, entry) => (entry.score > best.score ? entry : best)).move;
}

// 取る点（出す札＋取る札）。取らないときは 0
const gainOf = (move) => (move.target === null ? 0 : pointsOf(move.card) + pointsOf(move.target));

// ふつう：取れるなら点の高い手。取れない札は、点の低いものから置く
function simpleScore(move) {
    return move.target === null ? -pointsOf(move.card) : 10 + gainOf(move);
}

// 場に残る札を相手が取る見込み：見えていない m 枚のうち、相手の手札 hands 枚（見えていない札 total 枚の中）に1枚でもある確率
function holdChance(total, m, hands) {
    if (m <= 0 || total <= 0) return 0;
    let none = 1;
    for (let i = 0; i < hands; i++) none *= Math.max(0, total - m - i) / Math.max(1, total - i);
    return 1 - none;
}

// つよい：この手のあとの場を、相手に取られる損と、次に自分が取れる見込みで測る
function awareScore(view) {
    const seen = new Set([...view.hand, ...view.field, ...view.players.flatMap(p => p.captured)]);
    const unseen = DECK.filter(card => !seen.has(card));
    const oppHands = view.players.filter(p => p.id !== view.you).reduce((sum, p) => sum + p.count, 0);
    return (move) => {
        const field = move.target === null ? [...view.field, move.card] : view.field.filter(c => c !== move.target);
        const hand = view.hand.filter(c => c !== move.card);
        let loss = 0;
        let future = 0;
        for (const f of field) {
            const mates = unseen.filter(c => matches(c, f));
            const chance = holdChance(unseen.length, mates.length, oppHands);
            const mateAvg = mates.length ? mates.reduce((sum, c) => sum + pointsOf(c), 0) / mates.length : 0;
            loss += chance * (pointsOf(f) + mateAvg);
            const mine = hand.filter(c => matches(c, f)).map(pointsOf);
            if (mine.length) future = Math.max(future, (1 - chance) * (pointsOf(f) + Math.max(...mine)));
        }
        return gainOf(move) - 0.8 * loss + 0.4 * future;
    };
}
