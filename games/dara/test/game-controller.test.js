import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { ptOf } from '../public/js/rules.js';
import { setPosition } from './helpers.js';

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
const firstPlace = (controller) => ({ type: 'place', pt: controller.getView().legal.place[0].pt });

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて打ち、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.send(firstPlace(controller))).toBe(true);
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

    it('人の番でない操作と置けない点は断り、onError で知らせる', () => {
        const errors = [];
        const controller = new LocalGameController(vsCpu(0), { onError: (m) => errors.push(m) });
        expect(controller.send({ type: 'move', from: 0, to: 1 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(controller.game.commands).toHaveLength(0);
        controller.send(firstPlace(controller));
        // CPU の番に人が打とうとしても受け付けない
        expect(controller.send(firstPlace(controller))).toBe(false);
        controller.stop();
    });

    it('待ったで、自分の直前の番とそのあとの CPU の番をまとめて戻す', () => {
        vi.useFakeTimers();
        const updates = [];
        const controller = new LocalGameController(vsCpu(0), { onUpdate: () => updates.push(1) });
        expect(controller.getView().canUndo).toBe(false);
        controller.send(firstPlace(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.game.hand).toEqual([12, 12]);
        controller.stop();
    });

    it('ヒントは人の番だけ。打たず、記録にも入れない', () => {
        const controller = new LocalGameController(vsCpu(0));
        const hint = controller.hint();
        expect(hint.type).toBe('place');
        expect(controller.game.commands).toHaveLength(0);
        controller.send(firstPlace(controller));
        expect(controller.hint()).toBeNull();
        controller.stop();
    });
});

describe('2人で1台', () => {
    it('手番の人の席のビューを返す。待ったは、駒を取る番（動かす・取るの2操作）を、まとめて戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.getView().you).toBe(0);
        // 動かす段階の局面を直接つくる（置く段階では取れないので）
        setPosition(controller.game, { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, b1: 2 });
        expect(controller.send({ type: 'move', from: ptOf('d4'), to: ptOf('d3') })).toBe(true);
        expect(controller.getView().step).toBe('remove');
        expect(controller.getView().you).toBe(0); // 取る段階も同じ人の番
        controller.send({ type: 'remove', pt: ptOf('f3') });
        expect(controller.getView().you).toBe(1);
        expect(controller.game.commands).toHaveLength(2);
        // 直前の番（白の「動かす」と「取る」の2操作）を、まとめて戻す
        expect(controller.undoLength()).toBe(0);
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        expect(controller.getView().you).toBe(0);
        controller.stop();
    });

    it('置く段階の待ったは、1操作ずつ戻す', () => {
        const controller = new LocalGameController(twoPlayers());
        ['a5', 'f1', 'b5'].forEach(name => controller.send({ type: 'place', pt: ptOf(name) }));
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().you).toBe(0);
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
        controller.send({ type: 'place', pt: ptOf('a5') });
        controller.send({ type: 'place', pt: ptOf('d1') });
        expect([...store.keys()]).toEqual(['dara.save']);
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
