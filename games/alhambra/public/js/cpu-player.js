/**
 * CPU の手を決める（DOM に依存しない）
 * - 見るのは公開の情報（市場・各自のアルハンブラ・ダーク）と自分の手札だけ。相手の手札・山札・袋はのぞかない
 * - ゲームの乱数は使わない。判断の揺れには、シードと手数と席から作った別の乱数を使う（記録の再現がずれないように）
 * - 方針：建物の価値を「残りの得点の回数で見た、その種類の順位が上がって増える点」と「置いて伸びる城壁」で見積もり、
 *         払い過ぎの少ない買い物を選ぶ。ちょうどの額なら、もう一度行動できるので高く見る。
 *         買う価値が低ければ、欲しい建物を買えるようになるお金を取る
 * - 強すぎないように、人間らしい見落としを混ぜる（市場の建物の一部を見ていない・評価が揺れる・買えるのに見送る・
 *   置き場所をよく考えない・多数の争いを甘く見る）
 */

import Game, { TILES, TYPES, SCORING, SCORE_1, SCORE_2, CURRENCIES, TAKE_LIMIT, rankPoints } from './game.js';
import { placeSpots, longestWall, countTypes, keyOf } from './layout.js';
import { createRandom, shuffle } from './random.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

// 強さの設定。easy・normal・strong が画面で選べる CPU。strong は見落としがなく、お金を取るのを控えめに見て、安い建物へ寄らない
// easy は、1割ほどだけ normal の手を選び、あとは打てる手からでたらめに選ぶ（random）
export const PROFILES = {
    easy: { random: true, sensible: 0.1 },
    normal: { overlook: 0.4, noise: 3.5, future: 0.6, skipBuy: 0.15, looseSpot: 0.3, majority: 0.8 },
    // search：行動は、見えない札と袋を配り直して、turns 手番先まで試し打ちして選ぶ（samples は配り直しの数、steps は進める操作の合計。打ち切りは時間でなく数で）
    strong: { overlook: 0, noise: 0, future: 0.8, skipBuy: 0, looseSpot: 0, majority: 1, money: 0.25, costPenalty: 0, search: { turns: 4, samples: 7, steps: 500, takes: 3 } }
};
// オンラインは、CPU の手を人の番まで続けて計算するので、試し打ちを減らす
export const ONLINE_STRONG = { ...PROFILES.strong, search: { turns: 4, samples: 4, steps: 160, takes: 2 } };
export { CPU_LEVELS };

// 強さの名前を今の3つへ読み替える（保存・設定から読むとき）。知らない名前は normal
export const normalizeLevel = createNormalizeLevel();

export const isCpuTurn = (game) => !game.isOver() && game.players[game.actors()[0]]?.isCPU === true;

function cpuRandom(game, seat) {
    let h = (game.options.seed ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ game.commands.length, 0x85EBCA6B) >>> 0;
    h = Math.imul(h ^ (seat + 1) * 0x27D4EB2F, 0xC2B2AE35) >>> 0;
    return createRandom(h);
}

const profileOf = (game, seat) => PROFILES[normalizeLevel(game.players[seat].cpuLevel)];

// これからの得点の回の重み（次の回は1、その先は future）
const roundWeights = (game, future) => [0, 1, 2].filter(r => r >= game.roundsScored).map((r, i) => ({ round: r, weight: i === 0 ? 1 : future }));

// その種類を1枚増やしたときに増える点の見込み
function typeGain(game, seat, type, weights) {
    const entries = game.players.map(p => ({ id: p.id, count: countTypes(p.layout)[type] }));
    if (game.dirk) entries.push({ id: 'dirk', count: game.dirkCounts()[type] });
    let gain = 0;
    weights.forEach(({ round, weight }) => {
        const table = SCORING[round][type];
        const before = rankPoints(entries, table).get(seat) ?? 0;
        const after = rankPoints(entries.map(e => (e.id === seat ? { ...e, count: e.count + 1 } : e)), table).get(seat) ?? 0;
        gain += (after - before) * weight;
    });
    return gain;
}

// 置き場所の良さ：城壁の伸び＋この先も置ける場所の多さ
function bestSpot(game, seat, tile, weights) {
    const layout = game.players[seat].layout;
    const spots = placeSpots(layout, tile);
    if (spots.length === 0) return null;
    const wallBefore = longestWall(layout);
    const scale = weights.reduce((s, w) => s + w.weight, 0);
    let best = null;
    for (const [x, y] of spots) {
        const after = { ...layout, [keyOf(x, y)]: tile };
        const wall = (longestWall(after) - wallBefore) * scale;
        // 噴水に近いほど、ほかの建物を置ける場所が残りやすい
        const spread = -0.05 * (Math.abs(x) + Math.abs(y));
        const value = wall + spread;
        if (!best || value > best.value) best = { x, y, value, wall };
    }
    return best;
}

