import { describe, it, expect } from 'vitest';
import { FPS, createGame, judge, distanceOf, swayAt, applyCommand } from '../public/js/game.js';

describe('アーチェリーの勝ち負け', () => {
    const arrow = (score, d) => ({ x: d, y: 0, d, score });
    const pair = (you, cpu) => ({ you: arrow(...you), cpu: arrow(...cpu) });
    const nine = (you, cpu) => Array.from({ length: 9 }, () => pair([you, 10], [cpu, 10]));

    it('9本の合計が多いほうの勝ち。9本そろうまでは決まらない', () => {
        expect(judge({ shots: nine(9, 8).slice(0, 8) })).toBeNull();
        expect(judge({ shots: nine(9, 8) })).toBe('you');
        expect(judge({ shots: nine(7, 8) })).toBe('cpu');
    });

    it('同点は中心に近いほうの勝ち。同じ近さが5本続くと引き分け', () => {
        const tie = nine(8, 8);
        expect(judge({ shots: tie })).toBeNull();
        expect(judge({ shots: [...tie, pair([9, 12], [9, 11])] })).toBe('cpu');
        const same = pair([9, 12], [9, 12]);
        expect(judge({ shots: [...tie, same, same, same, same] })).toBeNull();
        expect(judge({ shots: [...tie, same, same, same, same, same] })).toBe('draw');
    });

    it('3本ずつ 30m・50m・70m と遠くなり、勝ちの1本は70m', () => {
        expect([0, 2, 3, 5, 6, 8, 9, 13].map(i => distanceOf(i).meters)).toEqual([30, 30, 50, 50, 70, 70, 70, 70]);
    });

    it('4秒より長く引くと、ゆれが大きくなる', () => {
        const state = { level: 'normal', phases: [Math.PI / 2, 0] };
        const size = (t) => Math.abs(swayAt({ ...state, phases: [Math.PI / 2 - t * 0.055, 0] }, t).x);
        expect(size(8 * FPS)).toBeGreaterThan(size(4 * FPS));
    });

    it('終わった回には射れない', () => {
        const state = createGame();
        state.phase = 'over';
        expect(applyCommand(state, { type: 'shoot', x: 180, y: 160, t: 60 })).toBe(false);
    });
});
