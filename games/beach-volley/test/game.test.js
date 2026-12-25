import { describe, it, expect } from 'vitest';
import * as game from '../public/js/game.js';
import { cpuStep, predict } from '../public/js/cpu-player.js';

// 両方の席を CPU にして打たせる（人の席の操作は、記録に残る）
export function play(levels, seed, frames = 100000) {
    const state = game.createGame({ seed, two: true });
    const mind = [0, 1].map(seat => ({ plan: null, rng: seed * 7 + seat }));
    while (state.phase === 'play' && state.frame < frames) {
        for (const seat of [0, 1]) {
            Object.assign(state, { level: levels[seat], plan: mind[seat].plan, cpuRng: mind[seat].rng });
            cpuStep(state, seat, (command) => game.applyCommand(state, command, null, seat));
            mind[seat] = { plan: state.plan, rng: state.cpuRng };
        }
        state.plan = null;
        game.step(state);
    }
    return state;
}

const facts = (s) => ({ points: s.points, frame: s.frame, ball: s.ball, players: s.players, server: s.server, phase: s.phase });

function wins(a, b, games) {
    let won = 0;
    for (let i = 0; i < games; i++) {
        const seat = i % 2;
        const state = play(seat ? [b, a] : [a, b], 500 + i);
        if (state.winner === seat) won++;
    }
    return won;
}

describe('ルール', () => {
    it('何もしなくても、サーブが自動で打たれて試合が終わる', () => {
        const state = game.createGame({ seed: 3, two: true });
        while (state.phase === 'play' && state.frame < 100000) game.step(state);
        expect(state.phase).toBe('over');
        expect(Math.max(...state.points)).toBeGreaterThanOrEqual(game.POINTS);
        expect(Math.max(...state.points)).toBeLessThanOrEqual(game.CAP);
    });

    it('CPU の席と、範囲の外の行き先は断る', () => {
        const state = game.createGame({ seed: 1 });
        expect(game.applyCommand(state, { type: 'jump' }, null, 1)).toBe(false);
        expect(game.applyCommand(state, { type: 'move', x: 101 })).toBe(false);
        expect(game.applyCommand(state, { type: 'move', x: 1.5 })).toBe(false);
        expect(state.log).toEqual([]);
    });

    it('ネットを越えた選手は出ない', () => {
        const state = game.createGame({ seed: 1, two: true });
        game.applyCommand(state, { type: 'move', x: 100 }, null, 0);
        game.applyCommand(state, { type: 'move', x: 0 }, null, 1);
        for (let i = 0; i < 100; i++) game.step(state);
        expect(state.players[0].x).toBeLessThan(game.NET);
        expect(state.players[1].x).toBeGreaterThan(game.NET);
    });

    it('先読みは、ボールを変えずに地面で止まる', () => {
        const ball = { x: 60, y: 100, vx: 2, vy: -5 };
        const path = predict(ball);
        expect(ball).toEqual({ x: 60, y: 100, vx: 2, vy: -5 });
        expect(path.at(-1).y).toBeGreaterThanOrEqual(game.GROUND - game.BALL_R);
    });
});

describe('CPU', () => {
    it('CPU どうしの試合は、どの強さでも終わる', () => {
        for (const level of game.LEVELS) expect(play([level, level], 9).phase).toBe('over');
    });

    it('強い方が勝ち越す', () => {
        expect(wins('normal', 'easy', 10)).toBeGreaterThanOrEqual(8);
        expect(wins('strong', 'normal', 20)).toBeGreaterThanOrEqual(13);
    });
});

describe('記録からの再現', () => {
    it('シードと操作の記録から、同じ試合になる', () => {
        for (const two of [true, false]) {
            const state = game.createGame({ level: 'strong', seed: 12, two });
            const seats = two ? [0, 1] : [0];
            for (let i = 0; i < 3000 && state.phase === 'play'; i++) {
                for (const seat of seats) {
                    if (i % 17 === seat) game.applyCommand(state, { type: 'move', x: (i * 7 + seat * 31) % 101 }, null, seat);
                    if (i % 43 === seat * 5) game.applyCommand(state, { type: 'jump' }, null, seat);
                    if (i % 29 === seat * 3) game.applyCommand(state, { type: 'swing' }, null, seat);
                }
                game.step(state);
            }
            const again = game.replay({ level: 'strong', seed: 12, two }, state.log, state.frame);
            expect(facts(again)).toEqual(facts(state));
        }
    });

    it('保存した途中の試合を戻すと、同じ続きになる', () => {
        const a = game.createGame({ level: 'normal', seed: 5 });
        for (let i = 0; i < 700; i++) game.step(a);
        const b = game.restore(JSON.parse(JSON.stringify(a)));
        for (let i = 0; i < 700; i++) { game.step(a); game.step(b); }
        expect(facts(b)).toEqual(facts(a));
    });
});
