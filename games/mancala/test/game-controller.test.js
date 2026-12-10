import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';

afterEach(() => vi.useRealTimers());

const vsCpu = (humanSeat = 0, level = 'normal') => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options: {} };
};
const twoPlayers = () => ({ players: [{ name: '下' }, { name: '上' }], options: {} });
// 続けて打てない手（一番左の穴。4個は1〜4へ入り、ストアには届かない）
const plain = (controller) => ({ type: 'move', pit: controller.getView().moves[0] });
// 人の番になるまで、時間を進める
const untilMine = (controller) => {
    for (let i = 0; i < 40 && !controller.getView().myTurn && !controller.game.isOver(); i++) vi.advanceTimersByTime(1000);
};

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて打ち、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.send(plain(controller))).toBe(true);
        expect(controller.game.current).toBe(1);
        untilMine(controller);
        expect(controller.game.current).toBe(0);
        expect(controller.game.commands.length).toBeGreaterThanOrEqual(2);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('後手を選ぶと、CPU（先手）が先に打つ', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(1));
        expect(controller.getView().you).toBe(1);
        expect(controller.getView().myTurn).toBe(false);
        controller.scheduleCpu();
        untilMine(controller);
        expect(controller.game.commands.every(c => c.playerId === 0)).toBe(true);
        expect(controller.game.commands.length).toBeGreaterThan(0);
        expect(controller.getView().myTurn).toBe(true);
        // まだ自分の手がないので、待ったはできない
        expect(controller.getView().canUndo).toBe(false);
        expect(controller.undo()).toBe(false);
        controller.stop();
    });

    it('人の番でない操作と選べない穴は断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', pit: 7 })).toBe(false);
        expect(controller.send({ type: 'move', pit: 6 })).toBe(false);
        expect(errors).toHaveLength(2);
        expect(controller.game.commands).toHaveLength(0);
        controller.send(plain(controller));
        // CPU の番に人が打とうとしても受け付けない
        expect(controller.send({ type: 'move', pit: 1 })).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の手とそのあとの CPU の手をまとめて戻す', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.getView().canUndo).toBe(false);
        controller.send(plain(controller));
        untilMine(controller);
        const board2 = JSON.stringify(controller.game.board);
        const count2 = controller.game.commands.length;
        controller.send(plain(controller));
        untilMine(controller);
        expect(controller.game.commands.length).toBeGreaterThan(count2 + 1);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(count2);
        expect(JSON.stringify(controller.game.board)).toBe(board2);
        expect(controller.getView().myTurn).toBe(true);
        // さらに戻すと、最初の局面（あなたの最初の手の前）まで戻る
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().canUndo).toBe(false);
        controller.stop();
    });

    it('終わったあとでも待ったで戻せる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0, 'easy'));
        for (let i = 0; i < 200 && !controller.game.isOver(); i++) {
            if (controller.getView().myTurn) controller.send(plain(controller));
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
            if (controller.getView().myTurn) controller.send(plain(controller));
            untilMine(controller);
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
        const seats = [];
        for (let i = 0; i < 6; i++) {
            const view = controller.getView();
            expect(view.you).toBe(controller.game.current);
            expect(view.myTurn).toBe(true);
            seats.push(view.you);
            expect(controller.send(plain(controller))).toBe(true);
            vi.advanceTimersByTime(5000);
        }
        // 打った人の席から見ていて、CPU は動かない（続けて打てる手では、同じ人の番が続く）
        expect(controller.game.commands.map(c => c.playerId)).toEqual(seats);
        expect(new Set(seats).size).toBe(2);
        controller.stop();
    });

    it('待ったは1手ずつ戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        controller.send(plain(controller));
        controller.send(plain(controller));
        const board1 = JSON.stringify(controller.game.board);
        controller.send(plain(controller));
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(board1);
        expect(controller.game.current).toBe(0);
        controller.stop();
    });

    it('続けて打てる手では、同じ人の番のまま', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.send({ type: 'move', pit: 2 })).toBe(true);
        expect(controller.game.current).toBe(0);
        expect(controller.getView().you).toBe(0);
        controller.stop();
    });
});
