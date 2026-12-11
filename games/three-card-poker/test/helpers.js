import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 3) => new Game(players(count), { seed, ...options });

// 次に引かれる札を決める（山札の最後から引く）。cards の先頭が最初に出る
export function stack(game, cards) {
    game.deck.push(...[...cards].reverse());
}

// 配る順：席0・席1・…・ディーラー、を3巡。席ごとの3枚と、ディーラーの3枚から、その並びを作る
export function dealOrder(hands, dealer) {
    const cards = [];
    for (let pass = 0; pass < 3; pass++) {
        hands.forEach(hand => cards.push(hand[pass]));
        cards.push(dealer[pass]);
    }
    return cards;
}

// 全席がベットして、配る（決めた札で）。hands は席ごとの3枚
export function dealWith(game, hands, dealer, ante = 50, pairPlus = 0) {
    stack(game, dealOrder(hands, dealer));
    game.players.forEach((_, seat) => {
        if (game.legalFor(seat).bet) game.applyCommand(seat, { type: 'bet', ante, pairPlus });
    });
}

// 1人の卓を、決めた札で配ったところまで進める
export function solo(mine, dealer, { ante = 50, pairPlus = 0, options = {} } = {}) {
    const game = makeGame(1, options, 1);
    dealWith(game, [mine], dealer, ante, pairPlus);
    return game;
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 20000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, dealer: game.dealer, round: game.round, deck: game.deck,
    winners: game.winners, result: game.result, logs: game.logs, commands: game.commands
});
