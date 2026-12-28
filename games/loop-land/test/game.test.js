import { describe, it, expect } from 'vitest';
import {
    createGame, step, replay, restore, cellOf, CELLS, SEATS, MOVE_TICKS, RESPAWN, TIME_LIMIT, outcomeOf, reasonText
} from '../public/js/game.js';
import { emptyGame, land, put, line, beats, turn } from './board.js';

const UP = 1, RIGHT = 2, DOWN = 3, LEFT = 4;
const owned = (state, seat) => state.owner.filter(o => o === seat + 1).length;
const trails = (state, seat) => state.trail.filter(t => t === seat + 1).length;

// 3×3 の陣地から右へ出て、下・左・上と回って戻る
function loop(state) {
    beats(state, 3);
    turn(state, 0, DOWN);
    beats(state, 2);
    turn(state, 0, LEFT);
    beats(state, 3);
    turn(state, 0, UP);
    return beats(state, 1);
}

function home() {
    const state = emptyGame();
    land(state, 0, 10, 10, 12, 12);
    put(state, 0, 12, 11, RIGHT);
    return state;
}

describe('始まり', () => {
    it('6人が、互いに離れた 5×5 の陣地で始まる', () => {
        const state = createGame({ seed: 7 });
        expect(state.players).toHaveLength(SEATS);
        state.players.forEach((p, seat) => {
            expect(owned(state, seat)).toBe(25);
            expect(p.isCPU).toBe(seat > 0);
            for (const other of state.players.slice(seat + 1)) {
                expect(Math.max(Math.abs(p.x - other.x), Math.abs(p.y - other.y))).toBeGreaterThanOrEqual(10);
            }
        });
    });
});

describe('囲み', () => {
    it('陣地に戻ると、線と、囲んだマスが陣地になる', () => {
        const state = home();
        const events = loop(state);
        expect(events.find(e => e.type === 'capture')).toMatchObject({ seat: 0, gain: 10 });
        expect(owned(state, 0)).toBe(19);
        expect(state.players[0].area).toBe(19);
        expect(state.owner[cellOf(14, 12)]).toBe(1);
        expect(trails(state, 0)).toBe(0);
        expect(state.players[0].trail).toEqual([]);
    });

    it('盤の端に接して囲んでも、内側だけが陣地になる', () => {
        const state = emptyGame();
        land(state, 0, 2, 10, 4, 12);
        put(state, 0, 2, 11, LEFT);
        beats(state, 2);
        turn(state, 0, DOWN);
        beats(state, 3);
        turn(state, 0, RIGHT);
        beats(state, 3);
        turn(state, 0, UP);
        beats(state, 2);
        expect(owned(state, 0)).toBe(21);
        expect(state.owner[cellOf(1, 13)]).toBe(1);
        expect(state.owner[cellOf(0, 15)]).toBe(0);
    });

    it('囲んだ相手の陣地も奪う', () => {
        const state = home();
        land(state, 1, 13, 12, 14, 12);
        land(state, 1, 40, 40, 41, 41);
        put(state, 1, 40, 40, RIGHT);
        loop(state);
        expect(state.owner[cellOf(13, 12)]).toBe(1);
        expect(state.players[1].alive).toBe(true);
        expect(state.players[1].area).toBe(4);
    });

    it('陣地を全部奪われた人はやられる', () => {
        const state = home();
        land(state, 1, 13, 12, 14, 12);
        put(state, 1, 40, 40, RIGHT);
        const events = loop(state);
        expect(events.find(e => e.type === 'death')).toMatchObject({ seat: 1, reason: 'taken', by: 0 });
        expect(state.players[1]).toMatchObject({ alive: false, area: 0 });
        expect(state.players[0].kills).toBe(1);
        expect(trails(state, 1)).toBe(0);
    });
});

