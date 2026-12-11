/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは、その席のビューだけ（山札の中身はのぞかない。のぞけるのは、自分の札と、勝負で開いた札だけ）
 * - ゲームの乱数は使わない。迷いには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - やさしい（easy）：ほぼでたらめに、引くか勝負かを選ぶ（ときどき、ふつうと同じ手を選ぶ）
 * - ふつう（normal）：次の1枚の下1桁は、どれも同じ確率で出る（平均 4.5）ので、いまの手が 5 以上なら勝負、4 以下なら引く
 * - つよい（strong）：見えていない札の残り（出た札を数える）から、相手の手の強さの分布を計算し、
 *   「引く」と「勝負」のどちらが、勝ち負けの点（倍率つき）の期待値で大きいかを選ぶ。親と子で、相手の見立てが違う
 *   - 子：親は、最初の2枚が 5 以上なら勝負、4 以下なら引く、と見立てる。同じ強さは親の勝ちなので、子は引くほうが得になりやすい
 *   - 親：子ごとに、引いた枚数から見立てる（2枚のまま勝負した子は、強い手が多い。3枚の子は、引いた分だけ散らばる）
 *   ヒントにも同じ計算を使う（選んだ強さには左右されない）
 */

import { evaluate, rankOf, MAX_CARDS, PINZORO, ARASHI } from './game.js';
import { createGameView } from './game-view.js';
import { createRandom } from './random.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const PROFILES = {
    easy: { strategy: 'easy' },
    normal: { strategy: 'expected' },
    strong: { strategy: 'odds' },
    random: { random: true }  // でたらめに選ぶ（強さを測る比較用。選べる強さではない）
};

// 画面で選ぶ強さ
export const LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };

// 保存や部屋の設定に残った古い強さの名前も、今の3段階に読み替える（知らない名前はふつう）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });

// やさしいが、ふつうと同じ手を選ぶ確率
const EASY_SENSIBLE = 0.15;
// 相手の手の見立て：最初の2枚の下1桁がこれ以上なら勝負する
const ASSUMED_STAND_AT = 5;

// 今操作が必要な CPU の席
export const cpuActors = (game) => game.actors().filter(seat => game.players[seat].isCPU);

function cpuRandom(seed, moves, seat) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ moves, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

// ---- 確率の計算 ----

const multiplier = (strength) => (strength === ARASHI ? 3 : strength === PINZORO ? 2 : 1);

// 見えていない札の、数字ごとの枚数（添字 1〜10）。山札と、ほかの席の伏せ札を合わせたもの
function unknownCounts(view, mine) {
    const counts = Array(11).fill(4);
    counts[0] = 0;
    [...view.seen, ...mine].forEach(card => { counts[rankOf(card)] = Math.max(0, counts[rankOf(card)] - 1); });
    return counts;
}

/**
 * 2枚配られた相手の、最後の強さの分布（添字は強さ：0〜9 は下1桁、10 はピンゾロ、11 はアラシ）
 * 相手は、最初の2枚が standAt 以上（か、8・9・ピンゾロ）なら勝負、未満なら1枚引く
 * mode：'all' ぜんぶ / 'stood2' 2枚で勝負した場合だけ / 'hit3' 3枚まで引いた場合だけ（見えた枚数からの絞り込み）
 */
export function opponentDist(counts, standAt = ASSUMED_STAND_AT, mode = 'all') {
    const c = [...counts];
    const total = c.reduce((sum, n) => sum + n, 0);
    const dist = new Float64Array(12);
    if (total < 3) {
        dist.fill(1 / 12);
        return dist;
    }
    let weight = 0;
    for (let r1 = 1; r1 <= 10; r1++) {
        if (!c[r1]) continue;
        const p1 = c[r1] / total;
        c[r1]--;
        for (let r2 = 1; r2 <= 10; r2++) {
            if (!c[r2]) continue;
            const p12 = p1 * (c[r2] / (total - 1));
            c[r2]--;
            const digit = (r1 + r2) % 10;
            const pinzoro = r1 === 1 && r2 === 1;
            if (pinzoro || digit >= 8 || digit >= standAt) {
                if (mode !== 'hit3') {
                    dist[pinzoro ? PINZORO : digit] += p12;
                    weight += p12;
                }
            } else if (mode !== 'stood2') {
                for (let r3 = 1; r3 <= 10; r3++) {
                    if (!c[r3]) continue;
                    const p = p12 * (c[r3] / (total - 2));
                    dist[r1 === r2 && r2 === r3 ? ARASHI : (digit + r3) % 10] += p;
                    weight += p;
                }
            }
            c[r2]++;
        }
        c[r1]++;
    }
    if (weight > 0) for (let k = 0; k < 12; k++) dist[k] /= weight;
    return dist;
}

