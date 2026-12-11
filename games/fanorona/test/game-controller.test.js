import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { WHITE } from '../public/js/rules.js';

afterEach(() => vi.useRealTimers());

const vsCpu = (humanSeat = 0, level = 'normal', options = {}) => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options };
};
const twoPlayers = (options = {}) => ({ players: [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }], options });
const first = (controller) => {
    const m = controller.getView().moves[0];
    return { type: 'move', from: m.from, to: m.to, kind: m.kind };
};
// 人が、番が終わるまで続けて動かす（連続して取れるときは止める）
const humanTurn = (controller) => {
    const seat = controller.game.current;
    expect(controller.send(first(controller))).toBe(true);
    while (controller.game.current === seat && controller.game.canStop()) controller.send({ type: 'stop' });
};

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて動かし、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        humanTurn(controller);
        expect(controller.game.current).toBe(1);
        vi.advanceTimersByTime(20000);
        expect(controller.game.current).toBe(0);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('黒（後手）を選ぶと、CPU（白）が先に動かす', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(1));
        expect(controller.getView().you).toBe(1);
        expect(controller.getView().myTurn).toBe(false);
        controller.scheduleCpu();
        vi.advanceTimersByTime(20000);
        expect(controller.game.commands[0].playerId).toBe(0);
        expect(controller.getView().myTurn).toBe(true);
        // まだ自分の手がないので、待ったはできない
        expect(controller.getView().canUndo).toBe(false);
        expect(controller.undo()).toBe(false);
        controller.stop();
    });

    it('人の番でない操作と動かせない手は断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', from: 99, to: 98 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        humanTurn(controller);
        // CPU の番に人が動かそうとしても受け付けない
        expect(controller.send({ type: 'stop' })).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の番（連続して取った操作ぜんぶ）とそのあとの CPU の番をまとめて戻す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.getView().canUndo).toBe(false);
        humanTurn(controller);
        vi.advanceTimersByTime(20000);
        const board2 = JSON.stringify(controller.game.board);
        const len2 = controller.game.commands.length;
        humanTurn(controller);
        vi.advanceTimersByTime(20000);
        expect(controller.game.commands.length).toBeGreaterThan(len2);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(len2);
        expect(JSON.stringify(controller.game.board)).toBe(board2);
        expect(controller.getView().myTurn).toBe(true);
        // もう1度戻すと、最初に戻る
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().canUndo).toBe(false);
        controller.stop();
    });

    it('保存した記録から、同じ状態で再開できる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        for (let i = 0; i < 4; i++) {
            humanTurn(controller);
            vi.advanceTimersByTime(20000);
        }
        controller.stop();
        const saved = JSON.parse(JSON.stringify(controller.game.persist()));
        const resumed = new LocalGameController(saved);
        expect(JSON.stringify(resumed.getView())).toBe(JSON.stringify(controller.getView()));
        resumed.stop();
    });
});

describe('2人で1台を使う対戦', () => {
    it('手番の人の席から見て、交互に動かせる。CPU は動かない', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(twoPlayers());
        for (let i = 0; i < 6; i++) {
            const view = controller.getView();
            expect(view.you).toBe(controller.game.current);
            expect(view.myTurn).toBe(true);
            humanTurn(controller);
            vi.advanceTimersByTime(5000);
        }
        expect(controller.game.ply).toBe(6);
        controller.stop();
    });

    it('待ったは1番ずつ戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        humanTurn(controller);
        humanTurn(controller);
        const board1 = JSON.stringify(controller.game.board);
        const ply = controller.game.ply;
        humanTurn(controller);
        expect(controller.undo()).toBe(true);
        expect(controller.game.ply).toBe(ply);
        expect(JSON.stringify(controller.game.board)).toBe(board1);
        controller.stop();
    });

    it('先手の席が白', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.game.seatSide(controller.game.current)).toBe(WHITE);
        controller.stop();
    });
});
