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

export const SEARCH = { rollouts: 100 }; // 打ってみる回数（手の数で分ける）

// 残りの時代で、残るタイルと太陽駒が点になる見込みの重み
const FUTURE = { monument: 1, sun: 0.25, pharaoh: 1.5, nile: 1, win: 20 };
const GROWTH = { 1: 0.8, 2: 2.2, 3: 1.5, 4: 1 };
const MAX_GOD_PICKS = 3;
const MAX_STEPS = 1000;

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
function playEpoch(game, policy, random) {
    const epoch = game.epoch;
    for (let i = 0; i < MAX_STEPS && !game.isOver() && game.epoch === epoch; i++) {
        const view = lightView(game);
        if (!game.applyCommand(view.you, policy(view, random))) return;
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
export function searchCommand(view, bag, random, { first, policy, tileValue, rollouts = SEARCH.rollouts }) {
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
        list.forEach((command, i) => {
            const game = imagine(view, tiles, suns);
            if (!game.applyCommand(view.you, command)) {
                totals[i] = -Infinity;
                return;
            }
            playEpoch(game, policy, createRandom(seed));
            totals[i] += outcome(game, view.you);
        });
    }
    let best = chosen;
    totals.forEach((total, i) => { if (total > totals[best]) best = i; });
    return list[best];
}
