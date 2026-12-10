import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

afterEach(() => vi.useRealTimers());

const vsCpu = (humanSeat = 0, level = 'normal') => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options: {} };
};
const twoPlayers = (options = {}) => ({ players: [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }], options });
const firstMove = (controller) => ({ type: 'place', sq: controller.getView().moves[0] });

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて打ち、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.send(firstMove(controller))).toBe(true);
        expect(controller.game.current).toBe(1);
        vi.advanceTimersByTime(10000);
        expect(controller.game.current).toBe(0);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('青（後手）を選ぶと、CPU（赤）が先に打つ', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(1));
        expect(controller.getView().you).toBe(1);
        expect(controller.getView().myTurn).toBe(false);
        controller.scheduleCpu();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0]);
        expect(controller.getView().myTurn).toBe(true);
        // まだ自分の手がないので、待ったはできない
        expect(controller.getView().canUndo).toBe(false);
        expect(controller.undo()).toBe(false);
        controller.stop();
    });

    it('人の番でない操作と置けないマスは断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'place', sq: 999 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        controller.send(firstMove(controller));
        // CPU の番に人が打とうとしても受け付けない
        expect(controller.send({ type: 'place', sq: controller.game.moves()[0] })).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の手とそのあとの CPU の手をまとめて戻す', () => {
        vi.useFakeTimers();
        const updates = [];
        const controller = new LocalGameController(vsCpu(0), { onUpdate: () => updates.push(1) });
        expect(controller.getView().canUndo).toBe(false);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        const board2 = JSON.stringify(controller.game.board);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(4);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board2);
        expect(controller.getView().myTurn).toBe(true);
        // CPU の番の途中（考える前）に戻しても、CPU は打たない
        controller.send(firstMove(controller));
        controller.undo();
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().canUndo).toBe(false);
        expect(updates.length).toBeGreaterThan(0);
        controller.stop();
    });

    it('終わったあとでも待ったで戻せる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0, 'easy'));
        for (let i = 0; i < 80 && !controller.game.isOver(); i++) {
            if (controller.getView().myTurn) controller.send(firstMove(controller));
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
        for (let i = 0; i < 5; i++) {
            controller.send(firstMove(controller));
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
    it('手番の人の席から見て、交互に打てる。CPU は動かない', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(twoPlayers());
        for (let i = 0; i < 6; i++) {
            const view = controller.getView();
            expect(view.you).toBe(controller.game.current);
            expect(view.myTurn).toBe(true);
            expect(controller.send(firstMove(controller))).toBe(true);
            vi.advanceTimersByTime(5000);
        }
        expect(controller.game.commands.map(c => c.playerId)).toEqual([0, 1, 0, 1, 0, 1]);
        controller.stop();
    });

    it('待ったは1手ずつ戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        controller.send(firstMove(controller));
        controller.send(firstMove(controller));
        const board1 = JSON.stringify(controller.game.board);
        controller.send(firstMove(controller));
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board1);
        expect(controller.game.current).toBe(0);
        controller.stop();
    });
});

describe('スワップのルールがある対戦', () => {
    it('人が先手：CPU が後手で、1手目のあとにスワップするかどうかを決める（真ん中ならスワップ）', () => {
        vi.useFakeTimers();
        const setup = vsCpu(0, 'normal');
        setup.options = { swap: true };
        const controller = new LocalGameController(setup);
        // 真ん中に1手目（CPU の強さが ふつう 以上なら、スワップされる）
        expect(controller.send({ type: 'place', sq: 5 * 11 + 5 })).toBe(true);
        vi.advanceTimersByTime(5000);
        expect(controller.game.swapped).toBe(true);
        expect(controller.game.commands.map(c => c.command.type)).toEqual(['place', 'swap']);
        // 色が入れ替わって、次は人（青）の番
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.getView().you).toBe(0);
        expect(controller.game.seatColor(0)).toBe(2);
        // 待ったは、人の手（1手目）まで戻す。スワップも戻る
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.game.swapped).toBe(false);
        controller.stop();
    });

    it('人が後手：CPU の1手目のあとに、人がスワップできる。ヒントはスワップか置く手を出す', () => {
        vi.useFakeTimers();
        const setup = vsCpu(1, 'normal');
        setup.options = { swap: true };
        const controller = new LocalGameController(setup);
        controller.scheduleCpu();
        vi.advanceTimersByTime(5000);
        const view = controller.getView();
        expect(view.myTurn).toBe(true);
        expect(view.canSwap).toBe(true);
        expect(['swap', 'place']).toContain(controller.hint().type);
        expect(controller.send({ type: 'swap' })).toBe(true);
        expect(controller.game.redSeat).toBe(1);
        vi.advanceTimersByTime(5000);
        // 色が入れ替わったので、CPU（元の赤）が青で次を打った
        expect(controller.game.commands.map(c => c.command.type)).toEqual(['place', 'swap', 'place']);
        controller.stop();
    });

    it('2人で1台：後手の番でスワップできる。保存した記録から再開してもスワップが残る', () => {
        const controller = new LocalGameController(twoPlayers({ swap: true }));
        controller.send(firstMove(controller));
        expect(controller.getView().canSwap).toBe(true);
        expect(controller.send({ type: 'swap' })).toBe(true);
        const saved = JSON.parse(JSON.stringify(controller.game.persist()));
        const resumed = new LocalGameController(saved);
        expect(resumed.game.swapped).toBe(true);
        expect(JSON.stringify(resumed.getView())).toBe(JSON.stringify(controller.getView()));
        // 待ったでスワップだけ戻せる
        expect(controller.undo()).toBe(true);
        expect(controller.game.swapped).toBe(false);
        expect(controller.getView().canSwap).toBe(true);
        controller.stop();
        resumed.stop();
    });
});
