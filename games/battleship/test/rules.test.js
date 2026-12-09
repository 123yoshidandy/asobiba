import { describe, it, expect } from 'vitest';
import {
    SIZE, FLEET, CELLS, NONE, MISS, HIT, cellOf, shipCells, shipProblem, fleetProblem, randomFleet,
    createState, placeFleet, fireProblem, fire, knowledge, isSunk, shipsLeft, shotsFired
} from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';

// 5隻を、1〜5行目に横一列で置く（空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2）
const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));
const started = (opts) => {
    const s = createState({ first: 0, ...opts });
    placeFleet(s, 0, ROWS);
    placeFleet(s, 1, ROWS);
    return s;
};

describe('艦隊と海', () => {
    it('10×10 の海に、空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2の5隻', () => {
        expect(SIZE).toBe(10);
        expect(CELLS).toBe(100);
        expect(FLEET.map(f => f.len)).toEqual([5, 4, 3, 3, 2]);
        expect(FLEET.map(f => f.name)).toEqual(['空母', '戦艦', '巡洋艦', '潜水艦', '駆逐艦']);
    });

    it('艦は、横なら右へ、縦なら下へ伸びる', () => {
        expect(shipCells({ x: 2, y: 3, o: 'h', len: 3 })).toEqual([{ x: 2, y: 3 }, { x: 3, y: 3 }, { x: 4, y: 3 }]);
        expect(shipCells({ x: 2, y: 3, o: 'v', len: 2 })).toEqual([{ x: 2, y: 3 }, { x: 2, y: 4 }]);
    });
});

describe('配置', () => {
    it('決まりに合う配置は通る。となり合ってもよい', () => {
        expect(fleetProblem(ROWS)).toBe(null);
    });

    it('5隻でなければ断る', () => {
        expect(fleetProblem(ROWS.slice(0, 4))).toEqual({ code: 'count' });
        expect(fleetProblem(null)).toEqual({ code: 'count' });
    });

    it('海からはみ出す置き方は断る（右端・下端・負の座標）', () => {
        const right = ROWS.map((s, i) => (i === 0 ? { x: 6, y: 0, o: 'h' } : s)); // 空母（5）は x=5 までしか置けない
        expect(fleetProblem(right)).toEqual({ code: 'range', index: 0 });
        expect(shipProblem({ x: 5, y: 0, o: 'h' }, 0, [])).toBe(null);
        expect(shipProblem({ x: 0, y: 7, o: 'v' }, 2, [])).toBe(null); // 巡洋艦（3）は y=7 から y=9 までちょうど収まる
        expect(shipProblem({ x: 0, y: 8, o: 'v' }, 2, [])).toEqual({ code: 'range', index: 2 });
        expect(shipProblem({ x: 0, y: 9, o: 'v' }, 4, [])).toEqual({ code: 'range', index: 4 }); // 駆逐艦（2）は y=8 までしか置けない
        expect(shipProblem({ x: -1, y: 0, o: 'h' }, 4, [])).toEqual({ code: 'range', index: 4 });
    });

    it('重なる置き方は断る', () => {
        const ships = ROWS.map((s, i) => (i === 1 ? { x: 2, y: 0, o: 'v' } : s)); // 戦艦が空母の(2,0)に重なる
        expect(fleetProblem(ships)).toEqual({ code: 'overlap', index: 1 });
    });

    it('向きや座標が正しくなければ断る', () => {
        expect(fleetProblem(ROWS.map((s, i) => (i === 2 ? { x: 1.5, y: 2, o: 'h' } : s)))).toEqual({ code: 'shape', index: 2 });
        expect(fleetProblem(ROWS.map((s, i) => (i === 3 ? { x: 0, y: 3, o: 'x' } : s)))).toEqual({ code: 'shape', index: 3 });
        expect(fleetProblem(ROWS.map((s, i) => (i === 0 ? null : s)))).toEqual({ code: 'shape', index: 0 });
    });

    it('でたらめな配置は、どのシードでも決まりに合い、同じシードなら同じ', () => {
        for (let seed = 1; seed <= 100; seed++) {
            const ships = randomFleet(createRandom(seed));
            expect(fleetProblem(ships), `シード${seed}`).toBe(null);
        }
        expect(randomFleet(createRandom(7))).toEqual(randomFleet(createRandom(7)));
        expect(randomFleet(createRandom(7))).not.toEqual(randomFleet(createRandom(8)));
    });

    it('両方が置き終えたら、先手から撃ち合いが始まる', () => {
        const s = createState({ first: 1 });
        expect(s.phase).toBe('place');
        placeFleet(s, 0, ROWS);
        expect(s.phase).toBe('place');
        placeFleet(s, 1, ROWS);
        expect(s.phase).toBe('battle');
        expect(s.current).toBe(1);
    });
});

