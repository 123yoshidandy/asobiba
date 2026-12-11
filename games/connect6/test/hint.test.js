import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, openedGame, gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの石だけを置いても、合法手で最後まで進む（黒でも白でも・15×15でも19×19でも）', () => {
        for (const [level, size, humanSeat] of [['easy', 15, 0], ['normal', 15, 1], ['easy', 19, 0]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { size });
            for (let step = 0; step < size * size && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(command.sqs).toHaveLength(game.need());
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${size}`).toBe(true);
        }
    }, 240000);

    it('最初の1個は、盤の中央をすすめる', () => {
        const game = newGame([false, false]);
        expect(suggest(game, 0)).toEqual({ type: 'place', sqs: [sq([7, 7])] });
    });

    it('人の番でなければ出さない', () => {
        const game = openedGame([false, true]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        // 席0 が CPU（黒）。黒が中央に置いたあと、席1 の人（白）のおすすめを比べる
        const a = openedGame([true, false]);
        const b = openedGame([true, false]);
        a.players[0].cpuLevel = 'easy';
        b.players[0].cpuLevel = 'strong';
        expect(suggest(a, 1)).toEqual(suggest(b, 1));
        expect(suggest(a, 1)).toBeTruthy();
    });

    it('1回で6個並べて勝てるなら、その2個をすすめる', () => {
        const game = gameWith(boardOf([[7, 4], [7, 5], [7, 6], [7, 7]], [[2, 2], [12, 12], [3, 9]]), { current: 0 });
        const command = suggest(game, 0);
        expect(game.applyCommand(0, command)).toBe(true);
        expect(game.winner).toBe(0);
    });
});
