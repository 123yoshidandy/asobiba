import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { canUndoNow, recentMoves, retireMessage, tapReason, tieNote } from '../public/js/game-view.js';

afterEach(() => vi.useRealTimers());

const setup = (startPlayer) => ({
    players: [{ name: 'あなた' }, { name: 'A', isCPU: true, cpuLevel: 'normal' }, { name: 'B', isCPU: true, cpuLevel: 'easy' }],
    options: { seed: 3, startPlayer }
});

describe('ローカル対戦のコントローラー', () => {
    it('CPU の番は間を置いて進め、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(setup(1));
        controller.scheduleCpu();
        vi.advanceTimersByTime(30000);
        expect(controller.game.commands.length).toBe(2); // CPU 2人が置いた
        expect(controller.game.actors()).toEqual([0]);
        controller.stop();
    });

    it('人の操作を受け、断った操作は伝える', () => {
        vi.useFakeTimers();
        const errors = [];
        const controller = new LocalGameController(setup(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'place', cell: controller.game.fish.indexOf(3) })).toBe(false);
        expect(errors.length).toBe(1);
        expect(controller.send({ type: 'place', cell: controller.game.placeable()[0] })).toBe(true);
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands.length).toBe(3);
        controller.stop();
    });
});

describe('画面の「待った」', () => {
    it('終局のあとは押せない', () => {
        expect(canUndoNow({ canUndo: true, phase: 'move' })).toBe(true);
        expect(canUndoNow({ canUndo: true, phase: 'end' })).toBe(false);
        expect(canUndoNow({ canUndo: false, phase: 'move' })).toBe(false);
    });
});

describe('画面に出す手と理由', () => {
    it('直前のほかの人の手は、自分の手より後だけ', () => {
        const events = [0, 1, 2].map(seat => ({ type: 'move', seat }));
        expect(recentMoves(events, 0, 3).map(e => e.seat)).toEqual([1, 2]);
        expect(recentMoves(events, 2, 3)).toEqual([]);
    });

    it('抜けた知らせは1つの文にまとめる', () => {
        const events = [{ type: 'retire', seat: 0, cells: [1] }, { type: 'retire', seat: 1, cells: [2, 3] }];
        expect(retireMessage(events, [{ name: 'A' }, { name: 'B' }], 0)).toBe('あなたとBのペンギンは、もう動けません（足もとの氷3枚を取りました）');
        expect(retireMessage([], [], 0)).toBe('');
    });

    it('押せない理由', () => {
        const view = { phase: 'move', you: 0, answering: [0], fish: [1, 1, 0], penguins: [{ owner: 0, cell: 0 }, { owner: 1, cell: 1 }], moves: {}, placeable: [] };
        expect(tapReason(view, 0, null)).toContain('動けません');
        expect(tapReason(view, 1, null)).toContain('相手のペンギン');
        expect(tapReason({ ...view, answering: [1] }, 0, null)).toBe('相手の番です');
        expect(tapReason({ ...view, phase: 'place' }, 2, null)).toContain('穴');
    });

    it('魚が並んだときは決め手を出す', () => {
        expect(tieNote([{ name: 'A', fish: 9, tiles: 5 }, { name: 'B', fish: 9, tiles: 4 }], [0])).toContain('氷の枚数が多いA');
        expect(tieNote([{ name: 'A', fish: 9, tiles: 5 }, { name: 'B', fish: 8, tiles: 4 }], [0])).toBe('');
    });
});
