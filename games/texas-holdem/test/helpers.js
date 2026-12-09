import Game from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, options = {}) => new Game(players(count), { seed, hands: 10, ...options });

// 今のハンドの局面を決める。holes：席ごとの手札（'AS KH' のような文字列）、board：場に出る5枚（前から順に開く）、
// stacks：配る前のチップ（ブラインドは出してあるので、その分を引いて入れる）
export function rig(game, { holes = [], board = null, stacks = null } = {}) {
    holes.forEach((text, seat) => { if (text) game.players[seat].hole = text.split(' '); });
    if (board) game.deck = board.split(' ');
    if (stacks) stacks.forEach((chips, seat) => { if (chips !== null && chips !== undefined) game.players[seat].chips = chips - game.players[seat].bet; });
}

// ブラインドの席と、最初に動く席
export function seats(game) {
    const alive = game.players.filter(p => !p.out).map(p => p.id);
    const next = (s) => alive[(alive.indexOf(s) + 1) % alive.length];
    const sb = alive.length === 2 ? game.dealer : next(game.dealer);
    return { dealer: game.dealer, sb, bb: next(sb) };
}

export const act = (game, type, amount, seat = game.turn) => game.applyCommand(seat, amount === undefined ? { type } : { type, amount });
// 今の人が、払うものがなければチェック、あればコール
export const passive = (game) => act(game, game.toCall(game.turn) > 0 ? 'call' : 'check');
// 全員が合わせて、ハンドの結果まで進める
export function checkDown(game) {
    for (let i = 0; i < 200 && game.phase === 'bet'; i++) passive(game);
}
export const readyAll = (game) => game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, handNo: game.handNo, dealer: game.dealer, street: game.street, board: game.board, deck: game.deck,
    turn: game.turn, currentBet: game.currentBet, minRaise: game.minRaise, needAct: game.needAct, result: game.result, final: game.final,
    winners: game.winners, deadline: game.deadline, stats: game.stats, logs: game.logs, events: game.events, commands: game.commands
});
