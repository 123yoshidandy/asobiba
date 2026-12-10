import { describe, it, expect, vi, afterEach } from 'vitest';
import LocalGameController, { loadSavedGame, clearSavedGame } from '../public/js/game-controller.js';
import { CENTER } from '../public/js/rules.js';

afterEach(() => vi.useRealTimers());

const vsCpu = (humanSeat = 0, level = 'normal', options = {}) => {
    const players = [{ name: 'あなた' }, { name: 'CPU', isCPU: true, cpuLevel: level }];
    if (humanSeat === 1) players.reverse();
    return { players, options };
};
const twoPlayers = (options = {}) => ({ players: [{ name: 'プレイヤー1' }, { name: 'プレイヤー2' }], options });
const firstMove = (controller) => ({ type: 'place', sq: controller.getView().moves[0] });

describe('CPU 戦のコントローラー', () => {
    it('CPU は間を置いて打ち、人の番で止まる', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController(vsCpu(0));
        expect(controller.send({ type: 'place', sq: CENTER })).toBe(true);
        expect(controller.game.current).toBe(1);
        vi.advanceTimersByTime(10000);
        expect(controller.game.current).toBe(0);
        expect(controller.game.commands).toHaveLength(2);
        expect(controller.getView().myTurn).toBe(true);
        controller.stop();
    });

    it('白（後手）を選ぶと、CPU（黒）が先に打つ', () => {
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
        const controller = new LocalGameController(vsCpu(0));
        controller.send({ type: 'place', sq: CENTER });
        vi.advanceTimersByTime(5000);
        const afterOne = JSON.stringify(controller.game.board);
        controller.send(firstMove(controller));
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(4);
        expect(controller.getView().canUndo).toBe(true);
        expect(controller.undo()).toBe(true);
        vi.advanceTimersByTime(5000);
        expect(controller.game.commands).toHaveLength(2);
        expect(JSON.stringify(controller.game.board)).toBe(afterOne);
        controller.stop();
    });
});

describe('2人で1台', () => {
    it('手番の人の席から見えて、待ったは1手ずつ戻る', () => {
        const controller = new LocalGameController(twoPlayers());
        expect(controller.twoPlayers).toBe(true);
        expect(controller.getView().you).toBe(0);
        controller.send({ type: 'place', sq: CENTER });
        expect(controller.getView().you).toBe(1);
        expect(controller.getView().myTurn).toBe(true);
        expect(controller.hint()).toBeTruthy();
        expect(controller.undo()).toBe(true);
        expect(controller.game.commands).toHaveLength(0);
        controller.stop();
    });

    it('制限ルールは、2人で1台でも守られる', () => {
        const controller = new LocalGameController(twoPlayers({ restrict: 'tournament' }));
        expect(controller.getView().moves).toEqual([CENTER]);
        expect(controller.send({ type: 'place', sq: 0 })).toBe(false);
        controller.stop();
    });
});

describe('保存と続きから', () => {
    it('打つたびに記録を保存し、続きから再現できる。決着したら消す', () => {
        const store = new Map();
        vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
        try {
            clearSavedGame();
            expect(loadSavedGame()).toBeNull();
            const controller = new LocalGameController(twoPlayers({ restrict: 'tournament' }));
            controller.send({ type: 'place', sq: CENTER });
            const saved = loadSavedGame();
            expect(saved.commands).toHaveLength(1);
            expect(saved.options.restrict).toBe('tournament');
            const again = new LocalGameController(saved);
            expect(again.game.board).toEqual(controller.game.board);
            controller.stop();
            again.stop();
            store.set('pente.save', '{"players":[1],"commands":[]}');
            expect(loadSavedGame()).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
