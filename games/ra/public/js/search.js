/**
 * 「つよい」の先読み（DOM に依存しない）
 * - ビューと、袋に残るタイルの内訳（順番は使わない）から局面を作り直す。袋の順と、ほかの人の裏の太陽駒は仮に決める
 * - 手（引く・ラー宣言する・神で取る・太陽駒を出す・見送る）ごとに、時代の終わりまで両者を手早い判断で進め、
 *   点と残るタイル・太陽駒の見込みの差がいちばん大きくなる手を選ぶ。どの手も同じ仮定で比べる
 * - 読む量は、時間ではなく打ってみる回数で決める
 */

import Game from './game.js';
import { createRandom, shuffle } from './random.js';
import { MONUMENTS, POINTS, SUN_SETS, AUCTION_MAX } from './data.js';

export const SEARCH = { rollouts: 100, margin: 0, wary: 8 }; // rollouts：打ってみる回数（手の数で分ける）。margin・wary：下の marginOf

// 残りの時代で、残るタイルと太陽駒が点になる見込みの重み
const FUTURE = { monument: 1, sun: 0.25, pharaoh: 1.5, nile: 1, win: 20 };
const GROWTH = { 1: 0.8, 2: 2.2, 3: 1.5, 4: 1 };
const MAX_GOD_PICKS = 3;
const MAX_STEPS = 1000;

// ---- ほかの人の打ち方の見立て ----

// 打ってみる中の、ほかの人の打ち方。bidAt・raAt：トラックがこの枚数以上なら競る・ラー宣言する。big：大きい太陽駒を出す
// usual はふつうの CPU の判断そのもの。weight：何も見ていないうちの割合
export const STYLES = [
    { name: 'usual', weight: 0.7 },
    { name: 'patient', weight: 0.08, bidAt: 4, raAt: 7 },   // たまってから競る
    { name: 'stingy', weight: 0.07, bidAt: 6, raAt: 8 },    // ほとんど競らない
    { name: 'greedy', weight: 0.08, bidAt: 1, raAt: 5 },    // すぐ競る
    { name: 'hasty', weight: 0.07, bidAt: 2, raAt: 3, big: true } // 早くラーを言い、大きい太陽駒で取る
];

// この対局の操作の記録を初めからたどり、席ごとに、どの打ち方らしいかの割合を出す
// 使うのは、その時点で全員に見えていたもの（トラック・表の太陽駒・手元のタイル）だけ。usual(view) は、ふつうの CPU がその場面で選ぶ手
export function readStyles(record, usual) {
    const game = new Game(record.players, record.options);
    const weights = game.players.map(() => STYLES.map(style => style.weight));
    for (const { playerId, command } of record.commands) {
        const view = lightView(game);
        const choice = command.type === 'draw' || command.type === 'ra'
            ? view.phase === 'play' && view.auctionTrack.length < AUCTION_MAX
            : (command.type === 'bid' || command.type === 'pass') && !view.mustBid
                && view.players[playerId].suns.some(sun => sun > (view.auction.high?.sun ?? 0));
        if (choice) {
            const normal = usual(view);
            const next = STYLES.map((style, i) => {
                if (!style.bidAt) return weights[playerId][i] * (normal.type === command.type ? 0.85 : 0.15);
                const should = styleCommand(view, style);
                const fit = should.type !== command.type ? 0.1 : should.sun === command.sun ? 0.9 : 0.5;
                return weights[playerId][i] * fit;
            });
            const total = next.reduce((x, y) => x + y, 0);
            weights[playerId] = next.map(w => w / total);
        }
        if (!game.applyCommand(playerId, command)) break;
    }
    return weights;
}

function sampleStyle(weights, random) {
    let left = random();
    const i = weights.findIndex(w => (left -= w) < 0);
    return STYLES[i < 0 ? 0 : i];
}

// 打ち方 style の人が選ぶ手
function styleCommand(view, style) {
    if (view.phase === 'auction') {
        const high = view.auction.high?.sun ?? 0;
        const over = view.players[view.you].suns.filter(sun => sun > high); // 大きい順
        if (!over.length) return { type: 'pass' };
        if (view.mustBid) return { type: 'bid', sun: over.at(-1) };
        if (view.auctionTrack.length < style.bidAt) return { type: 'pass' };
        return { type: 'bid', sun: style.big ? over[0] : over.at(-1) };
    }
    const track = view.auctionTrack.length;
    return { type: track >= style.raAt || track >= AUCTION_MAX ? 'ra' : 'draw' };
}

// 相手が「ふつう」に見えないほど、手早い判断の手から変えるのに、大きい差を求める（1回あたりの点）
function marginOf(weights, seat, { margin, wary }) {
    const others = weights.filter((_, id) => id !== seat);
    const usual = others.reduce((sum, w) => sum + w[0], 0) / others.length;
    return margin + wary * Math.max(0, 1 - usual / STYLES[0].weight);
}

// ビューから、先を進められる局面を作る。hidden：ほかの人の裏の太陽駒に入れる値（足りない分は順に取る）
function imagine(view, bag, hidden) {
    const game = Object.create(Game.prototype);
    let at = 0;
    const players = view.players.map(p => ({
        id: p.id, name: '', score: p.score, tiles: { ...p.tiles },
        suns: [
            ...p.suns.map(value => ({ value, up: true })),
            ...(p.id === view.you ? p.downSuns : Array.from({ length: p.downCount }, () => hidden[at++])).map(value => ({ value, up: false }))
        ]
    }));
    const a = view.auction;
    Object.assign(game, {
        players, bag: [...bag],
        center: view.center, epoch: view.epoch, epochs: view.epochs, raTrack: view.raTrack,
        auctionTrack: [...view.auctionTrack], current: view.current, phase: view.phase,
        auction: a ? { ...a, order: [...a.order], high: a.high ? { ...a.high } : null, bids: { ...a.bids } } : null,
        disasters: [], after: null, epochScores: [], finalScores: null, ranking: null, winner: null,
        commands: [], logs: [], logDropped: 0, events: [], eventSeq: 0, lastError: null,
        emit() {}, log() {}
    });
    return game;
}

