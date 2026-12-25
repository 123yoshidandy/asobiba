/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（ほかの人の手札はのぞかない）
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - easy（やさしい）は、ほとんどでたらめに出し、15% だけふつうの決め方で選ぶ
 * - normal（ふつう）は、始めは弱い札を含む枚数の多い形、場にはいちばん弱い形で付いていく。2 はなるべく残す。ときどき（1割）誤る
 * - strong（つよい）は、手札を役に分ける分け方をすべて調べ、残る手札がいちばん上がりやすくなる手を選ぶ
 *   - 分け方の点は「出す回数」に、弱い組ほど重く、強い組（2 など）ほど軽くした値
 *   - 表になった札を数え、もう勝てない組・必ず勝てる組を見分ける。相手があがりそうなときは、強い手で止める
 */

import { analyzePlay, rulesFor, rankOf, DECK } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { sensible: 0.15 },
    normal: { smart: false, blunder: 0.1 },
    // hold：パスを選びやすくする度合い。lead：番を取れる強さの重み。many：一度に多く減らす重み。late：相手の残りが少ないときに出し惜しまない度合い
    strong: { smart: true, blunder: 0, hold: 1.2, lead: 0.25, many: 0.2, late: 0.4 },
    random: { random: true }    // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
export const normalizeLevel = createNormalizeLevel();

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
    return decidePlay(view, cpuRandom(game, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile) {
    if (seat === undefined || game.isOver() || !game.actors().includes(seat)) return false;
    const command = chooseCpuCommand(game, seat, profile ?? PROFILES.normal);
    if (command && game.applyCommand(seat, command)) return true;
    if (game.field && game.applyCommand(seat, { type: 'pass' })) return true;
    const first = game.legalFor(seat)[0];
    return first ? game.applyCommand(seat, { type: 'play', cards: first.cards }) : false;
}

// ヒント：seat が操作できるなら、おすすめの操作（強さによらない）
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.strong);
}

const playCommand = (play) => ({ type: 'play', cards: [...play.cards] });
const PASS = { type: 'pass' };

function decidePlay(view, random, profile) {
    const field = view.field;
    const rules = rulesFor(view);
    const plays = rules.legal(view.hand, field, view.opening);
    if (plays.length === 0) return PASS;
    const chosen = resolve(profile, random);
    // 出しきれる手があれば出す（でたらめ以外）
    if (!chosen.random) {
        const out = plays.find(p => p.count === view.hand.length);
        if (out) return playCommand(out);
    }
    if (chosen.random || (chosen.blunder && random() < chosen.blunder)) {
        const options = field ? [...plays, null] : plays;
        const picked = options[Math.floor(random() * options.length)];
        return picked ? playCommand(picked) : PASS;
    }
    return chosen.smart ? decideStrong(view, plays, chosen) : decideNormal(view, plays);
}

// ---- ふつう ----

function decideNormal(view, plays) {
    const twos = (p) => p.cards.filter(c => rankOf(c) === 12).length;
    if (!view.field) {
        // いちばん弱い札を含む形のうち、枚数の多いもの（2 を使わないもの）
        const powerOf = rulesFor(view).power;
        const low = view.opening ?? view.hand.reduce((a, b) => (powerOf(a) < powerOf(b) ? a : b));
        const list = plays.filter(p => p.cards.includes(low));
        const best = (list.length ? list : plays).sort((a, b) => twos(a) - twos(b) || b.count - a.count || a.level - b.level || a.key - b.key)[0];
        return playCommand(best);
    }
    const best = [...plays].sort((a, b) => twos(a) - twos(b) || a.level - b.level || a.key - b.key)[0];
    const danger = view.players.some(p => p.id !== view.you && p.count <= 3);
    // 手札が多いうちは、2 を使うのを控える
    if (twos(best) > 0 && view.hand.length > 6 && !danger) return PASS;
    return playCommand(best);
}

// ---- つよい ----

// まだ見えていない札（自分の手札と、表になった札を除く）の、1枚の強さの一覧
function unseenPowers(view) {
    const seen = new Set([...view.played, ...view.hand]);
    return DECK.filter(c => !seen.has(c)).map(rulesFor(view).power);
}

