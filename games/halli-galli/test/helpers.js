import Game, { DECK_SIZE } from '../public/js/game.js';

export const versus = (seed = 1, { level = 'normal', cpus = 2, ...options } = {}) => new Game(
    [{ name: 'あなた' }, ...Array.from({ length: cpus }, (_, i) => ({ name: `C${i + 1}`, isCPU: true }))],
    { seed, mode: 'cpu', level, ...options }
);

export const allCpu = (seed, count, options = {}) => new Game(
    Array.from({ length: count }, (_, i) => ({ name: `C${i}`, isCPU: true })),
    { seed, mode: 'cpu', ...options }
);

// 場の配置を決める（試しの局面を作る。山札から抜いて場の配置に置く）
// piles は 6 つの配置の並び。置かない配置は null や undefined で飛ばせる
export function setPiles(game, piles) {
    piles.forEach((pile, index) => {
        if (!pile) return;
        for (const card of pile) {
            const i = game.stock.indexOf(card);
            if (i >= 0) game.stock.splice(i, 1);
        }
        game.piles[index] = [...pile];
    });
}

// 果物と数からカードの番号（同じ組の何枚目か）
export function card(fruit, count, nth = 0) {
    const counts = [1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5];
    const index = counts.findIndex((c, i) => c === count && counts.slice(0, i).filter(x => x === count).length === nth);
    return fruit * 14 + index;
}

// 山札・場・もらった枚数の合計（いつも 56 枚）
export const totalCards = (game) => game.stock.length + game.players.reduce((sum, p) => sum + p.cards, 0) + game.piles.reduce((sum, pile) => sum + pile.length, 0);
export { DECK_SIZE };

export const snapshot = (game) => JSON.stringify({
    players: game.players, piles: game.piles, pileIndex: game.pileIndex, stock: game.stock, lastFlipAt: game.lastFlipAt, pauseUntil: game.pauseUntil,
    phase: game.phase, commands: game.commands, tableVersion: game.tableVersion, changedAt: game.changedAt, lastT: game.lastT,
    logs: game.logs, result: game.result
});