// 建物の価値（置けなければ、予備に置く分だけ低く見る）
function tileValue(game, seat, tile, weights, majority = 1) {
    const spot = bestSpot(game, seat, tile, weights);
    const gain = typeGain(game, seat, TILES[tile].type, weights) * majority;
    if (!spot) return gain * 0.2;
    return gain + spot.wall + 0.6;
}

// 払い方：値段以上で、払い過ぎが最も少なく、枚数の少ないカードの組
export function bestPayment(cards, cost) {
    const n = Math.min(cards.length, 14);
    // 合計ごとに、枚数が最も少なく、前のほうの札を使う組（mask）を残す
    const found = [{ count: 0, mask: 0 }];
    for (let i = 0; i < n; i++) {
        const value = cards[i].value;
        for (let sum = found.length - 1; sum >= 0; sum--) {
            const from = found[sum];
            if (!from) continue;
            const count = from.count + 1;
            const mask = from.mask | (1 << i);
            const to = found[sum + value];
            if (!to || count < to.count || (count === to.count && mask < to.mask)) found[sum + value] = { count, mask };
        }
    }
    for (let sum = Math.max(cost, 1); sum < found.length; sum++) {
        if (found[sum]) return { ids: cards.filter((_, i) => found[sum].mask & (1 << i)).map(c => c.id), over: sum - cost };
    }
    return null;
}

// 手番の CPU の操作を1つ決める
// ヒント：人の番に、CPU（ふつう）が選ぶ操作。CPU と同じく、自分の手札と公開の場から決める。手は打たない
export function suggest(game, seat) {
    if (game.isOver() || !game.actors().includes(seat)) return null;
    return chooseCpuCommand(game, seat, PROFILES.normal);
}

export function chooseCpuCommand(game, seat = game.actors()[0], profile = profileOf(game, seat)) {
    const random = cpuRandom(game, seat);
    if (profile.random) {
        // やさしい：1割ほどはふつうの手。あとは打てる手（建物の購入・お金・終わり・置き場所）からでたらめに選ぶ
        if (random() >= profile.sensible) {
            if (game.phase === 'place' || game.phase === 'final') {
                const tile = game.phase === 'final' ? game.finalQueue[0].tile : game.bought[0];
                const spots = placeSpots(game.players[seat].layout, tile);
                const pick = Math.floor(random() * (spots.length + 1));
                if (pick < spots.length) return { type: 'place', tile, to: 'alhambra', x: spots[pick][0], y: spots[pick][1] };
                return { type: 'place', tile, to: 'reserve' };
            }
            const commands = game.sampleCommands();
            if (commands.length > 0) return commands[Math.floor(random() * commands.length)];
        }
        profile = PROFILES.normal;
    }
    if (profile.search && game.phase === 'action') return searchCommand(game, seat, profile);
    const weights = roundWeights(game, profile.future);
    if (game.phase === 'place' || game.phase === 'final') {
        const tile = game.phase === 'final' ? game.finalQueue[0].tile : game.bought[0];
        const spots = placeSpots(game.players[seat].layout, tile);
        if (spots.length > 0 && random() < profile.looseSpot) {
            const [x, y] = spots[Math.floor(random() * spots.length)];
            return { type: 'place', tile, to: 'alhambra', x, y };
        }
        const spot = bestSpot(game, seat, tile, weights);
        return spot ? { type: 'place', tile, to: 'alhambra', x: spot.x, y: spot.y } : { type: 'place', tile, to: 'reserve' };
    }
    const player = game.players[seat];
    const hand = player.hand.map(id => game.card(id));
    const options = [];
    const noise = () => (random() * 2 - 1) * profile.noise;

    // 買う
    const values = new Map();
    game.market.forEach((tile, slot) => {
        if (tile === null || random() < profile.overlook) return;
        const value = tileValue(game, seat, tile, weights, profile.majority);
        values.set(slot, value);
        const pay = bestPayment(hand.filter(c => c.currency === CURRENCIES[slot]), TILES[tile].cost);
        if (!pay || random() < profile.skipBuy) return;
        const score = value - pay.over * (profile.overpay ?? 0.6) + (pay.over === 0 ? (profile.exactBonus ?? 2) : 0) - TILES[tile].cost * (profile.costPenalty ?? 0.1) + noise();
        options.push({ score, command: { type: 'buy', slot, cards: pay.ids } });
    });

    // お金を取る（1枚か、合計5までの組）
    const money = game.moneyMarket.map((card, slot) => (card === null || card === undefined ? null : { ...game.card(card), slot })).filter(Boolean);
    const combos = [];
    money.forEach(c => combos.push([c]));
    for (let mask = 1; mask < (1 << money.length); mask++) {
        const picked = money.filter((_, i) => mask & (1 << i));
        if (picked.length > 1 && picked.reduce((s, c) => s + c.value, 0) <= TAKE_LIMIT) combos.push(picked);
    }
    combos.forEach(picked => {
        let score = picked.reduce((s, c) => s + c.value, 0) * (profile.money ?? 0.45) + noise() * 0.5;
        // 欲しい建物を買えるようになる・ちょうどで払えるようになる分
        values.forEach((value, slot) => {
            const tile = game.market[slot];
            const mine = hand.filter(c => c.currency === CURRENCIES[slot]);
            const added = picked.filter(c => c.currency === CURRENCIES[slot]);
            if (added.length === 0) return;
            const before = bestPayment(mine, TILES[tile].cost);
            const after = bestPayment([...mine, ...added], TILES[tile].cost);
            if (!after) return;
            if (!before) score += Math.max(0, value) * (profile.enable ?? 0.35);
            if (after.over === 0 && (!before || before.over > 0)) score += profile.exactMoney ?? 0.8;
        });
        options.push({ score, command: { type: 'take', slots: picked.map(c => c.slot) } });
    });

    // 作り直す：予備の建物を置けるなら足す
    (profile.noRedesign ? [] : player.reserve).forEach(tile => {
        const spot = bestSpot(game, seat, tile, weights);
        if (!spot) return;
        const score = typeGain(game, seat, TILES[tile].type, weights) + spot.wall + noise() * 0.5;
        options.push({ score, command: { type: 'redesign', op: 'add', tile, x: spot.x, y: spot.y } });
    });

    if (game.actionsTaken > 0 || options.length === 0) options.push({ score: profile.endScore ?? 0.3, command: { type: 'end' } });
    options.sort((a, b) => b.score - a.score);
    return options[0].command;
}

