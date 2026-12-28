import { describe, test, expect } from 'vitest';
import { LEVELS, createGame, step, applyCommand, replay, restore, contact, advance, walk, outcomeOf } from '../public/js/game.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

test('打つのが早いと左、遅いと右、外れると空振り', () => {
    const at = { ax: 0, ay: 0, bx: 0, by: 0 };
    expect(contact({ ...at, dt: -5 }).dir).toBeLessThan(0);
    expect(contact({ ...at, dt: 5 }).dir).toBeGreaterThan(0);
    expect(contact({ ...at, dt: -20 })).toEqual({ miss: 'early' });
    expect(contact({ ...at, dt: 0, ax: 1.4 })).toEqual({ miss: 'place' });
    expect(contact({ ...at, dt: 0, ay: 0.3 }).angle).toBeGreaterThan(contact({ ...at, dt: 0, ay: -0.3 }).angle);
});

test('走者は打球の分だけ進み、四球は詰まった走者だけが進む', () => {
    expect(advance([1, 1, 1], 4)).toEqual({ bases: [0, 0, 0], runs: 4 });
    expect(advance([1, 0, 1], 1)).toEqual({ bases: [1, 1, 0], runs: 1 });
    expect(walk([0, 1, 0])).toEqual({ bases: [1, 1, 0], runs: 0 });
    expect(walk([1, 1, 1])).toEqual({ bases: [1, 1, 1], runs: 1 });
});

test('どの強さ同士でも試合が終わり、つよいはふつうに勝ち越す', () => {
    for (const level of LEVELS) expect(playMatch(level, level, 3).phase).toBe('over');
    const { wins } = runMatches(40, 'strong', 'normal');
    expect(wins[0]).toBeGreaterThan(wins[1] * 2);
});

// 打席では手元の少し前に振り、守りでは真ん中へ投げる
function playByHand(state, frames) {
    while (state.phase === 'play' && state.frame < frames) {
        if (state.sub === 'choose') applyCommand(state, { type: 'pitch', kind: 'curve', x: 40, y: 40 });
        if (state.sub === 'pitch' && state.half === 0 && state.pitch.t === state.pitch.T - 1) applyCommand(state, { type: 'swing', x: 0, y: 0 });
        step(state);
    }
    return state;
}

describe('記録からの再現', () => {
    test('同じ記録から同じ局面になる', () => {
        const state = playByHand(createGame({ level: 'easy', seed: 5 }), 6000);
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });

    test('途中の保存を読み直すと、同じように進む', () => {
        const state = playByHand(createGame({ seed: 6, innings: 5 }), 900);
        const copy = restore(JSON.parse(JSON.stringify(state)));
        expect(copy).toEqual(state);
        expect(playByHand(copy, 2000)).toEqual(playByHand(state, 2000));
        expect(restore({ version: 1, phase: 'play', level: 'easy', innings: 3 })).toBeNull();
    });
});

test('同点は、勝ちではなく引き分けにする（終わりの音を分ける）', () => {
    expect(outcomeOf({ score: [2, 2] })).toMatchObject({ won: false, draw: true });
    expect(outcomeOf({ score: [3, 2] })).toMatchObject({ won: true, draw: false });
});
