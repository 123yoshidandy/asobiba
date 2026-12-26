/**
 * 戦術の総当たり（DOM は使わない）。1組はシードごとに席を入れ替えて2戦する
 * 対戦の計算（battle.js）は変えず、決まったシードの列で流すので、同じ顔ぶれならいつも同じ結果になる
 */

import { runBattle } from './battle.js';

export const LEAGUE_SEEDS = [101, 202, 303, 404, 505]; // 1組の対戦数は、この2倍
export const GAMES_PER_PAIR = LEAGUE_SEEDS.length * 2;
export const MIN_ENTRIES = 2;
export const MAX_ENTRIES = 8;

export const pairsOf = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n - i - 1 }, (_, k) => [i, i + 1 + k])).flat();

/**
 * a と b の1組。返り値は対戦の列 { seed, seat: a の席, result: a から見て 1 勝ち・0 分け・-1 負け }
 * 渡す順を入れ替えても、流れる対戦は同じ（順もそろえる）
 */
export function playPair(a, b, seeds = LEAGUE_SEEDS) {
    const flipped = JSON.stringify(a) > JSON.stringify(b);
    const [first, second] = flipped ? [b, a] : [a, b];
    return seeds.flatMap((seed) => [0, 1].map((firstSeat) => {
        const seat = flipped ? 1 - firstSeat : firstSeat;
        const battle = runBattle({ seed, tactics: firstSeat === 0 ? [first, second] : [second, first] });
        return { seed, seat, result: battle.winner === null ? 0 : battle.winner === seat ? 1 : -1 };
    }));
}

const reverse = (games) => games.map(({ seed, seat, result }) => ({ seed, seat: 1 - seat, result: result === 0 ? 0 : -result }));

/**
 * pairs は pairsOf(n) の順の playPair の結果。返り値 { cells, rows }
 * cells[i][j] = { wins, losses, draws, games }（i から見た j との対戦。i === j は null）
 * rows は順位順の { index, rank, points, wins, losses, draws, worst: いちばん苦手な相手の番号（全部に全勝なら null） }
 */
export function standings(n, pairs) {
    const cells = Array.from({ length: n }, () => Array(n).fill(null));
    const cell = (games) => ({
        wins: games.filter((g) => g.result > 0).length, losses: games.filter((g) => g.result < 0).length,
        draws: games.filter((g) => g.result === 0).length, games
    });
    pairsOf(n).forEach(([i, j], k) => {
        cells[i][j] = cell(pairs[k]);
        cells[j][i] = cell(reverse(pairs[k]));
    });
    const rows = cells.map((line, index) => {
        const sum = (key) => line.reduce((total, c) => total + (c?.[key] ?? 0), 0);
        const [wins, losses, draws] = [sum('wins'), sum('losses'), sum('draws')];
        return { index, wins, losses, draws, points: wins + draws / 2, rank: 0, worst: null };
    });
    const score = (c) => c.wins + c.draws / 2;
    for (const row of rows) {
        const others = cells[row.index].map((c, j) => ({ c, j })).filter(({ c }) => c && c.wins < c.games.length);
        others.sort((x, y) => score(x.c) - score(y.c) || rows[y.j].points - rows[x.j].points || x.j - y.j);
        row.worst = others[0]?.j ?? null;
    }
    rows.sort((x, y) => y.points - x.points || x.index - y.index);
    rows.forEach((row, i) => { row.rank = i > 0 && rows[i - 1].points === row.points ? rows[i - 1].rank : i + 1; });
    return { cells, rows };
}

// 見る1戦：負けがあれば最初の負け、なければ最初の1戦
export const gameToWatch = (c) => c.games.find((g) => g.result < 0) ?? c.games[0];

// 保存した顔ぶれを確かめる。壊れた値は捨て、今は選べないもの（消えた戦術）は外す
export function sanitizeSelection(value, available) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((ref) => typeof ref === 'string' && available.includes(ref)))].slice(0, MAX_ENTRIES);
}
