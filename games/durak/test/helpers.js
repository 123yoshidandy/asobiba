import Game from '../public/js/game.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 3, transfer = 'off') => new Game(players(count), { seed, transfer });

// 手札・切り札・山札・場を決める（山札の[0]がめくった切り札。山札が空なら、切り札の札は trump + '6' とする）
export function setup(game, { hands, attacker = 0, trump = 'S', stock = [`6${trump}`, '7S', '8S', '9S', 'TS', 'JS'], table = [] }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.trump = trump;
    game.stock = [...stock];
    game.trumpCard = stock[0] ?? `6${trump}`;
    game.discard = [];
    game.known = game.players.map(() => []);
    game.out = [];
    game.loser = null;
    game.winners = [];
    game.table = table.map(([attack, defense = null]) => ({ attack, defense }));
    game.attacker = attacker;
    game.defender = game.nextActive(attacker);
    game.cap = Math.min(6, game.players[game.defender].hand.length);
    game.phase = game.table.some(slot => slot.defense === null) && game.table.length > 0 ? 'defend' : 'attack';
    game.commands = [];
}

// seat の手札で、card の場所
export const at = (game, seat, card) => {
    const index = game.players[seat].hand.indexOf(card);
    if (index < 0) throw new Error(`${seat}番の手札に ${card} がありません`);
    return index;
};

// 攻める人が、cards を出す
export const attack = (game, ...cards) => game.applyCommand(game.attacker, { type: 'attack', indices: cards.map(c => at(game, game.attacker, c)) });
// 守る人が、場の slot 番目の札を card で受ける
export const defend = (game, slot, card) => game.applyCommand(game.defender, { type: 'defend', slot, index: at(game, game.defender, card) });
export const take = (game) => game.applyCommand(game.defender, { type: 'take' });
export const done = (game) => game.applyCommand(game.attacker, { type: 'done' });
export const transfer = (game, card) => game.applyCommand(game.defender, { type: 'transfer', index: at(game, game.defender, card) });

// 6枚ずつの手札（重ならない札）。切り札は S
export const HANDS = [
    ['7H', '7D', 'TC', 'AD', '8D', '6D'],
    ['9H', 'JD', 'QC', 'KC', '6H', '7C'],
    ['8H', '9D', 'TD', 'JH', 'QH', 'KH']
];

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, attacker: game.attacker, defender: game.defender, stock: game.stock, trump: game.trump,
    discard: game.discard, table: game.table, known: game.known, out: game.out, loser: game.loser, winners: game.winners,
    rounds: game.rounds, cap: game.cap, logs: game.logs, events: game.events, commands: game.commands
});