describe('やられる', () => {
    it('線を踏まれると、持ち主がやられ、線と陣地が消える', () => {
        const state = home();
        beats(state, 3);
        land(state, 1, 40, 40, 41, 41);
        put(state, 1, 14, 9, DOWN);
        const events = beats(state, 2);
        expect(events.find(e => e.type === 'death')).toMatchObject({ seat: 0, reason: 'trail', by: 1 });
        expect(trails(state, 0)).toBe(0);
        expect(owned(state, 0)).toBe(0);
        expect(state.players[1].kills).toBe(1);
        expect(reasonText(state.players[0].death)).toBe('CPU1に線を踏まれた');
    });

    it('自分の線を踏むとやられる', () => {
        const state = home();
        beats(state, 3);
        turn(state, 0, DOWN);
        beats(state, 1);
        turn(state, 0, LEFT);
        beats(state, 1);
        turn(state, 0, UP);
        const events = beats(state, 1);
        expect(events.find(e => e.type === 'death')).toMatchObject({ seat: 0, reason: 'self' });
    });

    const facing = () => {
        const state = emptyGame();
        land(state, 0, 5, 5, 6, 6);
        land(state, 1, 50, 50, 51, 51);
        put(state, 0, 20, 20, RIGHT);
        put(state, 1, 22, 20, LEFT);
        return state;
    };

    it('陣地の外の正面衝突は、両方やられる', () => {
        const state = facing();
        const events = beats(state, 1);
        expect(events.filter(e => e.type === 'death').map(e => [e.seat, e.reason])).toEqual([[0, 'head'], [1, 'head']]);
    });

    it('正面衝突でも、自分の陣地の中にいる側は残る', () => {
        const state = facing();
        land(state, 1, 21, 20, 22, 20);
        beats(state, 1);
        expect(state.players[0].alive).toBe(false);
        expect(state.players[1].alive).toBe(true);
    });

    it('すれ違う形の正面衝突も、両方やられる', () => {
        const state = facing();
        put(state, 1, 21, 20, LEFT);
        beats(state, 1);
        expect(state.players[0].alive).toBe(false);
        expect(state.players[1].alive).toBe(false);
    });

    it('同じ1歩で互いの線を踏むと、席の順にかかわらず両方やられる', () => {
        for (const [a, b] of [[0, 1], [1, 0]]) {
            const state = emptyGame();
            land(state, a, 5, 5, 6, 6);
            land(state, b, 50, 50, 51, 51);
            put(state, a, 20, 20, RIGHT);
            put(state, b, 30, 30, LEFT);
            line(state, b, [[21, 20]]);
            line(state, a, [[29, 30]]);
            beats(state, 1);
            expect(state.players[a].alive).toBe(false);
            expect(state.players[b].alive).toBe(false);
            expect(state.players[a].kills).toBe(1);
            expect(state.players[b].kills).toBe(1);
        }
    });

    it('線を踏まれるのと、陣地に戻るのが重なったら、やられるほうが先', () => {
        const state = emptyGame();
        land(state, 0, 10, 10, 12, 12);
        land(state, 1, 40, 40, 41, 41);
        put(state, 0, 13, 11, LEFT);
        line(state, 0, [[14, 11], [13, 11]]);
        put(state, 1, 14, 10, DOWN);
        const events = beats(state, 1);
        expect(events.some(e => e.type === 'capture')).toBe(false);
        expect(state.players[0].alive).toBe(false);
    });

    it('盤の端に当たると、端に沿って曲がる', () => {
        const state = emptyGame();
        land(state, 0, 0, 20, 2, 22);
        put(state, 0, 1, 21, LEFT);
        beats(state, 3);
        expect(state.players[0]).toMatchObject({ alive: true, x: 0 });
        expect([UP, DOWN]).toContain(state.players[0].dir);
    });
});

