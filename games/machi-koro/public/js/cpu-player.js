/**
 * CPU の判断（DOM に依存しない）
 * 街コロには隠す情報がないので、ゲームの状態をそのまま見て決める
 * ゲームの乱数は使わない（使うと記録の再現がずれる）。迷いを入れたいときは、状態から作った別の乱数を使う
 *
 * ふつう：出目の確率から、1周（全員が1回ずつ振る）あたりに入るコインの見込みを計算し、
 *        「残りのランドマークの費用 ÷ 1周の見込み」（勝つまでにかかる周の数）が一番小さくなる手を選ぶ
 *        サイコロの数、振り直し、テレビ局の相手、ビジネスセンターの交換も、同じ見込みで決める
 * ふつうは、1手ごとに15% をうっかり（打てる手からでたらめに）打ち、ランドマークに届かない番の4割は、見込みを考えずに施設を1つ買う
 *        （勝ちが決まるランドマークは、必ず建てる）
 * やさしい：1手ごとに85% は打てる手（サイコロの数・振り直し・テレビ局の相手・交換・建てるもの）からでたらめに選び、残りの15% だけふつうの判断をする
 * つよい：打てる手ごとに、この先のサイコロを何通りも考えて最後まで試し打ちし、勝つ割合の高い手を選ぶ（cpu-search.js）
 * ヒント：ふつうと同じ見込みで、うっかりもつい買いもなく決める（試し打ちはしない）
 */

import { createRandom } from './random.js';
import { ESTABLISHMENTS, ESTABLISHMENT_ORDER, LANDMARKS, LANDMARK_ORDER, cardIncome, landmarkCount } from './game.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';
import { search as playSearch, SEARCH, ONLINE_SEARCH } from './cpu-search.js';

export { CPU_LEVELS, SEARCH, ONLINE_SEARCH };

// 旧い強さの id（hard・expert・practice など）を今の id に読み替える（保存した設定や遊びかけを読むときに通す）
export const normalizeLevel = createNormalizeLevel();

// やさしい以外の判断の調整値（easy は normal を使う）
export const TUNING = {
    normal: { rerollMargin: 0.25, tradeGain: 0.15, landmarkBonus: 0.05, landmarkRate: 0.02, minIncome: 0.3, impulse: 0.4 }, // impulse：建てられる施設を、見込みを考えずに買う割合（ふつうだけ。ヒントでは入れない）
    strong: { rerollMargin: 0.25, tradeGain: 0.15, landmarkBonus: 0.05, landmarkRate: 0.02, minIncome: 0.3 }
};
const RANDOM_RATE = { easy: 0.85, normal: 0.15 }; // この割合で、打てる手からでたらめに選ぶ（ふつうはうっかり。ヒントでは入れない）

// 出目の確率（1個と2個）
const DIST = {
    1: Array.from({ length: 13 }, (_, s) => (s >= 1 && s <= 6 ? 1 / 6 : 0)),
    2: Array.from({ length: 13 }, (_, s) => (s >= 2 ? (6 - Math.abs(s - 7)) / 36 : 0))
};


const cloneMe = (p) => ({ ...p, cards: { ...p.cards }, landmarks: { ...p.landmarks } });

// 自分の番に、目が sum のとき入る（出ていく）コイン
function ownGain(me, sum, others, n) {
    let gain = 0;
    for (const key of ESTABLISHMENT_ORDER) {
        const card = ESTABLISHMENTS[key];
        if (!card.rolls.includes(sum)) continue;
        if (me.cards[key] && (card.color === 'blue' || card.color === 'green')) gain += me.cards[key] * cardIncome(me, key, n);
        if (card.color === 'red') others.forEach(o => { if (o.cards[key]) gain -= o.cards[key] * cardIncome(o, key, n); });
    }
    if (sum === 6) {
        if (me.cards.stadium) gain += others.reduce((s, o) => s + Math.min(2, o.coins), 0);
        if (me.cards.tv) gain += Math.min(5, Math.max(0, ...others.map(o => o.coins)));
    }
    return gain;
}

