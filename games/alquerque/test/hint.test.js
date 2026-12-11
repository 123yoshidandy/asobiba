import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, gameWith, boardOf, pathOf } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む（黒でも白でも・どの強さの相手にも）', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1], ['normal', 0]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, {});
            for (let step = 0; step < 400 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), `${level} ${humanSeat}`).toBe(true);
        }
    }, 240000);

    it('おすすめは、指せる手（連続ジャンプなら全体の経路）', () => {
        const game = gameWith(boardOf([[4, 0]], [[3, 1], [2, 3], [0, 0]]));
        expect(suggest(game, 0)).toEqual({ type: 'move', path: pathOf([4, 0], [2, 2], [2, 4]) });
    });

    it('人の番でなければ出さない', () => {
        const game = newGame([false, true]);
        expect(suggest(game, 1)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = newGame([false, true]);
        const b = newGame([false, true]);
        a.players[1].cpuLevel = 'easy';
        b.players[1].cpuLevel = 'strong';
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で相手を動けなくして勝てるなら、その手をすすめる', () => {
        // 黒 (3,2) が (2,2) を飛び越えれば、白の駒はなくなる
        const game = gameWith(boardOf([[3, 2], [4, 4]], [[2, 2]]));
        expect(suggest(game, 0)).toEqual({ type: 'move', path: pathOf([3, 2], [1, 2]) });
    });
});
