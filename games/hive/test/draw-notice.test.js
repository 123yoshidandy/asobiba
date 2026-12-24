// 引き分けの予告：同じ局面が2回目で知らせる
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, drawNotice } from '../public/js/game-view.js';
import { legalActions, applyAction, positionKey } from '../public/js/rules.js';

const inverse = (a) => ({ type: 'move', from: a.to, to: a.from });
const same = (a, b) => a.type === 'move' && a.from === b.from && a.to === b.to && !a.via;

// 2人が1手ずつ動かして、1手ずつ戻す4手（なければ null）
function findCycle(game) {
    const moves = (state) => legalActions(state).filter(a => a.type === 'move' && !a.via);
    for (const a of moves(game.state)) {
        const s1 = applyAction(game.state, a, { trackHistory: false });
        for (const b of moves(s1)) {
            const s2 = applyAction(s1, b, { trackHistory: false });
            const back = moves(s2).find(x => same(x, inverse(a)));
            if (!back) continue;
            const s3 = applyAction(s2, back, { trackHistory: false });
            const back2 = moves(s3).find(x => same(x, inverse(b)));
            if (!back2) continue;
            if (positionKey(applyAction(s3, back2, { trackHistory: false })) === positionKey(game.state)) return [a, b, back, back2];
        }
    }
    return null;
}

describe('引き分けの予告', () => {
    it('同じ局面が2回目で知らせて、3回目で引き分け', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1 });
        const play = (command) => game.applyCommand(game.current, command);
        const placeFirst = (kind) => play(game.legalActions().find(a => a.type === 'place' && a.kind === kind));
        ['A', 'A', 'Q', 'Q'].forEach(kind => expect(placeFirst(kind)).toBe(true));
        const cycle = findCycle(game);
        expect(cycle).not.toBeNull();
        // はじめの並びは、置いた直後に1回数えてある。4手で2回目、8手で3回目
        for (let n = 0; n < 8; n++) {
            expect(play(cycle[n % 4]), `${n}`).toBe(true);
            if (n === 3) expect(drawNotice(createGameView(game, 0))).toBe('同じ局面が2回目（もう1回で引き分け）');
        }
        expect(game.state.result.reason).toBe('repetition');
        expect(drawNotice(createGameView(game, 0))).toBe('');
    });

    it('repeat のないビューでは、知らせない', () => {
        expect(drawNotice({ over: false })).toBe('');
    });
});