// ---- つよいの試し打ち ----

// 見えないもの（相手の手札・お金の山札・袋の並び）を、公開の枚数と自分の手札だけから作り直した写し。差し込まれた関数は写さない
export function imagine(game, seat, random) {
    const mine = new Set([...game.players[seat].hand, ...game.moneyMarket]);
    const money = shuffle(game.cards.map(c => c.id).filter(id => !mine.has(id)), random);
    const players = game.players.map(p => ({
        id: p.id, name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel, score: p.score, rounds: [],
        hand: p.id === seat ? [...p.hand] : money.splice(0, p.hand.length),
        layout: { ...p.layout }, reserve: [...p.reserve]
    }));
    // 得点のカードの場所は、決まり（山の2つ目と4つ目に混ざる）からの見当で決める
    const pending = [SCORE_1, SCORE_2].slice(game.roundsScored);
    const deck = money.splice(0, game.deck.length - pending.length);
    const length = game.cards.length - Math.round(game.players.length * 4.5) - 2;
    const drawn = Math.max(0, length - game.deck.length);
    pending.forEach(card => {
        const [from, to] = card === SCORE_1 ? [0.2, 0.4] : [0.6, 0.8];
        const low = Math.max(drawn, length * from);
        const at = Math.floor(low + random() * Math.max(1, length * to - low)) - drawn;
        deck.splice(Math.min(deck.length, Math.max(0, at)), 0, card);
    });
    const seen = new Set([...game.market, ...(game.dirk?.tiles ?? []), ...game.bought, ...game.finalQueue.map(f => f.tile)]);
    game.players.forEach(p => [...Object.values(p.layout), ...p.reserve].forEach(t => seen.add(t)));
    const copy = Object.create(Game.prototype);
    Object.assign(copy, {
        options: { ...game.options }, random, cards: game.cards, players,
        dirk: game.dirk ? { tiles: [...game.dirk.tiles], score: game.dirk.score, rounds: [] } : null,
        bag: shuffle(TILES.map(t => t.id).filter(t => !seen.has(t)), random).slice(0, game.bag.length),
        market: [...game.market], moneyMarket: [...game.moneyMarket], deck, discard: money,
        current: game.current, startPlayer: game.startPlayer, phase: game.phase, actionsTaken: game.actionsTaken,
        bought: [...game.bought], finalQueue: game.finalQueue.map(f => ({ ...f })), roundsScored: game.roundsScored, turn: game.turn,
        winners: [], commands: [], logs: [], events: [], logDropped: 0, eventSeq: 0, lastError: null
    });
    copy.log = () => {};
    copy.emit = () => {};
    return copy;
}

