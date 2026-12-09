import Game, { DECK, ANTE, START_CHIPS } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 4) => new Game(players(count), { seed, ...options });

// 札を決めて、3rd のベットを最初からやり直す。親も決められる
// cards：席ごとの7枚（配られる順：伏せ・伏せ・表（3rd）・表（4th）・表（5th）・表（6th）・伏せ（7th））。3枚だけ書くと、その席には4th 以降の札を決めない（途中で降りる席に使う）
//   書かない席は、元の札のまま
// chips：アンテを出したあとのチップ。山札は、4th〜7th に配る札を決まった順に並べ、残りの札を続ける
export function stack(game, { cards = [], dealer, chips = [] } = {}) {
    game.players.forEach((p, seat) => {
        Object.assign(p, { chips: START_CHIPS - ANTE, total: ANTE, allIn: false, inHand: p.status === 'play', street: 0, acted: false, bets: 0 });
        const seven = cards[seat];
        if (seven) {
            p.down = [seven[0], seven[1]];
            p.up = [seven[2]];
        }
        if (chips[seat] !== undefined) p.chips = chips[seat];
        p.allIn = p.chips === 0;
    });
    if (dealer !== undefined) game.dealer = dealer;
    const next = [];
    for (let index = 3; index < 7; index++) {
        game.fromLeftOfDealer().forEach(seat => { if (cards[seat]?.[index] !== undefined) next.push(cards[seat][index]); });
    }
    const used = new Set([...game.players.flatMap(p => [...p.down, ...p.up]), ...next]);
    game.deck = [...next, ...DECK.filter(card => !used.has(card))];
    game.street = 3;
    game.startBetting(3);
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

// いまのストリートのベットを、全員がチェック（できなければコール）で終える。次のストリートか、ハンドの終わりまで進める
export function passRound(game) {
    const street = game.street;
    const hand = game.handNo;
    for (let i = 0; i < 50 && !game.isOver() && game.street === street && game.handNo === hand && game.turn !== null; i++) {
        const seat = game.turn;
        const legal = game.legalFor(seat);
        run(game, [[seat, legal.check ? 'check' : 'call']]);
    }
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
    players: game.players, phase: game.phase, street: game.street, handNo: game.handNo, dealer: game.dealer, turn: game.turn, deck: game.deck,
    winners: game.winners, result: game.result, logs: game.logs, events: game.events, commands: game.commands
});
