import { test, expect } from 'vitest';
import { LEVELS, TOTAL, CENTER, createGame, applyCommand, judge, restore, replay, driftOf, distanceOf, scoreOf } from '../public/js/game.js';
import { runMatches } from '../scripts/cpu-match.mjs';

// 風と落ち方を打ち消すようにねらう打ち手
function play(level, seed) {
    const state = createGame({ level, seed });
    for (let i = 0; state.phase === 'play' && i < 40; i++) {
        const drift = driftOf(state);
        const drop = distanceOf(state.shots.length).drop;
        applyCommand(state, { type: 'shoot', x: Math.round(CENTER.x - drift.x), y: Math.round(CENTER.y - drift.y - drop), t: 40 + i });
    }
    return state;
}

test('どの強さも終わりまで進み、記録から再現できる', () => {
    for (const level of LEVELS) {
        for (let seed = 1; seed <= 20; seed++) {
            const state = play(level, seed);
            expect(state.phase).toBe('over');
            expect(state.shots.length).toBeGreaterThanOrEqual(TOTAL);
            expect(judge(state)).not.toBeNull();
            expect(replay(state, state.log)).toEqual(state);
        }
    }
});

test('点は中心が10点で、的の外は0点。短く放した操作と盤の外は断る', () => {
    expect([scoreOf(0, 0, 100), scoreOf(95, 0, 100), scoreOf(101, 0, 100)]).toEqual([10, 1, 0]);
    const state = createGame();
    expect(applyCommand(state, { type: 'shoot', x: 10, y: 10, t: 1 })).toBe(false);
    expect(applyCommand(state, { type: 'shoot', x: -1, y: 10, t: 40 })).toBe(false);
});

test('途中の保存を読み直せる。壊れた保存と終わった回は読まない', () => {
    const state = createGame({ seed: 2 });
    applyCommand(state, { type: 'shoot', x: 180, y: 160, t: 60 });
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, level: 'easy', seed: 1, log: [1] })).toBeNull();
    expect(restore(play('normal', 1))).toBeNull();
});

test('強い CPU ほど勝ち越す', () => {
    const top = runMatches(300, 'strong', 'normal');
    expect(top.wins[0]).toBeGreaterThan(top.wins[1] * 1.5);
    const low = runMatches(300, 'normal', 'easy');
    expect(low.wins[0]).toBeGreaterThan(low.wins[1] * 1.5);
});
