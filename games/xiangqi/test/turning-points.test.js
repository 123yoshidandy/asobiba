import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createAnalysis } from '../public/js/turning-points.js';
import * as judge from '../public/js/turning-judge.js';

// 手順を打って、終局のあとの見返しと同じように調べる
function analyze(commands) {
    const game = new Game([{ name: 'a' }, { name: 'b' }], {});
    const views = [createGameView(game, null)];
    for (const command of commands) {
        expect(game.applyCommand(game.current, command)).toBe(true);
        views.push(createGameView(game, null));
    }
    const analysis = createAnalysis({
        steps: views,
        threshold: judge.THRESHOLD,
        judge: (from, to) => {
            const info = judge.turningInfo(from, to);
            return info && judge.judgeAt(info);
        }
    });
    while (analysis.step()) { /* 1手ずつ */ }
    return { views, marks: analysis.marks };
}

describe('分かれ目の手', () => {
    // 3手目の車の手（i1→i2）で、形勢が大きく下がる
    const commands = [
        { type: 'move', from: 64, to: 67 },
        { type: 'move', from: 19, to: 22 },
        { type: 'move', from: 89, to: 80 },
        { type: 'move', from: 22, to: 58 }
    ];

    it('形勢が大きく下がった手が選ばれる', () => {
        const { views, marks } = analyze(commands);
        expect(marks.map(m => m.index)).toEqual([2]);
        expect(marks[0]).toMatchObject({ kind: 'drop', played: '車 i1→i2' });
        expect(judge.describe(marks[0], views[2]).who).toBe('赤');
    });

    it('伏せ駒は調べない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { hidden: true, seed: 1 });
        const view = createGameView(game, null);
        expect(judge.unsupported(view)).toBeTruthy();
    });
});
