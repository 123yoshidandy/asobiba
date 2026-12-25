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
    // 3手目の B3→B4 は、次に2個取られる
    const commands = [[40, 32], [17, 25], [41, 33], [25, 41, 57]].map(path => ({ type: 'move', path }));

    it('形勢が大きく下がった手が選ばれる', () => {
        const { marks } = analyze(commands);
        expect(marks.map(m => m.index)).toEqual([2]);
        expect(marks[0]).toMatchObject({ kind: 'drop', played: 'B3→B4' });
    });
});