describe('撃ち合い', () => {
    it('配置の途中は撃てない。手番でない席・海の外・撃ったマスは撃てない', () => {
        const early = createState({ first: 0 });
        expect(fireProblem(early, 0, 0, 0)).toEqual({ code: 'phase' });
        const s = started();
        expect(fireProblem(s, 1, 0, 0)).toEqual({ code: 'turn' });
        expect(fireProblem(s, 0, 10, 0)).toEqual({ code: 'range' });
        expect(fireProblem(s, 0, -1, 3)).toEqual({ code: 'range' });
        expect(fireProblem(s, 0, 0.5, 0)).toEqual({ code: 'range' });
        fire(s, 0, 9, 9);
        s.current = 0;
        expect(fireProblem(s, 0, 9, 9)).toEqual({ code: 'repeat' });
    });

    it('はずれ：海に印が付き、相手の番になる', () => {
        const s = started();
        expect(fire(s, 0, 9, 9)).toEqual({ result: 'miss', ship: null, win: false });
        expect(s.incoming[1][cellOf(9, 9)]).toBe(MISS);
        expect(s.current).toBe(1);
    });

    it('命中：艦に当たり、ふつうは相手の番になる', () => {
        const s = started();
        expect(fire(s, 0, 0, 4)).toEqual({ result: 'hit', ship: 4, win: false }); // 駆逐艦（2）の1マス目
        expect(s.incoming[1][cellOf(0, 4)]).toBe(HIT);
        expect(s.current).toBe(1);
    });

    it('撃沈：艦のすべてのマスに当てたとき', () => {
        const s = started({ chain: true });
        expect(fire(s, 0, 0, 4).result).toBe('hit');
        expect(isSunk(s, 1, 4)).toBe(false);
        expect(fire(s, 0, 1, 4)).toEqual({ result: 'sunk', ship: 4, win: false });
        expect(isSunk(s, 1, 4)).toBe(true);
        expect(shipsLeft(s, 1)).toBe(4);
    });

    it('「命中したらもう一度撃つ」：命中（撃沈を含む）なら同じ人が続けて撃ち、はずれたら交代する', () => {
        const s = started({ chain: true });
        fire(s, 0, 0, 4);
        expect(s.current).toBe(0);
        fire(s, 0, 1, 4); // 撃沈
        expect(s.current).toBe(0);
        fire(s, 0, 9, 9); // はずれ
        expect(s.current).toBe(1);
    });

    it('全艦を沈めた人の勝ちで、その時点で終わる', () => {
        const s = started({ chain: true });
        let last;
        FLEET.forEach((f, i) => { for (let x = 0; x < f.len; x++) last = fire(s, 0, x, i); });
        expect(last).toEqual({ result: 'sunk', ship: 4, win: true });
        expect(s.phase).toBe('end');
        expect(s.result).toEqual({ winner: 0 });
        expect(shipsLeft(s, 1)).toBe(0);
        expect(shotsFired(s, 0)).toBe(17);
        expect(fireProblem(s, 0, 9, 9)).toEqual({ code: 'over' });
    });
});

describe('見える範囲（knowledge）', () => {
    it('撃った結果と、沈めた艦（位置つき）と、残りの艦の長さだけが分かる。沈めていない艦の位置は入らない', () => {
        const s = started({ chain: true });
        fire(s, 0, 0, 4);
        fire(s, 0, 1, 4); // 駆逐艦を撃沈
        fire(s, 0, 0, 0); // 空母に命中（まだ沈めていない）
        const k = knowledge(s, 0);
        expect(k.shots[cellOf(0, 4)]).toBe(HIT);
        expect(k.shots[cellOf(0, 0)]).toBe(HIT);
        expect(k.shots.filter(v => v !== NONE)).toHaveLength(3);
        expect(k.sunk).toEqual([{ x: 0, y: 4, o: 'h', len: 2, id: 'destroyer', index: 4 }]);
        expect(k.remaining).toEqual([5, 4, 3, 3]);
        expect(JSON.stringify(k)).not.toContain('"carrier"');
    });
});
