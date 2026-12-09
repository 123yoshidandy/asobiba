import Game, { DECK, START_CHIPS, sortCards } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 4) => new Game(players(count), { seed, ...options });

// 手札を決める（山札は、残りの札から作り直す）。親と手番も決められる（親の左隣から1回目のベットが始まる）
export function setup(game, { hands, dealer, chips }) {
    if (hands) hands.forEach((hand, seat) => { if (hand) game.players[seat].hand = sortCards(hand); });
    game.deck = DECK.filter(card => !game.players.some(p => p.hand.includes(card)));
    if (chips) chips.forEach((n, seat) => { if (n !== undefined) game.players[seat].chips = n; });
    if (dealer !== undefined) {
        game.dealer = dealer;
        game.startBetting(1);
    }
    return game;
}

// 手番の人が、決めた操作を打つ（手番を確かめてから）。cmds：[[席, 操作]]
export function run(game, cmds) {
    cmds.forEach(([seat, command], i) => {
        if (game.turn !== seat) throw new Error(`${i}手目：手番は ${game.turn}、指定は ${seat}`);
        if (!game.applyCommand(seat, typeof command === 'string' ? { type: command } : command)) {
            throw new Error(`${i}手目（席${seat} ${JSON.stringify(command)}）が断られた：${game.lastError}`);
        }
    });
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 5000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

export const totalChips = (game) => game.players.reduce((sum, p) => sum + p.chips, 0) + game.pot();
export const TOTAL = (count) => count * START_CHIPS;

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, handNo: game.handNo, dealer: game.dealer, turn: game.turn, deck: game.deck,
    winners: game.winners, result: game.result, logs: game.logs, events: game.events, commands: game.commands
});
