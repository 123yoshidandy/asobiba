import Game from '../public/js/game.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 3, options = {}) => new Game(players(count), { seed, rounds: 10, ...options });

// 今のラウンドの局面を決める。cards：席ごとの札（数字。null は変えない）、chips：席ごとの今のチップ（アンティを出したあとの残り）
export function rig(game, { cards = [], chips = null } = {}) {
    cards.forEach((card, seat) => { if (card !== null && card !== undefined) game.players[seat].card = card; });
    if (chips) chips.forEach((n, seat) => { if (n !== null && n !== undefined) game.players[seat].chips = n; });
}

// 動く順（今の手番から、ぐるっと1周）
export const order = (game) => Array.from({ length: game.players.length }, (_, i) => (game.turn + i) % game.players.length);

export const act = (game, type, amount, seat = game.turn) => game.applyCommand(seat, amount === undefined ? { type } : { type, amount });
// 今の人が、払うものがなければチェック、あればコール
export const passive = (game) => act(game, game.toCall(game.turn) > 0 ? 'call' : 'check');
// 全員が合わせて、ラウンドの結果まで進める
export function checkDown(game) {
    for (let i = 0; i < 200 && game.phase === 'bet'; i++) passive(game);
}
export const readyAll = (game) => game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, ante: game.ante, dealer: game.dealer, deck: game.deck,
    turn: game.turn, currentBet: game.currentBet, minRaise: game.minRaise, needAct: game.needAct, history: game.history, result: game.result,
    final: game.final, winners: game.winners, deadline: game.deadline, logs: game.logs, events: game.events, commands: game.commands
});
