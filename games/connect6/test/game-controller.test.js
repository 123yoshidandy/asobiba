import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { FIRST } from '../public/js/rules.js';
import { firstEmpties } from './helpers.js';

afterEach(() => vi.useRealTimers());

const vsCpu = (humanSeat = 0, level = 'easy', options = {}) => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options };
};
const twoPlayers = (options = {}) => ({ players: [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }], options });
// 今の手番の、最初の合法な操作（盤の左上から空きマス）
const first = (controller) => {
    const view = controller.getView();
    return { type: 'place', sqs: firstEmpties(view.board, view.need) };
};

describe('CPU 戦のコントローラー', () => {
    it('pause（遊び方を開いている）の間は CPU が打たず、resume で再開する', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        controller.send(first(controller));
        controller.pause();
        vi.advanceTimersByTime(10000);
        expect(controller.game.commands).toHaveLength(1);
        controller.resume();
        vi.advanceTimersByTime(10000);
        expect(controller.game.commands).toHaveLength(2);
        controller.stop();
    });

    it('CPU は間を置いて置き、人の番で止まる（最初の1個から）', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.send(first(controller))).toBe(true);
        expect(controller.game.current).toBe(1);
        vi.advanceTimersByTime(10000);
        expect(controller.game.current).toBe(0);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().need).toBe(2);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('白を選ぶと、CPU（黒）が先に置く', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(1));
        expect(controller.getView().you).toBe(1);
        expect(controller.getView().myTurn).toBe(false);
        controller.scheduleCpu();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0]);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.getView().canUndo).toBe(false);
        expect(controller.undo()).toBe(false);
        controller.stop();
    });

    it('盤の広さ（options.size）は、そのまま対局に使われる', () => {
        const controller = new LocalGameController(vsCpu(0, 'normal', { size: 19 }));
        expect(controller.getView().size).toBe(19);
        expect(controller.getView().board).toHaveLength(361);
        controller.stop();
    });

    it('人の番でない操作と通らない手は断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'place', sqs: [1, 2] })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        controller.send(first(controller));
        // CPU の番に人が操作しようとしても受け付けない
        expect(controller.send({ type: 'place', sqs: [100, 101] })).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の手とそのあとの CPU の手をまとめて戻す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.getView().canUndo).toBe(false);
        controller.send(first(controller));
        vi.advanceTimersByTime(5000);
        const board2 = JSON.stringify(controller.game.board);
        controller.send(first(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(4);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board2);
        expect(controller.getView().myTurn).toBe(true);
        controller.send(first(controller));
        controller.undo();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().canUndo).toBe(false);
        controller.stop();
    });

    it('終わったあとでも待ったで戻せる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0, 'easy'));
        for (let i = 0; i < 400 && !controller.game.isOver(); i++) {
            if (controller.getView().myTurn) controller.send(first(controller));
            vi.advanceTimersByTime(1000);
        }
        expect(controller.game.isOver()).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.isOver()).toBe(false);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('保存した記録から、同じ状態で再開できる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        for (let i = 0; i < 4; i++) {
            controller.send(first(controller));
            vi.advanceTimersByTime(5000);
        }
        controller.stop();
        const saved = JSON.parse(JSON.stringify(controller.game.persist()));
        const resumed = new LocalGameController(saved);
        expect(JSON.stringify(resumed.getView())).toBe(JSON.stringify(controller.getView()));
        resumed.stop();
    });
});

describe('2人で1台を使う対戦', () => {
    it('手番の人の席から見て、交互に操作できる。CPU は動かない', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(twoPlayers());
        for (let i = 0; i < 6; i++) {
            const view = controller.getView();
            expect(view.you).toBe(controller.game.current);
            expect(view.myTurn).toBe(true);
            expect(controller.send(first(controller))).toBe(true);
            vi.advanceTimersByTime(5000);
        }
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0, 1, 0, 1, 0, 1]);
        controller.stop();
    });

    it('待ったは1手（2個）ずつ戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        controller.send(first(controller));
        controller.send(first(controller));
        const board1 = JSON.stringify(controller.game.board);
        controller.send(first(controller));
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board1);
        expect(controller.game.current).toBe(0);
        controller.stop();
    });

    it('黒の席が先に置く', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.game.seatSide(controller.game.current)).toBe(FIRST);
        controller.stop();
    });
});
