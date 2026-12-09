import Game, { DECK_SIZE, makeCard } from '../public/js/game.js';

export const versus = (seed = 1, { level = 'normal', cpus = 2, auto = false, ...options } = {}) => new Game(
    [{ name: 'あなた', auto }, ...Array.from({ length: cpus }, (_, i) => ({ name: `C${i + 1}`, isCPU: true }))],
    { seed, mode: 'cpu', level, ...options }
);

export const allCpu = (seed, count, options = {}) => new Game(
    Array.from({ length: count }, (_, i) => ({ name: `C${i}`, isCPU: true })),
    { seed, mode: 'cpu', ...options }
);

// スート（0 スペード・1 ハート・2 ダイヤ・3 クラブ）と数（1〜13。ジャックは 11）からカードの番号
export const card = makeCard;
export const JACK_S = makeCard(0, 11);
export const JACK_H = makeCard(1, 11);

// カードをどこからか抜く（山札・場）
function pull(game, cards) {
    for (const c of cards) {
        for (const player of game.players) {
            const i = player.deck.indexOf(c);
            if (i >= 0) player.deck.splice(i, 1);
        }
        const j = game.pile.indexOf(c);
        if (j >= 0) game.pile.splice(j, 1);
    }
}

// 場の山を決める（試しの局面を作る。cards は古い順で、末尾が一番上）
export function setPile(game, cards) {
    pull(game, cards);
    game.pile = [...cards];
}

// 席の山札の一番上に、カードを置く（次にめくるカードを決める）
export function giveTop(game, seat, ...cards) {
    pull(game, cards);
    game.players[seat].deck.push(...cards);
}

// 席の山札を、指定したカードだけにする（残りは別の席へ移す）
export function setDeck(game, seat, cards) {
    const rest = game.players[seat].deck.filter(c => !cards.includes(c));
    game.players[seat].deck = [];
    pull(game, cards);
    game.players[seat].deck = [...cards];
    const other = game.players.findIndex((_, i) => i !== seat);
    game.players[other].deck.push(...rest);
}

export const totalCards = (game) => game.players.reduce((sum, p) => sum + p.deck.length, 0) + game.pile.length;
export { DECK_SIZE };

export const snapshot = (game) => JSON.stringify({
    players: game.players, pile: game.pile, turn: game.turn, turnStartedAt: game.turnStartedAt, pauseUntil: game.pauseUntil,
    phase: game.phase, commands: game.commands, tableVersion: game.tableVersion, changedAt: game.changedAt, lastT: game.lastT,
    logs: game.logs, result: game.result
});
