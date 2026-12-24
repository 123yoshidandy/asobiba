import { describe, expect, it } from 'vitest';
import { aimFrom, applyCommand, cellXY, createGame, floating, groupAt, MAX_A, presentColors, R, SHOOTER, trace, W } from '../public/js/game.js';
import { board } from './helpers.js';

describe('狙いと飛び方', () => {
    it('指の向きに撃つ。発射台より下へ引くと反対の向き。近すぎる所は撃たない', () => {
        expect(aimFrom(SHOOTER.x, SHOOTER.y - 100)).toBe(0);
        expect(aimFrom(SHOOTER.x + 100, SHOOTER.y - 100)).toBeGreaterThan(0);
        expect(aimFrom(SHOOTER.x + 40, SHOOTER.y + 40)).toBeLessThan(0);
        expect(aimFrom(SHOOTER.x + 5, SHOOTER.y - 5)).toBeNull();
        expect(Math.abs(aimFrom(SHOOTER.x + 160, SHOOTER.y - 10))).toBeLessThanOrEqual(MAX_A);
    });

    it('壁で跳ね返り、道筋の点が壁の内側にある', () => {
        const path = trace(board(['0..........']), 9500);
        expect(path.points.length).toBeGreaterThan(2);
        for (const p of path.points) {
            expect(p.x).toBeGreaterThanOrEqual(R - 0.001);
            expect(p.x).toBeLessThanOrEqual(W - R + 0.001);
        }
    });

    it('道筋の行き先と、撃ったあとに玉が置かれる場所が同じ', () => {
        const game = board(['00.11.22.33'], { queue: [4, 4] });
        const { cell } = trace(game, 1234);
        applyCommand(game, { type: 'shoot', a: 1234 });
        expect(game.rows[cell.r][cell.c]).toBe(4);
    });
});

describe('消す・落とす・天井', () => {
    it('3 つ以上そろうと消え、支えのない玉は落ちる', () => {
        const game = board(['....00.....', '...1......'], { queue: [0, 1] });
        game.rows[0][0] = 2;
        const event = applyCommand(game, { type: 'shoot', a: 0 });
        expect(event.popped.length).toBeGreaterThanOrEqual(3);
        expect(event.dropped.map(p => p.color)).toEqual([1]);
        expect(floating(game)).toEqual([]);
    });

    it('2 つでは消えない', () => {
        const game = board(['.....0.....', '1.........'], { queue: [0, 1] });
        applyCommand(game, { type: 'shoot', a: 0 });
        expect(groupAt(game, 0, 5)).toHaveLength(2);
    });

    it('決まった発数ごとに天井が下がり、線を超えると負け', () => {
        const game = board(['0..........'], { queue: [1, 1], every: 1 });
        applyCommand(game, { type: 'shoot', a: 9000 });
        expect(game.drop).toBe(1);
        expect(cellXY(game, 0, 0).y).toBeGreaterThan(R);
        game.drop = 20;
        applyCommand(game, { type: 'shoot', a: -9000 });
        expect(game.over).toBe('lose');
        expect(applyCommand(game, { type: 'shoot', a: 0 })).toBeNull();
    });

    it('ぜんぶ消すと面クリア', () => {
        const game = board(['....00.....'], { queue: [0, 0] });
        applyCommand(game, { type: 'shoot', a: 0 });
        expect(game.over).toBe('win');
    });

    it('撃つ玉は、盤に残っている色だけ', () => {
        const game = createGame({ level: 20 });
        for (let i = 0; i < 30 && !game.over; i++) {
            const colors = presentColors(game);
            expect(colors).toContain(game.queue[0]);
            applyCommand(game, { type: 'shoot', a: ((i * 1717) % 19000) - 9500 });
        }
    });

    it('終わりなしでは、上に段が増える。盤を空にしても続く', () => {
        const game = createGame({ mode: 'endless', seed: 7 });
        game.every = 1;
        applyCommand(game, { type: 'shoot', a: 100 });
        expect(game.added).toBe(1);
        expect(game.parity).toBe(1);
        const empty = board(['....00.....'], { queue: [0, 0], mode: 'endless' });
        applyCommand(empty, { type: 'shoot', a: 0 });
        expect(empty.over).toBeNull();
        expect(presentColors(empty).length).toBeGreaterThan(0);
    });

    it('入れ替え。同じ色なら何もしない。おかしな操作は受け付けない', () => {
        const game = board(['0.1........'], { queue: [0, 1] });
        applyCommand(game, { type: 'swap' });
        expect(game.queue).toEqual([1, 0]);
        game.queue = [1, 1];
        expect(applyCommand(game, { type: 'swap' })).toBeNull();
        expect(applyCommand(game, { type: 'shoot', a: 99999 })).toBeNull();
        expect(applyCommand(game, { type: 'shoot', a: 0.5 })).toBeNull();
    });
});