// 打ち切ったところの良さ：これからの得点の見込みと手持ちを足して、いちばん強い相手との差を見る
function evaluate(game, seat) {
    const totals = game.players.map(p => p.score);
    if (game.isOver()) return totals[seat] - Math.max(...totals.filter((_, i) => i !== seat)) + (game.winners.includes(seat) ? 15 : -15);
    const entries = game.players.map(p => ({ id: p.id, counts: countTypes(p.layout) }));
    if (game.dirk) entries.push({ id: 'dirk', counts: game.dirkCounts() });
    const walls = game.players.map(p => longestWall(p.layout));
    [0, 1, 2].filter(r => r >= game.roundsScored).forEach((round, i) => {
        const weight = i === 0 ? 0.8 : 0.5;
        TYPES.forEach(type => rankPoints(entries.map(e => ({ id: e.id, count: e.counts[type] })), SCORING[round][type])
            .forEach((value, id) => { if (id !== 'dirk') totals[id] += value * weight; }));
        walls.forEach((wall, id) => { totals[id] += wall * weight; });
    });
    game.players.forEach(p => { totals[p.id] += game.handTotal(p) * 0.25; });
    return totals[seat] - Math.max(...totals.filter((_, i) => i !== seat));
}

// 試す行動：見込みで選んだ手・買える建物・多く取れるお金
function candidates(game, seat, usual, takes) {
    const list = [usual];
    const hand = game.players[seat].hand.map(id => game.card(id));
    game.market.forEach((tile, slot) => {
        if (tile === null) return;
        const pay = bestPayment(hand.filter(c => c.currency === CURRENCIES[slot]), TILES[tile].cost);
        if (pay) list.push({ type: 'buy', slot, cards: pay.ids });
    });
    const money = game.moneyMarket.map((id, slot) => (id === null ? null : { value: game.card(id).value, slot })).filter(Boolean);
    const combos = [];
    for (let mask = 1; mask < (1 << money.length); mask++) {
        const picked = money.filter((_, i) => mask & (1 << i));
        const total = picked.reduce((s, c) => s + c.value, 0);
        if (picked.length === 1 || total <= TAKE_LIMIT) combos.push({ slots: picked.map(c => c.slot), total });
    }
    combos.sort((a, b) => b.total - a.total).slice(0, takes).forEach(c => list.push({ type: 'take', slots: c.slots }));
    if (game.actionsTaken > 0) list.push({ type: 'end' });
    const key = (c) => [c.type, c.slot, c.slots?.join()].join('|');
    return list.filter((c, i) => list.findIndex(o => key(o) === key(c)) === i);
}

// 同じ配り直しでどの手も試し、打ち切ったところの良さの平均で選ぶ
function searchCommand(game, seat, profile) {
    const { samples, steps, takes } = profile.search;
    // 打ち切りは、全員の手番が同じ回数になるところで（途中で切ると、先に打った人が良く見える）
    const turns = game.players.length * Math.ceil(profile.search.turns / game.players.length);
    const plain = { ...profile, search: null };
    const inside = { ...plain, noRedesign: true }; // 試し打ちの中では、作り直しを考えない（時間がかかる）
    const usual = chooseCpuCommand(game, seat, plain);
    // ちょうどの額の購入は、もう一度行動できて損がないので、試さずに買う
    if (usual.type === 'buy' && usual.cards.reduce((s, id) => s + game.card(id).value, 0) === TILES[game.market[usual.slot]].cost) return usual;
    const list = candidates(game, seat, usual, takes);
    if (list.length < 2) return usual;
    const random = cpuRandom(game, seat);
    const totals = list.map(() => 0);
    let spent = 0;
    let done = 0;
    while (done < samples && (done < 2 || spent < steps)) {
        const seed = Math.floor(random() * 4294967296);
        list.forEach((command, i) => {
            const sim = imagine(game, seat, createRandom(seed));
            if (!sim.applyCommand(seat, command)) {
                totals[i] -= 1000;
                return;
            }
            let passed = 0;
            let last = sim.current;
            while (!sim.isOver() && passed < turns) {
                const who = sim.actors()[0];
                if (!sim.applyCommand(who, chooseCpuCommand(sim, who, inside))) break;
                spent++;
                if (sim.current !== last) {
                    passed++;
                    last = sim.current;
                }
            }
            totals[i] += evaluate(sim, seat);
        });
        done++;
    }
    // 見込みで選んだ手は、同じくらいなら選ぶ
    let best = 0;
    const score = (i) => totals[i] / done + (i === 0 ? 2 : 0);
    list.forEach((_, i) => { if (score(i) > score(best)) best = i; });
    return list[best];
}

// CPU に1手打たせる。決めた手が断られたら、できる手を順に試す（必ず前に進める）
export function runCpuStep(game, seat = game.actors()[0], profile) {
    if (game.isOver() || !game.actors().includes(seat)) return false;
    let command = null;
    try {
        command = chooseCpuCommand(game, seat, profile ?? profileOf(game, seat));
    } catch (error) {
        console.error(error);
    }
    if (command && game.applyCommand(seat, command)) return true;
    return game.sampleCommands().some(c => game.applyCommand(seat, c));
}

