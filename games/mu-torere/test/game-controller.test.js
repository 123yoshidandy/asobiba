import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { ptOf, initialBoard } from '../public/js/rules.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const vsCpu = (humanSeat = 0, level = 'normal') => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options: {} };
};
const twoPlayers = () => ({ players: [{ name: '白' }, { name: '黒' }], options: {} });
const firstMove = (controller) => ({ type: 'move', ...controller.getView().legal.moves[0] });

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

    it('後手を選ぶと、CPU（白）が先に打つ', () => {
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

    it('通らない操作は断り、onError で知らせる。CPU の番に人が打とうとしても受け付けない', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        // 2 は両隣が味方なので、中央へ入れない
        expect(controller.send({ type: 'move', from: ptOf('2'), to: ptOf('中') })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        controller.send(firstMove(controller));
        expect(controller.send(firstMove(controller))).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の番とそのあとの CPU の番をまとめて戻す', () => {
        vi.useFakeTimers();
        const updates = [];
        const controller = new LocalGameController(vsCpu(0), { onUpdate: () => updates.push(1) });
        expect(controller.getView().canUndo).toBe(false);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.game.board).toEqual(initialBoard());
        controller.stop();
    });

    it('ヒントは人の番だけ。打たず、記録にも入れない', () => {
        const controller = new LocalGameController(vsCpu(0));
        const hint = controller.hint();
        expect(hint.type).toBe('move');
        expect(controller.game.commands).toHaveLength(0);
        controller.send(firstMove(controller));
        expect(controller.hint()).toBeNull();
        controller.stop();
    });
});

describe('2人で1台', () => {
    it('手番の人の席のビューを返す。待ったは、直前の1操作（1番）を戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.getView().you).toBe(0);
        expect(controller.send({ type: 'move', from: ptOf('4'), to: ptOf('中') })).toBe(true);
        expect(controller.getView().you).toBe(1);
        expect(controller.game.commands).toHaveLength(1);
        expect(controller.undoLength()).toBe(0);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().you).toBe(0);
        controller.stop();
    });

    it('2手打ってから戻すと、1手だけ戻る', () => {
        const controller = new LocalGameController(twoPlayers());
        controller.send({ type: 'move', from: ptOf('4'), to: ptOf('中') });
        controller.send({ type: 'move', from: ptOf('5'), to: ptOf('4') });
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(1);
        expect(controller.getView().you).toBe(1);
        controller.stop();
    });
});

describe('続きから', () => {
    it('操作のたびに保存し、決着したら消す。保存から同じ局面に戻る', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (k) => store.get(k) ?? null,
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        });
        const controller = new LocalGameController(twoPlayers());
        controller.send({ type: 'move', from: ptOf('4'), to: ptOf('中') });
        controller.send({ type: 'move', from: ptOf('5'), to: ptOf('4') });
        expect([...store.keys()]).toEqual(['mu-torere.save']);
        const saved = loadSavedGame();
        expect(saved.commands).toHaveLength(2);
        const back = new LocalGameController(saved);
        expect(back.game.board).toEqual(controller.game.board);
        expect(back.game.current).toBe(controller.game.current);
        controller.stop();
        back.stop();
    });

    it('保存が壊れていても、始められる', () => {
        vi.stubGlobal('localStorage', { getItem: () => '{"players":1}', setItem: () => {}, removeItem: () => {} });
        expect(loadSavedGame()).toBeNull();
    });
});
