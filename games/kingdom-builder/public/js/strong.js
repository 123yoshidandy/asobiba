/**
 * つよい CPU（ビューだけを見て決める。DOM に依存しない）
 * - 盤面の値打ち：得点と持っている場所タイルに、次の手番を自由に置ける地形（自分の家の隣に空きがない地形）と、
 *   次の1軒で取れる場所・城の分を足す
 * - 必須の建築：3軒をまとめて読み、良い置き方は、次に引く地形ごとの伸び（見えている札から数えた確率）も足して比べる
 * - 場所タイル（建てる系）は、必須の3軒より前に使う方がよいかも比べる
 * 山の並びと、ほかの人の手札は見ない。打ち切りは、調べる数で決める
 */

import { LOCATIONS, BUILDABLE, CARDS_PER_TERRAIN } from './boards.js';
import { CELLS, NEIGHBORS, sectorOf } from './hex.js';
import { MANDATORY } from './game.js';
import { buildTargets, tileTargets, terrainTargets, moveSources, usableTiles, scorePlayer, staticInfo } from './rules.js';

const TILE = 1.2;        // 建てるタイル1枚の、残りの手番1回あたりの値打ち（動かすタイルは半分）
const TILE_MAX = 7;
const FREE = 4;          // 次の手番を自由に置ける地形の値打ち（出る見込みを掛ける）
const NEAR = 1;          // 次の1軒で取れる場所・城1つの値打ち
const NEAR_SPOT = 0.15;  // 同じ値打ちなら、タイルの残る場所に近いマス
const MOVE_GAIN = -0.01; // 動かすタイルを使うのに要る得
const BUILD_GAIN = -0.5; // 建てるタイルは、少しの損までは使う
const FIRST = 30;        // 3軒の読みで、1軒目に試すマスの数
const PLANS = 12;        // 次の手番まで読む置き方の数
const EARLY = 8;         // 必須の前にタイルを使うときに試すマスの数
const EARLY_GAIN = 0.5;  // 必須の前にタイルを使うのに要る得

const best = (list) => {
    let top = null;
    for (const item of list) if (!top || item.value > top.value) top = item;
    return top;
};

