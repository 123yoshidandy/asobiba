import Game, { JOKER_BLACK } from '../public/js/game.js';

export const PLAYERS = () => [{ name: 'P1', isCPU: false }, { name: 'P2', isCPU: false }];
export const CPU_PLAYERS = () => [{ name: 'C1', isCPU: true }, { name: 'C2', isCPU: true }];

export const newGame = (seed = 1, options = {}) => new Game(PLAYERS(), { seed, ...options });

// カード：数字 rank（1〜13）とスート suit（0 スペード・1 クラブ・2 ハート・3 ダイヤ）
export const card = (rank, suit = 0) => suit * 13 + rank - 1;
export const JOKER = JOKER_BLACK;

// 場を作る：台札の一番上（0・1）と、席ごとの場札・山札の枚数を決める
export function setField(game, { tops = [null, null], tableau = [[], []], stock = [0, 0] } = {}) {
    game.piles = tops.map(top => (top === null ? [] : [top]));
    game.players.forEach((player, seat) => {
        player.tableau = Array.from({ length: 4 }, (_, i) => tableau[seat][i] ?? null);
        player.stock = Array.from({ length: stock[seat] }, (_, i) => card(1 + (i % 13), i % 4));
    });
    return game;
}

// 状態を比べるための JSON
export const snapshot = game => JSON.stringify({
    piles: game.piles,
    players: game.players.map(p => ({ stock: p.stock, tableau: p.tableau, plays: p.plays })),
    flips: game.flips, phase: game.phase, lastT: game.lastT, result: game.result, logs: game.logs
});
