import { describe, it, expect } from 'vitest';
import { createGame, step, applyCommand, advance, flightFrames, AFTER } from '../public/js/game.js';
import { cpuPitch } from '../public/js/cpu-player.js';

// 打席の途中の場面
const scene = (over = {}) => Object.assign(createGame({ seed: 2 }), over);

// 球を投げた状態にする（t は刻み）
function pitched(state, x = 0, t = 0) {
    const T = flightFrames('fast', state.level);
    state.sub = 'pitch';
    state.pitch = { kind: 'fast', x, y: 0, t, T, swung: null, plan: null };
    return state;
}

// 振らずに見送る（x = 0 はストライク、1.4 はボール）
function take(state, x) {
    pitched(state, x, flightFrames('fast', state.level) + AFTER - 1);
    step(state);
    return state;
}

// ねらった打球になる振り方（打つ場所の上下と、乱数の位置）を探して打つ
function hit(state, result) {
    const T = flightFrames('fast', state.level);
    for (let y = -40; y <= 50; y += 2) {
        for (let rng = 1; rng <= 40; rng++) {
            const trial = pitched(structuredClone(state), 0, T);
            trial.rng = rng;
            applyCommand(trial, { type: 'swing', x: 0, y });
            if (trial.last?.ball?.result === result) return trial;
        }
    }
    throw new Error(`打てない: ${result}`);
}

describe('ストライクとボール', () => {
    it('ファウルは2ストライクまで数え、そこからは増えない', () => {
        const foulAt = (strikes) => {
            const state = pitched(scene({ strikes }), 0, 0);
            state.pitch.t = state.pitch.T - 7;
            state.pitch.x = -1;
            // 早く振り、内側の球を左へ切る
            for (let rng = 1; rng <= 40; rng++) {
                const trial = structuredClone(state);
                trial.rng = rng;
                applyCommand(trial, { type: 'swing', x: -100, y: 0 });
                if (trial.last?.ball?.result === 'foul') return trial;
            }
            return null;
        };
        expect(foulAt(0).strikes).toBe(1);
        expect(foulAt(2).strikes).toBe(2);
        expect(foulAt(2).outs).toBe(0);
    });

    it('3つ目のストライクでアウトになり、数え直す', () => {
        const state = take(scene({ strikes: 2, balls: 3 }), 0);
        expect(state.outs).toBe(1);
        expect([state.balls, state.strikes]).toEqual([0, 0]);
        expect(state.last.text).toBe('三振');
    });

    it('満塁の4ボール目で1点が入る', () => {
        const state = take(scene({ balls: 3, bases: [1, 1, 1] }), 1.4);
        expect(state.score).toEqual([1, 0]);
        expect(state.bases).toEqual([1, 1, 1]);
        expect(state.hits).toEqual([0, 0]);
    });
});

describe('走者と打球', () => {
    it('二塁打は、二塁走者がかえり、一塁走者は三塁まで', () => {
        expect(advance([1, 1, 0], 2)).toEqual({ bases: [0, 1, 1], runs: 1 });
        expect(advance([1, 0, 0], 3)).toEqual({ bases: [0, 0, 1], runs: 1 });
    });

    it('満塁のホームランは4点で、本数を数える', () => {
        const state = hit(scene({ bases: [1, 1, 1] }), 'homer');
        expect(state.score).toEqual([4, 0]);
        expect(state.bases).toEqual([0, 0, 0]);
        expect(state.homers).toBe(1);
    });

    it('2アウトの外野フライでは、三塁走者はかえれない', () => {
        const state = hit(scene({ bases: [0, 0, 1], outs: 2 }), 'fly');
        expect(state.outs).toBe(3);
        expect(state.score).toEqual([0, 0]);
    });
});

describe('攻守の交代と決着', () => {
    const finishResult = (state) => { for (let i = 0; i < 200 && state.sub === 'result' && state.phase === 'play'; i++) step(state); return state; };

    it('3アウトで塁と数を片づけて、守りに入る', () => {
        const state = finishResult(take(scene({ outs: 2, strikes: 2, bases: [1, 0, 1], recent: ['fast'] }), 0));
        expect([state.half, state.inning, state.outs]).toEqual([1, 1, 0]);
        expect(state.bases).toEqual([0, 0, 0]);
        expect(state.recent).toEqual([]);
        expect(state.sub).toBe('change');
    });

    it('最後の回の表のあと、後攻が勝っていれば裏はしない', () => {
        const state = finishResult(take(scene({ inning: 3, outs: 2, strikes: 2, score: [0, 1] }), 0));
        expect(state.phase).toBe('over');
        expect(state.half).toBe(0);
    });

    it('最後の回の裏に勝ち越したら、アウトを残してすぐ終わる', () => {
        const state = take(scene({ inning: 3, half: 1, balls: 3, bases: [1, 1, 1], score: [2, 2] }), 1.4);
        expect(state.phase).toBe('over');
        expect(state.score).toEqual([2, 3]);
        expect(state.outs).toBe(0);
    });

    it('最後の回の裏が同点で終われば引き分けで、延長はしない', () => {
        const state = finishResult(take(scene({ inning: 3, half: 1, outs: 2, strikes: 2, score: [1, 1] }), 0));
        expect(state.phase).toBe('over');
        expect(state.inning).toBe(3);
        expect(state.score).toEqual([1, 1]);
    });
});

describe('受け付けない操作', () => {
    it('振れるのは1球に1回で、打撃板の外や順番でない操作は断る', () => {
        const state = pitched(scene());
        expect(applyCommand(state, { type: 'swing', x: 200, y: 0 })).toBe(false);
        expect(applyCommand(state, { type: 'pitch', kind: 'fast', x: 0, y: 0 })).toBe(false);
        expect(applyCommand(state, { type: 'swing', x: 0, y: 0 })).toBe(true);
        expect(applyCommand(state, { type: 'swing', x: 0, y: 0 })).toBe(false);
        expect(state.log).toHaveLength(1);
    });
});

describe('CPU の投手', () => {
    it.each(['easy', 'normal', 'strong'])('%s：3ボールでもボール球を投げるが、それまでより少ない', (level) => {
        const outside = (balls) => {
            const state = scene({ balls });
            return Array.from({ length: 2000 }, () => cpuPitch(state, level)).filter(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) > 1).length;
        };
        expect(outside(3)).toBeGreaterThan(50);
        expect(outside(3)).toBeLessThan(outside(2) * 0.7);
    });
});
