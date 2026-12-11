import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, openedGame, gameWith, boardOf, sq } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む（取り除きも。黒でも白でも・6×6でも8×8でも）', () => {
        for (const [level, size, humanSeat] of [['easy', 6, 0], ['normal', 6, 1], ['normal', 8, 0]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, { size });
            for (let step = 0; step < 400 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${size}`).toBe(true);
        }
    }, 240000);

    it('取り除く段階では、取り除ける石をすすめる', () => {
        const game = newGame([false, false]);
        const c = suggest(game, 0);
        expect(c.type).toBe('remove');
        expect(game.removable()).toContain(c.sq);
    });

    it('人の番でなければ出さない', () => {
        const game = openedGame([false, true]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = openedGame([false, true]);
        const b = openedGame([false, true]);
        a.players[1].cpuLevel = 'easy';
        b.players[1].cpuLevel = 'strong';
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で相手を動けなくして勝てるなら、その手をすすめる', () => {
        const game = gameWith(boardOf([[2, 0], [5, 5]], [[2, 1], [0, 3]]), { current: 0 });
        expect(suggest(game, 0)).toEqual({ type: 'move', from: sq([2, 0]), to: sq([2, 2]) });
    });
});
