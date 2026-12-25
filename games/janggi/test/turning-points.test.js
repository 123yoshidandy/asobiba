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
    // 漢（席1）、楚（席0）の順に並びを選んでから指す。漢の4手目（全体の8手目）の砲の取りは、すぐ取り返されて大きく損をする
    const setup = { type: 'setup', formation: 0 };
    const commands = [
        { type: 'move', from: 58, to: 49 },
        { type: 'move', from: 1, to: 20 },
        { type: 'move', from: 49, to: 48 },
        { type: 'move', from: 19, to: 22 },
        { type: 'move', from: 83, to: 58 },
        { type: 'move', from: 31, to: 32 },
        { type: 'move', from: 76, to: 75 },
        { type: 'move', from: 22, to: 76 },
        { type: 'move', from: 58, to: 33 }
    ];

    it('形勢が大きく下がった手が選ばれる', () => {
        const { marks } = analyze([setup, setup, ...commands]);
        const mark = marks.find(m => m.ply === 7);
        expect(mark).toMatchObject({ kind: 'drop', side: 1 });
        expect(mark.played.startsWith('砲 ')).toBe(true);
    });
});
