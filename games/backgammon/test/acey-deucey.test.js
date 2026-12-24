import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createBoard, aceyStart, legalPlays, pipCount, RESERVE, BAR } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];
const make = (seed = 1) => new Game(players, { seed, matchLength: 1, acey: true });
const empty = () => createBoard(aceyStart(false));

// 決めた目の番にする
function setDice(game, dice, board) {
    const s = game.state;
    s.turn = 0;
    s.dice = dice;
    s.phase = 'move';
    s.legalCache = null;
    if (board) s.board = board;
    return s;
}

describe('エイシー・ドゥーシー', () => {
    it('全部の駒を盤の外に持って始め、相手のインナーボードへ入れる', () => {
        const board = empty();
        expect(board[0][RESERVE]).toBe(15);
        expect(pipCount(board[0])).toBe(375);
        const plays = legalPlays(board, 0, [3, 5]).plays;
        expect(plays.some(p => p.board[0][22] === 1 && p.board[0][20] === 1)).toBe(true);
    });

    it('外に駒があっても入れた駒は動かせるが、バーの駒は先に入れる', () => {
        const board = empty();
        board[0][RESERVE] = 14;
        board[0][20] = 1;
        expect(legalPlays(board, 0, [2, 3]).plays.some(p => p.board[0][15] === 1)).toBe(true);
        board[0][20] = 0;
        board[0][BAR] = 1;
        for (const p of legalPlays(board, 0, [2, 3]).plays) expect(p.board[0][BAR]).toBe(0);
    });

    it('1と2を使い切ったら好きなゾロ目を選び、ゾロ目を使い切ったらもう一度振る', () => {
        const game = make();
        setDice(game, [1, 2]);
        expect(game.applyCommand(0, { type: 'play', steps: game.legal().plays[0].steps })).toBe(true);
        expect(game.state.phase).toBe('choose');
        expect(game.applyCommand(0, { type: 'choose', value: 7 })).toBe(false);
        expect(game.applyCommand(0, { type: 'choose', value: 4 })).toBe(true);
        expect(game.state.dice).toEqual([4, 4]);
        expect(game.applyCommand(0, { type: 'play', steps: game.legal().plays[0].steps })).toBe(true);
        expect(game.state.turn).toBe(0);
    });

    it('1と2を使い切れなければ、ゾロ目は選べず相手の番', () => {
        const game = make();
        const board = empty();
        // 自分の 23 と 22 は相手が塞いでいる。2 では入れず、1 で 24 に入っても 2 では進めない
        board[1][2] = 2;
        board[1][3] = 2;
        setDice(game, [1, 2], board);
        expect(game.legal().max).toBe(1);
        expect(game.applyCommand(0, { type: 'play', steps: game.legal().plays[0].steps })).toBe(true);
        expect(game.state.phase).not.toBe('choose');
    });

    it('どの強さでも最後まで進み、記録から再現でき、1点', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.random]) {
            const game = make(3);
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) expect(runCpuStep(game, game.actors()[0], profile)).toBe(true);
            expect(game.isOver()).toBe(true);
            expect(game.score[game.winner]).toBe(1);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(again.state.board).toEqual(game.state.board);
        }
    });

    it('部屋の設定：ナルディとは同時に選ばない。ビューにシードは入れない', () => {
        const base = definition.settings.defaults();
        const on = definition.settings.validate({ acey: true }, { ...base, nardi: true });
        expect([on.acey, on.nardi]).toEqual([true, false]);
        expect(definition.settings.validate({ nardi: true }, on).acey).toBe(false);
        const game = make();
        const view = createGameView(game, 0);
        expect(view.options.acey).toBe(true);
        expect(JSON.stringify(view)).not.toContain('"seed"');
    });

    it('1と2のあとは、CPU もゾロ目を選ぶ', () => {
        const game = make();
        setDice(game, [1, 2]);
        game.applyCommand(0, { type: 'play', steps: game.legal().plays[0].steps });
        const command = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(command.type).toBe('choose');
        expect(game.applyCommand(0, command)).toBe(true);
    });
});