// 局面を、判断に使う所だけのビューにする
function lightView(game) {
    const seat = game.actors()[0];
    return {
        you: seat,
        players: game.players.map(p => ({ id: p.id, tiles: p.tiles, suns: p.suns.filter(s => s.up).map(s => s.value).sort((x, y) => y - x) })),
        epochs: game.epochs, epoch: game.epoch, raTrack: game.raTrack, raLimit: game.raLimit,
        auctionTrack: game.auctionTrack, auction: game.auction, center: game.center, phase: game.phase,
        mustBid: game.phase === 'auction' && game.mustBid(seat),
        disaster: game.phase === 'disaster' ? game.disasters[0] : null
    };
}

// その人の点と、残るものの見込み
function worth(game, p) {
    const left = game.epochs - game.epoch + 1;
    const count = (t) => p.tiles[t] ?? 0;
    const kinds = MONUMENTS.filter(t => count(t) > 0);
    let monument = POINTS.monumentKinds[kinds.length];
    for (const t of kinds) monument += (POINTS.monumentSame[count(t)] ?? 0) + (GROWTH[count(t)] ?? 0) * left / 3;
    const suns = p.suns.reduce((sum, s) => sum + s.value, 0);
    return p.score + monument * FUTURE.monument + suns * FUTURE.sun
        + (count('pharaoh') * FUTURE.pharaoh + count('nile') * FUTURE.nile) * left / 2;
}

function outcome(game, seat) {
    const others = game.players.filter(p => p.id !== seat);
    if (game.isOver()) {
        return (game.winner === seat ? FUTURE.win : 0) + game.players[seat].score - Math.max(...others.map(p => p.score));
    }
    return worth(game, game.players[seat]) - Math.max(...others.map(p => worth(game, p)));
}

// いまの時代の終わりまで進める
function playEpoch(game, policy, random, styles) {
    const epoch = game.epoch;
    for (let i = 0; i < MAX_STEPS && !game.isOver() && game.epoch === epoch; i++) {
        const view = lightView(game);
        const style = styles[view.you];
        const command = style?.bidAt && view.phase !== 'disaster' ? styleCommand(view, style) : policy(view, random);
        if (!game.applyCommand(view.you, command)) return;
    }
}

// 比べる手。神は、値打ちの高いタイルから 1〜3枚
function candidates(view, tileValue) {
    const me = view.players[view.you];
    if (view.phase === 'auction') {
        const high = view.auction.high?.sun ?? 0;
        const bids = me.suns.filter(s => s > high).map(sun => ({ type: 'bid', sun }));
        return view.mustBid ? bids : [...bids, { type: 'pass' }];
    }
    if (view.phase !== 'play') return [];
    const track = view.auctionTrack;
    const list = track.length < AUCTION_MAX ? [{ type: 'draw' }, { type: 'ra' }] : [{ type: 'ra' }];
    const slots = track.map((t, i) => ({ t, i, value: t === 'god' ? 0 : tileValue(t) })).filter(x => x.t !== 'god').sort((a, b) => b.value - a.value);
    for (let k = 1; k <= Math.min(me.tiles.god ?? 0, slots.length, MAX_GOD_PICKS); k++) list.push({ type: 'god', slots: slots.slice(0, k).map(x => x.i) });
    return list;
}

// view の席の手を選ぶ。first：手早い判断の手（差がなければこれ）、bag：袋に残るタイル（並びは使わない）
export function searchCommand(view, bag, random, { first, policy, tileValue, weights, rollouts = SEARCH.rollouts }) {
    const list = candidates(view, tileValue);
    if (list.length <= 1 || rollouts <= 0) return first;
    const key = JSON.stringify(first);
    let chosen = list.findIndex(c => JSON.stringify(c) === key);
    if (chosen < 0) chosen = list.push(first) - 1;
    // ほかの人の裏の太陽駒は、全部の値から、見えている値を除いた残り
    const pool = [1, ...SUN_SETS[view.players.length].flat()];
    [view.center, ...view.players.flatMap(p => p.suns), ...view.players[view.you].downSuns]
        .forEach(value => pool.splice(pool.indexOf(value), 1));
    const sorted = [...bag].sort();
    const totals = list.map(() => 0);
    const times = Math.max(4, Math.floor(rollouts / list.length));
    for (let n = 0; n < times; n++) {
        const tiles = shuffle([...sorted], random);
        const suns = shuffle([...pool], random);
        const seed = Math.floor(random() * 2 ** 32);
        // ほかの人の打ち方は、回ごとに、見立ての割合で決める（どの手も同じ）
        const pick = createRandom(seed ^ 0x5bd1e995);
        const styles = weights.map((w, id) => (id === view.you ? null : sampleStyle(w, pick)));
        list.forEach((command, i) => {
            const game = imagine(view, tiles, suns);
            if (!game.applyCommand(view.you, command)) {
                totals[i] = -Infinity;
                return;
            }
            playEpoch(game, policy, createRandom(seed), styles);
            totals[i] += outcome(game, view.you);
        });
    }
    let best = chosen;
    totals.forEach((total, i) => { if (total > totals[best]) best = i; });
    return list[totals[best] - totals[chosen] > marginOf(weights, view.you, SEARCH) * times ? best : chosen];
}