export function chooseStrong(view) {
    const seat = view.you;
    const work = { ...view, owner: [...view.owner], players: view.players.map(p => ({ ...p, tiles: [...p.tiles] })) };
    const me = work.players[seat];
    const info = staticInfo(view.terrain);
    const turnsLeft = Math.max(0, Math.min(...view.players.map(p => p.supply)) / 3.5 - 0.5);
    const later = Math.min(1, turnsLeft / 3);
    const tileWorth = type => Math.min(TILE_MAX, (LOCATIONS[type].kind === 'build' ? TILE : TILE / 2) * turnsLeft) + 0.5;
    // 次に引く地形の見込み（捨て札・取り除いた札・表の札を除いた残り）
    const seen = [...view.discard, ...view.removed, ...view.players.map(p => p.card).filter(Boolean)];
    const left = BUILDABLE.map(t => [t, Math.max(0.2, CARDS_PER_TERRAIN - seen.filter(c => c === t).length)]);
    const total = left.reduce((sum, [, n]) => sum + n, 0);
    const odds = left.map(([t, n]) => [t, n / total]);

    const gained = (cell) => {
        const out = [];
        const lost = me.lost ?? [];
        for (const n of NEIGHBORS[cell]) {
            if (work.terrain[n] !== 'L' || me.tiles.some(t => t.loc === n) || lost.includes(n)) continue;
            const loc = work.locations.find(l => l.cell === n);
            if (loc.tiles > 0) out.push({ type: loc.type, loc: n });
        }
        return out;
    };

    const nextTo = (cell) => NEIGHBORS[cell].some(n => work.owner[n] === seat);

    // 読みの間に何度も呼ぶので、置き場は使い回す
    const openSeen = new Int32Array(CELLS);
    const reachSeen = new Int32Array(CELLS);
    const buildable = new Set(BUILDABLE);
    let visit = 0;

    function evaluate() {
        // 区画ごとの家の数と、自分の家の並びを、盤を1回なめて出す
        const counts = work.players.map(() => [0, 0, 0, 0]);
        const houses = [];
        for (let c = 0; c < CELLS; c++) {
            const who = work.owner[c];
            if (who < 0) continue;
            counts[who][sectorOf(c)]++;
            if (who === seat) houses.push(c);
        }
        let value = scorePlayer(work, seat, counts, houses).total;
        for (const t of me.tiles) value += tileWorth(t.type);
        visit++;
        const beside = new Set();
        let reach = 0;
        for (const c of houses) {
            for (const n of NEIGHBORS[c]) {
                if (work.owner[n] !== -1 || openSeen[n] === visit) continue;
                openSeen[n] = visit;
                const terrain = work.terrain[n];
                beside.add(terrain);
                if (!buildable.has(terrain)) continue;
                for (const m of NEIGHBORS[n]) {
                    if (!info.special[m] || reachSeen[m] === visit || nextTo(m)) continue;
                    if (work.terrain[m] === 'K' || work.locations.find(l => l.cell === m).tiles > 0) {
                        reachSeen[m] = visit;
                        reach++;
                    }
                }
            }
        }
        for (const [t, p] of odds) if (!beside.has(t)) value += FREE * later * p;
        return value + NEAR * later * Math.min(4, reach);
    }

    const nearSpot = (cell) => {
        let bonus = 0;
        for (const n of NEIGHBORS[cell]) {
            if (work.owner[n] !== -1) continue;
            for (const m of NEIGHBORS[n]) {
                if (work.terrain[m] !== 'L' || me.tiles.some(t => t.loc === m)) continue;
                if (work.locations.find(l => l.cell === m).tiles > 0) bonus += NEAR_SPOT;
            }
        }
        return bonus - cell * 1e-6;
    };

    // 家を from（-1 なら手元）から to へ置いたときの値打ち
    const place = (from, to) => {
        const held = me.tiles;
        if (from >= 0) work.owner[from] = -1;
        work.owner[to] = seat;
        me.tiles = [...held, ...gained(to)];
        if (from >= 0) me.tiles = me.tiles.filter(t => nextTo(t.loc));
        const value = evaluate() + nearSpot(to);
        me.tiles = held;
        work.owner[to] = -1;
        if (from >= 0) work.owner[from] = seat;
        return value;
    };

    // cells に家を置いた状態で fn を呼び、元に戻す
    const withCells = (cells, fn) => {
        const held = me.tiles;
        for (const c of cells) {
            me.tiles = [...me.tiles, ...gained(c)];
            work.owner[c] = seat;
        }
        const out = fn();
        for (const c of cells) work.owner[c] = -1;
        me.tiles = held;
        return out;
    };

    const ranked = (cells) => cells.map(cell => ({ cell, value: place(-1, cell) })).sort((a, b) => b.value - a.value);

    // n 軒を1軒ずついちばん良いマスに置いたときの値打ち。terrain がなければ手札の地形。置いたマスは chosen に足す
    const greedy = (terrain, n, chosen) => {
        if (n === 0) return evaluate();
        const top = ranked(terrain ? terrainTargets(work, seat, terrain) : buildTargets(work, seat))[0];
        if (!top) return evaluate();
        chosen?.push(top.cell);
        return withCells([top.cell], () => greedy(terrain, n - 1, chosen));
    };

    // 次の手番で伸びる分の見込み
    const future = () => {
        const base = evaluate();
        const n = Math.min(MANDATORY, Math.max(0, me.supply - MANDATORY));
        return odds.reduce((sum, [t, p]) => sum + p * (greedy(t, n) - base), 0);
    };

    if (!view.mandatoryDone) {
        const remaining = Math.min(MANDATORY - view.built, me.supply);
        if (view.built === 0) {
            const plan = () => Math.max(...ranked(buildTargets(work, seat)).slice(0, EARLY)
                .map(({ cell }) => withCells([cell], () => greedy(null, remaining - 1))));
            const plain = plan();
            let early = null;
            for (const tile of usableTiles(work, seat)) {
                if (LOCATIONS[tile].kind !== 'build') continue;
                for (const { cell } of ranked(tileTargets(work, seat, tile)).slice(0, EARLY)) {
                    const value = withCells([cell], plan);
                    if (!early || value > early.value) early = { value, command: { type: 'tile', tile, cell } };
                }
            }
            if (early && early.value > plain + EARLY_GAIN) return early.command;
        }
        const plans = new Map();
        for (const { cell } of ranked(buildTargets(work, seat)).slice(0, FIRST)) {
            const cells = [cell];
            const value = withCells([cell], () => greedy(null, remaining - 1, cells));
            const key = [...cells].sort().join();
            if (!plans.has(key)) plans.set(key, { cells, value });
        }
        const top = [...plans.values()].sort((a, b) => b.value - a.value).slice(0, PLANS)
            .map(({ cells, value }) => ({ cell: cells[0], value: value + withCells(cells, future) }));
        return { type: 'build', cell: best(top).cell };
    }

    const now = evaluate();
    const uses = usableTiles(work, seat).map(tile => {
        if (LOCATIONS[tile].kind === 'build') {
            return best(tileTargets(work, seat, tile).map(cell => ({ command: { type: 'tile', tile, cell }, value: place(-1, cell) })));
        }
        // 動かす家は、取り除いても損の少ないものから試す
        const sources = moveSources(work, seat, tile).map(from => {
            const held = me.tiles;
            work.owner[from] = -1;
            me.tiles = held.filter(t => nextTo(t.loc));
            const value = evaluate();
            me.tiles = held;
            work.owner[from] = seat;
            return { from, value };
        }).sort((a, b) => b.value - a.value || a.from - b.from).slice(0, 20);
        return best(sources.flatMap(({ from }) => tileTargets(work, seat, tile, from)
            .map(cell => ({ command: { type: 'tile', tile, from, cell }, value: place(from, cell) }))));
    }).filter(Boolean);
    const pick = best(uses);
    if (pick && pick.value > now + (pick.command.from !== undefined ? MOVE_GAIN : BUILD_GAIN)) return pick.command;
    return { type: 'end' };
}
