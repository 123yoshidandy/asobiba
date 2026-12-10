import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

afterEach(() => vi.useRealTimers());

const cpus = (n, level = 'normal') => Array.from({ length: n - 1 }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true, cpuLevel: level }));
const vsCpu = (count = 2, level = 'normal') => ({ players: [{ name: 'あなた' }, ...cpus(count, level)], options: {} });
const hotseat = (count = 3) => ({ players: Array.from({ length: count }, (_, i) => ({ name: `プレイヤー${i + 1}` })), options: {} });
const firstMove = (controller) => ({ type: 'move', path: controller.game.moves()[0].path });

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて動かし、人の番で止まる（3人戦では2人の CPU が続けて動く）', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(3));
        expect(controller.send(firstMove(controller))).toBe(true);
        expect(controller.game.current).toBe(1);
        vi.advanceTimersByTime(20000);
        expect(controller.game.current).toBe(0);
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0, 1, 2]);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.getView().orient).toBe(0);
        controller.stop();
    });

    it('人の番でない操作と動かせない手は断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(2), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', path: [0, 1] })).toBe(false);
        expect(errors).toHaveLength(1);
        controller.send(firstMove(controller));
        // CPU の番に人が動かそうとしても受け付けない
        expect(controller.send({ type: 'move', path: controller.game.moves(1)[0].path })).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の手とそのあとの CPU の手をまとめて戻す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(2));
        expect(controller.getView().canUndo).toBe(false);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        const board2 = JSON.stringify(controller.game.board);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(4);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board2);
        expect(controller.getView().myTurn).toBe(true);
        // CPU の番の途中に戻しても、CPU は動かさない
        controller.send(firstMove(controller));
        controller.undo();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.undo()).toBe(true);
        expect(controller.getView().canUndo).toBe(false);
        controller.stop();
    });

    it('保存した記録から、同じ状態で再開できる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(4));
        for (let i = 0; i < 4; i++) {
            controller.send(firstMove(controller));
            vi.advanceTimersByTime(20000);
        }
        controller.stop();
        const saved = JSON.parse(JSON.stringify(controller.game.persist()));
        const resumed = new LocalGameController(saved);
        expect(JSON.stringify(resumed.getView())).toBe(JSON.stringify(controller.getView()));
        resumed.stop();
    });
});

describe('みんなで1台を使う対戦', () => {
    it('手番の人の席から動かせる。盤は、いつも席0の陣を下にして見せる。CPU は動かない', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(hotseat(3));
        for (let i = 0; i < 6; i++) {
            const view = controller.getView();
            expect(view.you).toBe(controller.game.current);
            expect(view.myTurn).toBe(true);
            expect(view.orient).toBe(0);
            expect(controller.send(firstMove(controller))).toBe(true);
            vi.advanceTimersByTime(5000);
        }
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0, 1, 2, 0, 1, 2]);
        controller.stop();
    });

    it('待ったは1手ずつ戻す', () => {
        const controller = new LocalGameController(hotseat(2));
        controller.send(firstMove(controller));
        controller.send(firstMove(controller));
        const board1 = JSON.stringify(controller.game.board);
        controller.send(firstMove(controller));
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board1);
        controller.stop();
    });
});
