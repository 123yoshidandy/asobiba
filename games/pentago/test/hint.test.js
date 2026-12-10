import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        for (const [level, humanSeat] of [['easy', 0], ['normal', 1]]) {
            const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
            if (humanSeat === 1) players.reverse();
            const game = new Game(players, {});
            for (let step = 0; step < 60 && !game.isOver(); step++) {
                if (game.current === humanSeat) {
                    const command = suggest(game, humanSeat);
                    expect(command).toBeTruthy();
                    expect(game.applyCommand(humanSeat, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver()).toBe(true);
        }
    }, 120000);

    it('人の番でなければ出さない', () => {
        const game = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true }]);
        expect(suggest(game, 1 - game.current)).toBeNull();
    });

    it('CPU の強さに関係なく、同じおすすめを出す', () => {
        const a = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        const b = new Game([{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: 'strong' }]);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('1手で勝てる局面では、勝つ手（置く場所・回す小盤・向き）をすすめる', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], {});
        // 黒が 0・1・2 と右上の小盤の 5・11 を持つ。右上を反時計回りに回すと、5・11 が 3・4 へ動いて1行目が5つ並ぶ
        game.board[0] = game.board[1] = game.board[2] = game.board[5] = game.board[11] = 1;
        game.board[6] = game.board[7] = game.board[13] = game.board[20] = game.board[26] = 2;
        game.ply = 10;
        const command = suggest(game, 0);
        const copy = new Game([{ name: 'a' }, { name: 'b' }], {});
        copy.board = [...game.board];
        copy.ply = 10;
        expect(copy.applyCommand(0, command)).toBe(true);
        expect(copy.winner).toBe(0);
    });
});