// 自分の番の見込み（サイコロの数ごと）
function ownTurnValue(me, dice, others, n) {
    let value = 0;
    for (let s = 1; s <= 12; s++) if (DIST[dice][s]) value += DIST[dice][s] * ownGain(me, s, others, n);
    if (dice === 2 && me.landmarks.park) value *= 7 / 6;        // ゾロ目でもう1回
    if (me.landmarks.tower) value += Math.max(0.3, Math.abs(value) * 0.15); // 悪い目を振り直せる
    return value;
}

function bestDice(me, others, n) {
    if (!me.landmarks.station) return 1;
    return ownTurnValue(me, 2, others, n) > ownTurnValue(me, 1, others, n) ? 2 : 1;
}

// ほかの人の番に入る見込み（青と赤）。ほかの人は、駅があれば2個で振ると見る
function othersTurnValue(me, others, n) {
    let value = 0;
    others.forEach(o => {
        const dist = DIST[o.landmarks.station ? 2 : 1];
        for (const key of ESTABLISHMENT_ORDER) {
            const card = ESTABLISHMENTS[key];
            if (!me.cards[key] || (card.color !== 'blue' && card.color !== 'red')) continue;
            const p = card.rolls.reduce((s, r) => s + dist[r], 0);
            value += p * me.cards[key] * (card.color === 'red' ? Math.min(cardIncome(me, key, n), o.coins + 2) : cardIncome(me, key, n));
        }
    });
    return value;
}

// 1周あたりの見込み
export function incomePerRound(me, others, n) {
    const own = Math.max(ownTurnValue(me, 1, others, n), me.landmarks.station ? ownTurnValue(me, 2, others, n) : -Infinity);
    return own + othersTurnValue(me, others, n);
}

const remainingCost = (me) => LANDMARK_ORDER.reduce((s, k) => s + (me.landmarks[k] ? 0 : LANDMARKS[k].cost), 0);

// 勝つまでにかかる周の数の見積もり（小さいほどよい）
function roundsToWin(me, others, n, minIncome = 0.3) {
    const need = remainingCost(me) - me.coins;
    if (need <= 0) return 0;
    return need / Math.max(minIncome, incomePerRound(me, others, n));
}

// 建てたあとの自分
function afterBuild(me, key) {
    const next = cloneMe(me);
    if (LANDMARKS[key]) {
        next.coins -= LANDMARKS[key].cost;
        next.landmarks[key] = true;
    } else {
        next.coins -= ESTABLISHMENTS[key].cost;
        next.cards[key] = (next.cards[key] ?? 0) + 1;
    }
    return next;
}

// CPU 用の乱数（ゲームの乱数とは別。状態から決まるので、同じ場面では同じ手になる）
const cpuRandom = (game, seat) => createRandom((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1) ^ (seat * 7919)) >>> 0);

// ---- 手を選ぶ ----

// 打てる手から、でたらめに選ぶ（やさしいが使う）
function randomCommand(game, seat, rand) {
    const pick = (list) => list[Math.floor(rand() * list.length)];
    switch (game.phase) {
        case 'roll': return { type: 'roll', dice: game.canRollTwo(seat) && rand() < 0.5 ? 2 : 1 };
        case 'reroll': return { type: rand() < 0.5 ? 'keep' : 'reroll' };
        case 'tv': return { type: 'tv', target: pick(game.tvTargets(seat)) };
        case 'trade': {
            const targets = game.players.filter(p => p.id !== seat && game.tradeable(p.id).length);
            const mine = game.tradeable(seat);
            if (!targets.length || !mine.length || rand() < 0.5) return { type: 'skipTrade' };
            const target = pick(targets);
            return { type: 'trade', give: pick(mine), target: target.id, take: pick(game.tradeable(target.id)) };
        }
        case 'build': {
            const list = game.buildable(seat);
            const i = Math.floor(rand() * (list.length + 1));
            return i === list.length ? { type: 'pass' } : { type: 'build', card: list[i] };
        }
        default: return null;
    }
}

