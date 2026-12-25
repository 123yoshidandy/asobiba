import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { LAP, cellXY, throwPieces, pointsOf, homeOf } from '../public/js/course.js';
import { createRandom } from '../public/js/random.js';
import { createGameView, RECENT_EVENTS } from '../public/js/game-view.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: false }));
const make = (n = 2, options = {}) => new Game(players(n), { seed: 1, sleep: true, corner: true, again: false, ...options });

// 次の振り駒を決める（points の向きの並び）。重ならない
const ROLLS = { back: 0, face: 0.45, side: 0.9, stand: 0.98, upside: 0.999 };
const fix = (game, faces) => {
    const values = [0.5, ...faces.map(f => ROLLS[f])];
    let i = 0;
    game.random = () => values[i++ % values.length];
};
const roll = (game, faces) => { fix(game, faces); return game.applyCommand(game.turn, { type: 'roll' }); };
const playAll = (game) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) game.applyCommand(game.turn, { type: 'roll' });
    return steps;
};

describe('盤と振り駒', () => {
    it('外周の32マスは、重ならずに9×9の端を回る', () => {
        const cells = Array.from({ length: LAP }, (_, i) => cellXY(i));
        expect(new Set(cells.map(c => `${c.col},${c.row}`)).size).toBe(32);
        cells.forEach(c => expect(c.col === 0 || c.col === 8 || c.row === 0 || c.row === 8).toBe(true));
        expect(cells[0]).toEqual({ col: 8, row: 8 });
    });

    it('点は向きごとの合計。4枚とも裏は8、重なると0', () => {
        expect(pointsOf(['face', 'face', 'back', 'side'], false)).toBe(7);
        expect(pointsOf(['stand', 'upside', 'back', 'back'], false)).toBe(30);
        expect(pointsOf(['back', 'back', 'back', 'back'], false)).toBe(8);
        expect(pointsOf(['upside', 'face', 'face', 'face'], true)).toBe(0);
        expect(throwPieces(createRandom(3))).toEqual(throwPieces(createRandom(3)));
    });

    it('2人は向かい合う角が陣地', () => {
        expect([homeOf(0, 2), homeOf(1, 2)]).toEqual([0, 16]);
        expect([0, 1, 2, 3].map(i => homeOf(i, 4))).toEqual([0, 8, 16, 24]);
    });
});

describe('進み方', () => {
    it('出た点だけ進み、陣地を過ぎると出世する', () => {
        const game = make();
        game.players[0].progress = 30;
        roll(game, ['face', 'face', 'face', 'back']);
        expect(game.players[0].progress).toBe(33);
        expect(game.rankOf(game.players[0])).toBe(1);
        expect(game.events.some(e => e.type === 'promote')).toBe(true);
    });

    it('角にぴったりで次の角へ飛ぶ。自分の陣地では飛ばない', () => {
        const game = make();
        game.players[0].progress = 5;
        roll(game, ['face', 'face', 'face', 'back']);
        expect(game.players[0].progress).toBe(16);
        const off = make(2, { corner: false });
        off.players[0].progress = 5;
        roll(off, ['face', 'face', 'face', 'back']);
        expect(off.players[0].progress).toBe(8);
        const home = make();
        home.players[0].progress = 29;
        roll(home, ['face', 'face', 'face', 'back']);
        expect(home.players[0].progress).toBe(32);
    });

    it('同じ位か下の駒を追い越すと寝かせ、次の番は休み。上の位と角の駒は寝かせない', () => {
        const game = make(3);
        game.players[1].progress = 25; // マス 1
        roll(game, ['face', 'back', 'back', 'back']);
        expect(game.players[1].asleep).toBe(false); // 着いたマスは追い越していない
        const next = make(3);
        next.players[1].progress = 25;
        roll(next, ['face', 'face', 'face', 'back']);
        expect(next.events.some(e => e.type === 'sleep' && e.seat === 1)).toBe(true);
        expect(next.events.some(e => e.type === 'rest' && e.seat === 1)).toBe(true);
        expect(next.turn).toBe(2);
        expect(next.players[1].asleep).toBe(false);
        const high = make(3);
        high.players[1].progress = 25 + LAP;
        roll(high, ['face', 'face', 'face', 'back']);
        expect(high.players[1].asleep).toBe(false);
        const corner = make(2);
        corner.players[0].progress = 14;
        corner.players[1].progress = 0; // マス 16（角）
        roll(corner, ['side', 'back', 'back', 'back']);
        expect(corner.players[1].asleep).toBe(false);
    });

    it('寝た駒は、別の駒が通ると起きる', () => {
        const game = make(2);
        game.players[1].progress = 20;
        game.players[1].asleep = true; // マス 4
        roll(game, ['side', 'face', 'back', 'back']);
        expect(game.players[1].asleep).toBe(false);
        expect(game.events.some(e => e.type === 'wake')).toBe(true);
    });

    it('裏なしでもう一度は、2回まで続く', () => {
        const game = make(2, { again: true });
        roll(game, ['face', 'face', 'face', 'face']);
        expect(game.turn).toBe(0);
        roll(game, ['face', 'face', 'face', 'face']);
        expect(game.turn).toBe(0);
        roll(game, ['face', 'face', 'face', 'face']);
        expect(game.turn).toBe(1);
    });

    it('いちばん上の位で1周すると上がり。手番でない人は断り、状態を変えない', () => {
        const game = make(2, { course: 'short' });
        const before = JSON.stringify(game.persist());
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(JSON.stringify(game.persist())).toBe(before);
        game.players[0].progress = game.goal - 2;
        roll(game, ['side', 'back', 'back', 'back']);
        expect(game.winners).toEqual([0]);
        expect(game.players[0].progress).toBe(game.goal);
    });
});

describe('記録からの再現', () => {
    it('どの人数・コース・ルールでも終わり、記録から同じ局面になる。出来事は1回16件以下', () => {
        for (let seed = 1; seed <= 60; seed++) {
            const options = { seed, course: seed % 2 ? 'full' : 'short', sleep: seed % 3 !== 0, corner: seed % 4 !== 0, again: seed % 5 === 0 };
            const game = new Game(players(2 + (seed % 3)), options);
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                const last = game.eventSeq;
                game.applyCommand(game.turn, { type: 'roll' });
                expect(game.eventSeq - last).toBeLessThanOrEqual(RECENT_EVENTS);
            }
            expect(game.isOver()).toBe(true);
            const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
            expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
        }
    });

    it('ビューにシードを入れない。対戦の途中は直近の出来事だけ送る', () => {
        const game = make(4);
        playAll(game);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
        expect(createGameView(game, 0, { since: 5 }).events.length).toBeLessThanOrEqual(RECENT_EVENTS);
    });
});
