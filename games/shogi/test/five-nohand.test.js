import { describe, it, expect } from 'vitest';
import Game, { QUIET_LIMIT } from '../public/js/game.js';
import { Position, perft, sqOf, OU } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = 'normal') => [0, 1].map(i => ({ name: `P${i}`, isCPU: true, cpuLevel: level }));
const autoplay = (game) => {
    for (let i = 0; i < 1500 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
    expect(game.isOver()).toBe(true);
    const saved = game.persist();
    const again = Game.replay(saved.players, saved.options, saved.commands);
    expect([again.pos.toSfen(), again.winner, again.reason]).toEqual([game.pos.toSfen(), game.winner, game.reason]);
    return game;
};

describe('5×5 の将棋', () => {
    it('最初の配置と、指せる手の数', () => {
        const pos = Position.five();
        expect(pos.toSfen()).toBe('rbsgk/4p/5/P4/KGSBR b -');
        // 5五将棋の知られた値
        expect([1, 2, 3, 4].map(d => perft(pos, d))).toEqual([14, 181, 2512, 35401]);
    });

    it('駒落ち・ランダム配置は組み合わせられない。部屋では無視する', () => {
        expect(() => new Game(players(), { variant: 'five', handicap: 'rook', upper: 1 })).toThrow();
        const game = definition.create({ players: players(), settings: { kind: 'five', handicap: 'rook', layout: 'random' }, firstSeat: 0, now: 0 });
        expect([game.variant, game.handicap, game.layoutSeed]).toEqual(['five', null, null]);
    });

    it('CPU の3段階で最後まで進み、駒が盤の外に出ない', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = autoplay(new Game(players(level), { variant: 'five' }));
            game.pos.board.forEach((p, sq) => { if (p) expect([sq % 9 >= 4, sq < 45]).toEqual([true, true]); });
        }
    }, 120000);
});

describe('持ち駒なし', () => {
    it('取った駒は持ち駒にならない', () => {
        const game = new Game(players(), { noHand: true });
        const move = (a, b, c, d, promote = false) => expect(game.applyCommand(game.current, { type: 'move', from: sqOf(a, b), to: sqOf(c, d), promote })).toBe(true);
        move(7, 7, 7, 6);
        move(3, 3, 3, 4);
        move(8, 8, 2, 2, true);
        expect(game.pos.hands.flat().every(n => n === 0)).toBe(true);
        expect(createGameView(game, 0).noHand).toBe(true);
    });

    it('盤に玉だけ・進展のない手が続くと引き分け', () => {
        const bare = new Game(players(), { noHand: true });
        bare.pos = Object.assign(Position.fromSfen('4k4/9/9/9/9/9/9/4g4/4K4 b -'), { noHand: true });
        expect(bare.applyCommand(0, { type: 'move', from: sqOf(5, 9), to: sqOf(5, 8), promote: false })).toBe(true);
        expect([bare.reason, bare.winner]).toEqual(['bare-kings', null]);
        const slow = new Game(players(), { noHand: true });
        slow.quiet = QUIET_LIMIT - 1;
        slow.play(slow.legalMoves().find(m => (slow.pos.board[m & 127] & 15) === OU));
        expect(slow.reason).toBe('no-progress');
    });

    it('CPU の3段階と、駒落ちとの組み合わせで最後まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) autoplay(new Game(players(level), { noHand: true }));
        autoplay(new Game(players(), { noHand: true, handicap: 'two', upper: 1 }));
    }, 180000);
});