export function chooseCommand(game, seat = game.current, level = game.players[seat].cpuLevel, careless = true, settings = SEARCH) {
    const me = game.players[seat];
    const others = game.players.filter(p => p.id !== seat);
    const n = game.players.length;
    level = normalizeLevel(level);
    const rand = cpuRandom(game, seat);
    // ふつうは、勝ちが決まるランドマークは見落とさない
    if (level === 'normal' && game.phase === 'build' && landmarkCount(me) === LANDMARK_ORDER.length - 1) {
        const last = game.buildable(seat).find(key => LANDMARKS[key]);
        if (last) return { type: 'build', card: last };
    }
    // つよいは、候補の手ごとに最後まで試し打ちして選ぶ（ヒントは careless が false なので、見込みだけで決める）
    if (careless && level === 'strong' && settings) return searchCommand(game, seat, settings, rand);
    if (careless && RANDOM_RATE[level] && rand() < RANDOM_RATE[level]) return randomCommand(game, seat, rand);
    const tuning = TUNING[level === 'strong' ? 'strong' : 'normal'];

    switch (game.phase) {
        case 'roll': {
            if (!game.canRollTwo(seat)) return { type: 'roll', dice: 1 };
            return { type: 'roll', dice: bestDice(me, others, n) };
        }
        case 'reroll': {
            const actual = ownGain(me, game.diceSum, others, n);
            const dice = game.dice.length;
            let expected = 0;
            for (let s = 1; s <= 12; s++) expected += DIST[dice][s] * ownGain(me, s, others, n);
            const bonus = game.isDoubles && me.landmarks.park ? expected : 0;
            return { type: actual + bonus < expected - tuning.rerollMargin ? 'reroll' : 'keep' };
        }
        case 'tv': {
            const targets = game.tvTargets(seat).map(id => game.players[id]);
            targets.sort((a, b) => (b.coins - a.coins) || (landmarkCount(b) - landmarkCount(a)) || (a.id - b.id));
            return { type: 'tv', target: targets[0].id };
        }
        case 'trade':
            return chooseTrade(game, seat, tuning);
        case 'build':
            return chooseBuild(game, seat, tuning, careless ? rand : null);
        default:
            return null;
    }
}

function chooseBuild(game, seat, tuning, rand) {
    const me = game.players[seat];
    const others = game.players.filter(p => p.id !== seat);
    const n = game.players.length;
    let best = { type: 'pass' };
    // つい買う：ランドマークに届かない番は、ときどき、コインをためるかを考えずに施設を買う
    if (rand && tuning.impulse && !game.buildable(seat).some(key => LANDMARKS[key]) && rand() < tuning.impulse) {
        const shops = game.buildable(seat);
        if (shops.length) return { type: 'build', card: shops[Math.floor(rand() * shops.length)] };
    }
    // 見送りより少しでもよい手だけを選ぶ。ランドマークは、コインを相手に取られなくなるので少し有利に見る
    let bestScore = roundsToWin(me, others, n, tuning.minIncome);
    for (const key of game.buildable(seat)) {
        const next = afterBuild(me, key);
        const score = roundsToWin(next, others, n, tuning.minIncome) - (LANDMARKS[key] ? tuning.landmarkBonus + bestScore * tuning.landmarkRate : 0);
        if (score < bestScore - 1e-9) {
            bestScore = score;
            best = { type: 'build', card: key };
        }
    }
    return best;
}