describe('向きの指定', () => {
    it('2回分まで覚え、1歩ごとに順に曲がる。真後ろは受けない', () => {
        const state = home();
        expect(turn(state, 0, LEFT)).toBe(false);
        expect(turn(state, 0, DOWN)).toBe(true);
        expect(turn(state, 0, LEFT)).toBe(true);
        beats(state, 1);
        expect(state.players[0]).toMatchObject({ x: 12, y: 12, dir: DOWN });
        beats(state, 1);
        expect(state.players[0]).toMatchObject({ x: 11, y: 12, dir: LEFT });
    });
});

describe('出直しと終わり', () => {
    it('CPU は約2秒で、空いた所から出直す', () => {
        const state = createGame({ seed: 5, mode: 'timed' });
        const p = state.players[1];
        for (let c = 0; c < CELLS; c++) if (state.owner[c] === 2) state.owner[c] = 0;
        Object.assign(p, { alive: false, area: 0, wait: RESPAWN });
        const events = [];
        for (let i = 0; i < RESPAWN - MOVE_TICKS; i++) step(state);
        expect(p.alive).toBe(false);
        for (let i = 0; i < MOVE_TICKS * 2; i++) step(state, (e) => events.push(e));
        expect(events.some(e => e.type === 'spawn' && e.seat === 1)).toBe(true);
        expect(p.alive).toBe(true);
        expect(p.area).toBeGreaterThanOrEqual(9);
    });

    it('やられるまで：自分がやられたら終わる', () => {
        const state = emptyGame('survive');
        land(state, 0, 5, 5, 6, 6);
        land(state, 1, 50, 50, 51, 51);
        put(state, 0, 20, 20, RIGHT);
        put(state, 1, 22, 20, LEFT);
        beats(state, 1);
        expect(state.phase).toBe('over');
        expect(outcomeOf(state).won).toBe(false);
    });

    it('3分勝負：終わった時にいちばん広い人が勝つ', () => {
        const state = emptyGame();
        land(state, 0, 5, 5, 9, 9);
        land(state, 1, 50, 50, 51, 51);
        put(state, 0, 7, 7, RIGHT);
        put(state, 1, 50, 50, DOWN);
        state.frame = TIME_LIMIT - 1;
        step(state);
        expect(state).toMatchObject({ phase: 'over', winner: 0 });
        expect(outcomeOf(state).won).toBe(true);
    });

    it('盤の全部を取ったら、勝ちで終わる', () => {
        const state = emptyGame();
        state.owner.fill(1);
        state.players[0].area = CELLS;
        put(state, 0, 30, 30, RIGHT);
        beats(state, 1);
        expect(state).toMatchObject({ phase: 'over', winner: 0 });
    });
});

describe('記録からの再現', () => {
    const play = () => {
        const state = createGame({ seed: 33, mode: 'timed' });
        for (let i = 0; i < 600; i++) {
            if (i % 50 === 0) turn(state, 0, 1 + (i / 50) % 4);
            step(state);
        }
        return state;
    };

    it('同じ seed と操作なら、同じ結果になる', () => {
        expect(play()).toEqual(play());
    });

    it('操作の記録から再現でき、途中の保存から続けられる', () => {
        const state = play();
        expect(replay(state, state.log, state.frame)).toEqual(state);
        const loaded = restore(JSON.parse(JSON.stringify(state)));
        for (let i = 0; i < 300; i++) {
            step(state);
            step(loaded);
        }
        expect(loaded).toEqual(state);
        expect(restore({ version: 1, phase: 'play' })).toBeNull();
    });
});

describe('引き分け', () => {
    it('時間切れの1位が並び、自分もその中にいるときだけ引き分けにする（終わりの音を分ける）', () => {
        const state = (areas) => ({ mode: 'timed', winner: -1, players: areas.map((area, seat) => ({ seat, area, best: area, kills: 0 })) });
        expect(outcomeOf(state([9, 9, 3, 3])).draw).toBe(true);
        expect(outcomeOf(state([3, 9, 9, 3])).draw).toBe(false);
    });
});
