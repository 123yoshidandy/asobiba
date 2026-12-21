import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep, isStrongOpening, swapOpening } from '../public/js/cpu-player.js';
import { centerOf } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { players, newGame, sq, place, snapshot } from './helpers.js';

describe('既定の設定は従来と同じ', () => {
    it('スワップを指定しなければオプションに入らず、swap は断られ、CPU は中央から始める', () => {
        const game = newGame([false, false], { size: 15 });
        expect(game.options.swap).toBeUndefined();
        expect(game.canSwap()).toBe(false);
        place(game, sq([7, 7]));
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(1, { type: 'swap' })).toBe(false);
        expect(game.lastError).toBe('色の入れ替えはできません');
        expect(createGameView(game, 1).canSwap).toBe(false);
        const cpu = new Game(players([true, false]), { size: 15 });
        runCpuStep(cpu);
        expect(cpu.commands[0].command.sqs).toEqual([centerOf(15)]);
    });

    it('swap に true 以外を渡しても、オプションには入らない', () => {
        expect(new Game(players([false, false]), { swap: 'on' }).options.swap).toBeUndefined();
        expect(new Game(players([false, false]), { swap: true }).options.swap).toBe(true);
    });
});

describe('スワップ', () => {
    const swapGame = (options = {}) => newGame([false, false], { swap: true, ...options });

    it('入れ替えられるのは、黒の最初の1個の直後の、手番の白の席だけ', () => {
        const game = swapGame();
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
        place(game, sq([7, 7]));
        expect(game.canSwap()).toBe(true);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);     // 黒の席は手番ではない
        expect(createGameView(game, 1).canSwap).toBe(true);
        place(game, sq([6, 6]), sq([8, 8]));
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);
    });

    it('入れ替えると、石はそのままで黒の席が入れ替わり、最初に打った人が白で2個置く', () => {
        const game = swapGame();
        place(game, sq([7, 7]));
        expect(game.applyCommand(1, { type: 'swap' })).toBe(true);
        expect(game.firstSeat).toBe(1);
        expect(game.seatSide(1)).toBe(1);        // 黒
        expect(game.seatSide(0)).toBe(2);        // 白
        expect(game.board[sq([7, 7])]).toBe(1);
        expect(game.current).toBe(0);
        expect(game.turnNo).toBe(1);
        expect(game.need()).toBe(2);
        expect(game.canSwap()).toBe(false);
        expect(game.applyCommand(0, { type: 'swap' })).toBe(false);     // 1回だけ
        const view = createGameView(game, 0);
        expect(view.swapped).toBe(true);
        expect(view.firstSeat).toBe(1);
        expect(view.pieces).toEqual([0, 1]);
        expect(view.events.some(e => e.type === 'swap' && e.seat === 1)).toBe(true);
        // 席0（白）が2個、席1（黒）が2個…。黒（席1）が6個並べて勝つ
        place(game, sq([0, 0]), sq([0, 2]));
        place(game, sq([7, 8]), sq([7, 9]));
        place(game, sq([0, 4]), sq([0, 6]));
        place(game, sq([7, 10]), sq([7, 11]));
        place(game, sq([0, 8]), sq([0, 10]));
        place(game, sq([7, 6]), sq([14, 14]));
        expect(game.winner).toBe(1);
        expect(game.seatSide(game.winner)).toBe(1);
    });

    it('入れ替えずに2個置けば、そのまま進む', () => {
        const game = swapGame();
        place(game, sq([7, 7]));
        place(game, sq([6, 6]), sq([8, 8]));
        expect(game.firstSeat).toBe(0);
        expect(game.swapped).toBe(false);
    });

    it('記録から再現できる（入れ替えも記録に残る）', () => {
        const game = swapGame();
        place(game, sq([7, 7]));
        game.applyCommand(1, { type: 'swap' });
        place(game, sq([3, 3]), sq([3, 4]));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands.map(c => c.command.type)).toEqual(['place', 'swap', 'place']);
        expect(saved.options.swap).toBe(true);
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('CPU：最初の黒の石が中央に近ければ入れ替え、遠ければそのまま2個置く', () => {
        const near = swapGame();
        near.players[1].isCPU = true;
        place(near, sq([7, 8]));
        expect(decide(createGameView(near, 1), 'normal')).toEqual({ type: 'swap' });
        expect(runCpuStep(near)).toBe(true);
        expect(near.swapped).toBe(true);
        const far = swapGame();
        far.players[1].isCPU = true;
        place(far, sq([0, 0]));
        expect(decide(createGameView(far, 1), 'normal').type).toBe('place');
        expect(isStrongOpening(centerOf(15), 15)).toBe(true);
        expect(isStrongOpening(sq([0, 0]), 15)).toBe(false);
    });

    it('CPU：先手のときは中央を避けて置く（15×15・19×19）', () => {
        for (const size of [15, 19]) {
            const game = new Game(players([true, false]), { size, swap: true });
            expect(runCpuStep(game)).toBe(true);
            const first = game.commands[0].command.sqs[0];
            expect(first).toBe(swapOpening(size));
            expect(isStrongOpening(first, size)).toBe(false);
        }
    });

    it('CPU どうしで、スワップありでも最後まで打ち切る', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players([true, true], level), { size: 15, swap: true });
            let steps = 0;
            while (!game.isOver() && steps < 120) {
                expect(runCpuStep(game)).toBe(true);
                steps++;
            }
            expect(game.isOver()).toBe(true);
        }
    }, 60000);
});

describe('オンライン（game-definition）', () => {
    const create = (settings, firstSeat = 0) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat, random: () => 0.3 });
    const act = (game, seat, command) => {
        let rejected = null;
        definition.actions.command({ game, seat, message: { command }, reject: (r) => { rejected = r; } });
        return rejected;
    };

    it('ロビーの設定 swap（off・on）は検証されてオプションに入る。なしは従来どおり', () => {
        expect(definition.settings.validate({ swap: 'on' }, definition.settings.defaults()).swap).toBe('on');
        expect(definition.settings.validate({ swap: 'x' }, { size: '15', swap: 'on' }).swap).toBe('on');
        expect(create({ size: '15', swap: 'on' }).options.swap).toBe(true);
        expect(create({ size: '15', swap: 'off' }).options.swap).toBeUndefined();
        expect(create({}).options.swap).toBeUndefined();
    });

    it('入れ替えの操作を受け、記録から再現でき、黒の席は firstSeat の入れ替えで決まる', () => {
        const game = create({ swap: 'on' }, 1);
        expect(act(game, 1, { type: 'place', sqs: [sq([7, 7])] })).toBe(null);
        expect(createGameView(game, 0).canSwap).toBe(true);
        expect(act(game, 1, { type: 'swap' })).not.toBe(null);          // 黒の席は手番ではない
        expect(act(game, 0, { type: 'swap' })).toBe(null);
        expect(game.firstSeat).toBe(0);
        expect(game.commands.at(-1).command).toEqual({ type: 'swap' });
        const again = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(snapshot(again)).toBe(snapshot(game));
        expect(definition.view(again, 1).swapped).toBe(true);
    });

    it('サーバーの CPU が白の席のとき、中央に近い初手なら入れ替える', () => {
        const game = definition.create({ players: [{ name: 'A' }, { name: 'CPU', isCPU: true }], settings: { swap: 'on' }, firstSeat: 0, random: () => 0.3 });
        place(game, sq([7, 7]));
        expect(definition.cpu.needsStep(game)).toBe(true);
        definition.cpu.step(game);
        expect(game.swapped).toBe(true);
    });
});