function chooseTrade(game, seat, tuning) {
    const me = game.players[seat];
    const n = game.players.length;
    const others = game.players.filter(p => p.id !== seat);
    const base = incomePerRound(me, others, n);
    let best = null;
    let bestGain = tuning.tradeGain;
    for (const target of others) {
        for (const give of game.tradeable(seat)) {
            for (const take of game.tradeable(target.id)) {
                if (give === take) continue;
                const next = cloneMe(me);
                next.cards[give] -= 1;
                next.cards[take] = (next.cards[take] ?? 0) + 1;
                const gain = incomePerRound(next, others, n) - base;
                if (gain > bestGain) {
                    bestGain = gain;
                    best = { type: 'trade', give, target: target.id, take };
                }
            }
        }
    }
    return best ?? { type: 'skipTrade' };
}

// ---- つよい：候補の手ごとに最後まで試し打ちする（cpu-search.js） ----

// 試す手の一覧
function candidates(game, seat, settings) {
    switch (game.phase) {
        case 'roll': return game.canRollTwo(seat) ? [{ type: 'roll', dice: 1 }, { type: 'roll', dice: 2 }] : [{ type: 'roll', dice: 1 }];
        case 'reroll': return [{ type: 'keep' }, { type: 'reroll' }];
        case 'tv': return game.tvTargets(seat).map(target => ({ type: 'tv', target }));
        case 'build': return [{ type: 'pass' }, ...game.buildable(seat).map(card => ({ type: 'build', card }))];
        case 'trade': {
            // 交換は組が多いので、見込みの大きいものだけを試す
            const others = game.players.filter(p => p.id !== seat);
            const scored = [];
            for (const target of others) {
                for (const give of game.tradeable(seat)) {
                    for (const take of game.tradeable(target.id)) {
                        if (give === take) continue;
                        const me = cloneMe(game.players[seat]);
                        const other = cloneMe(target);
                        me.cards[give] -= 1;
                        me.cards[take] = (me.cards[take] ?? 0) + 1;
                        other.cards[take] -= 1;
                        other.cards[give] = (other.cards[give] ?? 0) + 1;
                        const rest = others.map(o => (o === target ? other : o));
                        scored.push({ value: incomePerRound(me, rest, game.players.length), command: { type: 'trade', give, target: target.id, take } });
                    }
                }
            }
            scored.sort((a, b) => b.value - a.value);
            return [{ type: 'skipTrade' }, ...scored.slice(0, settings.trades).map(x => x.command)];
        }
        default: return [];
    }
}

function searchCommand(game, seat, settings, rand) {
    const list = candidates(game, seat, settings);
    if (list.length <= 1) return list[0] ?? null;
    // 勝ちが決まるランドマークは、そのまま建てる
    if (game.phase === 'build' && landmarkCount(game.players[seat]) === LANDMARK_ORDER.length - 1) {
        const last = list.find(c => c.type === 'build' && LANDMARKS[c.card]);
        if (last) return last;
    }
    return playSearch(game, seat, list, chooseCommand(game, seat, 'strong', false), rand, settings);
}

// ---- 進める ----

export function isCpuTurn(game) {
    return !game.isOver() && game.players[game.current].isCPU;
}

// 操作を待っている CPU に1手打たせる。思わぬ選択を求められたら、いちばん単純な手で進める
// settings：つよいの試し打ちの量（オンラインは少なくする）
export function runCpuStep(game, seat = game.current, level, settings) {
    const command = chooseCommand(game, seat, level, true, settings);
    if (command && game.applyCommand(seat, command)) return command;
    const fallback = { roll: { type: 'roll', dice: 1 }, reroll: { type: 'keep' }, tv: { type: 'tv', target: game.tvTargets(seat)[0] },
        trade: { type: 'skipTrade' }, build: { type: 'pass' } }[game.phase];
    if (fallback && game.applyCommand(seat, fallback)) return fallback;
    return null;
}


// ヒント：人の番に、CPU（いちばん強い設定）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(!game.isOver() && game.current === seat)) return null;
    return chooseCommand(game, seat, 'normal', false);
}