// 強さ strength の手が、相手の分布 dist に対して得る点の期待値と、勝つ確率（asParent：同じ強さは勝つ）
function against(dist, strength, asParent) {
    let ev = 0;
    let win = 0;
    for (let k = 0; k < 12; k++) {
        if (!dist[k]) continue;
        const wins = asParent ? strength >= k : strength > k;
        ev += dist[k] * (wins ? multiplier(strength) : -multiplier(k));
        if (wins) win += dist[k];
    }
    return { ev, win };
}

// 自分の手の見込み（引く・勝負）。相手の分布のリスト（親は子ごと）に対する、期待値の合計と、勝つ確率の平均
function valueOf(cards, dists, asParent) {
    const { strength } = evaluate(cards);
    return dists.reduce((acc, dist) => {
        const r = against(dist, strength, asParent);
        return { ev: acc.ev + r.ev, win: acc.win + r.win / dists.length };
    }, { ev: 0, win: 0 });
}

// 「引く」と「勝負」の見込み。ビューだけから決める。hit は、引けないとき null
export function analyze(view) {
    const me = view.players[view.you];
    const mine = me.cards;
    const counts = unknownCounts(view, mine);
    const asParent = view.parent === view.you;
    let dists;
    if (asParent) {
        // 子ごとに、引いた枚数から見立てる
        const cache = new Map();
        dists = view.players.filter(p => p.id !== view.you).map(p => {
            const mode = p.cards.length >= MAX_CARDS ? 'hit3' : 'stood2';
            if (!cache.has(mode)) cache.set(mode, opponentDist(counts, ASSUMED_STAND_AT, mode));
            return cache.get(mode);
        });
    } else {
        dists = [opponentDist(counts, ASSUMED_STAND_AT, 'all')];
    }
    const stand = valueOf(mine, dists, asParent);
    let hit = null;
    if (mine.length < MAX_CARDS) {
        const total = counts.reduce((sum, n) => sum + n, 0);
        hit = { ev: 0, win: 0 };
        for (let r = 1; r <= 10; r++) {
            if (!counts[r]) continue;
            const v = valueOf([...mine, r], dists, asParent);
            const p = counts[r] / total;
            hit.ev += p * v.ev;
            hit.win += p * v.win;
        }
    }
    return { stand, hit };
}

// ---- ビューから決める ----

const digitOf = (cards) => evaluate(cards).digit;

// 「引く」か「勝負」か
function chooseAction(view, strategy, random) {
    const me = view.players[view.you];
    if (random) return random() < 0.5 ? 'hit' : 'stand';
    if (strategy === 'expected') return digitOf(me.cards) <= 4 ? 'hit' : 'stand';
    const { stand, hit } = analyze(view);
    return hit && hit.ev > stand.ev ? 'hit' : 'stand';
}

export function decide(view, random, profile = PROFILES.normal) {
    const { legal } = view;
    if (view.you === null || view.phase === 'end') return null;
    if (legal.next) return { type: 'next' };
    if (!legal.stand) return null;
    let action;
    if (profile.random) action = chooseAction(view, null, random);
    else if (profile.strategy === 'easy') action = random() < EASY_SENSIBLE ? chooseAction(view, 'expected', null) : chooseAction(view, null, random);
    else action = chooseAction(view, profile.strategy, null);
    return { type: action === 'hit' && legal.hit ? 'hit' : 'stand' };
}

export function chooseCpuCommand(game, seat, profile = PROFILES.normal) {
    const view = createGameView(game, seat, { since: game.logs.length, events: false });
    return decide(view, cpuRandom(game.options.seed, game.commands.length, seat), profile);
}

// seat の CPU に1手打たせる。決めた手が断られたら、いちばん単純な手を試す（必ず前に進める）
export function runCpuStep(game, seat, profile, t) {
    if (!game.needsAction(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile);
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command, t)) return true;
    const legal = game.legalFor(seat);
    if (legal.next) return game.applyCommand(seat, { type: 'next' }, t);
    return game.applyCommand(seat, { type: 'stand' }, t);
}

// ---- ヒント ----

// 見えている札だけから決めたおすすめ。win は、それぞれを選んだときに勝つ見込み（0〜1。親は子との平均）
export function adviceFromView(view) {
    if (view.you === null || view.phase === 'end') return null;
    const { legal } = view;
    if (legal.next) return { command: { type: 'next' }, win: null };
    if (!legal.stand) return null;
    const { stand, hit } = analyze(view);
    const useHit = legal.hit && hit && hit.ev > stand.ev;
    return { command: { type: useHit ? 'hit' : 'stand' }, win: { stand: stand.win, hit: legal.hit && hit ? hit.win : null } };
}

// 出た札を数えた見込みではこの手（オンライン対戦でも使える）
export function suggestFromView(view) {
    return adviceFromView(view)?.command ?? null;
}

export function suggest(game, seat) {
    if (!game.needsAction(seat)) return null;
    return suggestFromView(createGameView(game, seat, { since: game.logs.length, events: false }));
}