// その形の組が、どれだけ「番を取れる」か（0〜1）
function strengthOf(play, unseen, powerOf, tienlen) {
    // ティエンレンの階段は長いほど、連続ペアと4枚は、ほとんど返されない
    if (play.kind === 'quad' || play.kind === 'pairrun') return 0.96;
    if (play.kind === 'run') return Math.min(0.95, 0.3 + play.count * 0.08 + rankOf(play.cards[play.count - 1]) / 40);
    if (!tienlen && play.count === 5) return 0.35 + play.level * 0.13 + (play.kind === 'straight' || play.kind === 'flush' ? rankOf(play.cards[4]) / 100 : 0.05);
    const top = powerOf(play.cards[play.count - 1]);
    const above = unseen.filter(p => p > top).length / Math.max(1, unseen.length);
    // ペア・3枚は、相手がそろえている必要があるので、負けにくい
    return 1 - above ** (play.count === 1 ? 0.6 : play.count === 2 ? 1.3 : 2);
}

// 手札を役に分ける分け方の、いちばん小さい点を返す関数。引数は手札の一部を表すビット
function planner(hand, unseen, rules, tienlen) {
    const index = new Map(hand.map((c, i) => [c, i]));
    const groups = hand.map(() => []);
    for (const play of rules.legal(hand, null)) {
        const mask = play.cards.reduce((m, c) => m | (1 << index.get(c)), 0);
        const s = strengthOf(play, unseen, rules.power, tienlen);
        // 組1つは1手。番を取れる組は軽く（次の組を出せる）、弱い組は重い
        const cost = 1 - 0.75 * s * s * s + (1 - s) * 0.25;
        groups[31 - Math.clz32(mask & -mask)].push([mask, cost]);
    }
    const memo = new Map([[0, 0]]);
    const solve = (mask) => {
        const known = memo.get(mask);
        if (known !== undefined) return known;
        const low = 31 - Math.clz32(mask & -mask);
        let best = Infinity;
        for (const [g, cost] of groups[low]) {
            if ((g & mask) !== g) continue;
            const value = cost + solve(mask & ~g);
            if (value < best) best = value;
        }
        memo.set(mask, best);
        return best;
    };
    return { solve, maskOf: (cards) => cards.reduce((m, c) => m | (1 << index.get(c)), 0), full: (1 << hand.length) - 1 };
}

function decideStrong(view, plays, weights) {
    const unseen = unseenPowers(view);
    const rules = rulesFor(view);
    const { solve, maskOf, full } = planner(view.hand, unseen, rules, view.tienlen);
    const others = view.players.filter(p => p.id !== view.you);
    const least = Math.min(...others.map(p => p.count));
    const danger = least <= 3;
    const next = view.players[(view.you + 1) % view.players.length];
    const size = view.hand.length;
    let best = null;
    let bestValue = Infinity;
    for (const play of plays) {
        const s = strengthOf(play, unseen, rules.power, view.tienlen);
        let value = solve(full & ~maskOf(play.cards));
        // 番を取れる手は、次に好きな形を出せるので少し得。ただし強い札の使いすぎは、残りの点に出る
        value -= s * weights.lead;
        // 多く減らせる手は、失点が減る
        value -= play.count * weights.many;
        if (size > 9) value -= play.count * 0.06;
        // 相手があがりそうなら、その枚数で出せない形・強い手を選ぶ
        if (danger) {
            if (play.count > least) value -= 0.8;
            if (play.count === least || (next.count === 1 && play.count === 1)) value += (1 - s) * 2.5;
        }
        if (value < bestValue) { bestValue = value; best = play; }
    }
    if (view.field) {
        // パスと比べる：手札の分け方を崩すだけの手は、出さない。手札が多いほど、また相手があがりそうなら、出し惜しまない
        const keep = solve(full) + (danger ? 1.6 : weights.hold) + (least <= 6 ? weights.late : 0) - (size >= 10 ? 0.02 : 0);
        if (bestValue > keep) return PASS;
    }
    return playCommand(best);
}

export { analyzePlay };
