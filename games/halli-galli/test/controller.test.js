import { describe, it, expect, beforeEach, vi } from 'vitest';
import LocalGameController, { ReplayController, READY_COUNT, READY_STEP_MS } from '../public/js/game-controller.js';
import Game from '../public/js/game.js';
import { snapshot } from './helpers.js';

// localStorage の代わり
beforeEach(() => {
    const data = new Map();
    globalThis.localStorage = {
        getItem: key => (data.has(key) ? data.get(key) : null),
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: key => data.delete(key)
    };
});

const setup = {
    mode: 'cpu',
    players: [{ name: 'あなた' }, { name: 'C1', isCPU: true }, { name: 'C2', isCPU: true }],
    level: 'strong', speed: 'fast', seed: 21
};

describe('ローカルのコントローラー', () => {
    it('時計が進むと、人が何もしなくても自動でめくり、CPU が鳴らす。止めている間は時計も止まる', () => {
        let now = 1000;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        expect(c.now()).toBe(0);
        c.pause();
        now += 60000;
        c.tick();
        expect(c.game.commands).toHaveLength(0);
        expect(c.send({ type: 'ring' })).toBe(false);
        c.resume();
        expect(c.now()).toBe(0);
        now += 30000;
        c.tick();
        expect(c.game.commands.length).toBeGreaterThan(10);
        expect(c.game.commands.some(cmd => cmd.type === 'ring')).toBe(true);
    });

    it('数えている間は時計が進まず、何度数え直しても一度だけ動き出す', () => {
        vi.useFakeTimers();
        try {
            let now = 0;
            const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
            const steps = [];
            c.countIn(left => steps.push(left));
            now += READY_STEP_MS;
            vi.advanceTimersByTime(READY_STEP_MS);
            c.countIn(left => steps.push(left)); // 数え直し
            c.pause();                           // 別の窓を開く
            now += 10000;
            vi.advanceTimersByTime(10000);
            c.tick();
            expect(c.paused).toBe(true);
            expect(c.now()).toBe(0);
            steps.length = 0;
            c.countIn(left => steps.push(left));
            now += READY_COUNT * READY_STEP_MS;
            vi.advanceTimersByTime(READY_COUNT * READY_STEP_MS);
            expect(steps).toEqual([3, 2, 1, 0]);
            expect(c.paused).toBe(false);
            expect(c.now()).toBe(0);
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('人の席があっても、同じ速さで自動でめくる。手でめくる操作は受けない', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        expect(c.send({ type: 'flip' })).toBe(false);
        now = 2500;
        c.tick();
        // 速さ「はやい」は 1 秒おき：1 秒・2 秒にめくる（時刻はちょうどその時刻）
        expect(c.game.commands.filter(cmd => cmd.type === 'flip').slice(0, 2).map(cmd => cmd.t)).toEqual([1000, 2000]);
    });

    it('人のベルの前に、その時刻までに来たことを先に起こし、時刻は今の時計で付ける', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        now = 5000;
        const before = c.game.commands.length;
        expect(c.send({ type: 'ring' })).toBe(true); // 5つでなければお手つきだが、受け付けて記録する
        expect(c.game.commands.length).toBeGreaterThan(before + 1);
        expect(c.game.commands.at(-1)).toMatchObject({ seat: 0, type: 'ring', t: 5000 });
    });

    it('途中経過（記録と経過時間）を保存し、「続きから」で同じ局面と時刻に戻る', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        now = 12345;
        c.tick();
        c.stop();
        const saved = LocalGameController.loadSaved();
        expect(saved.elapsed).toBe(12345);
        const back = new LocalGameController(saved, {}, { clock: () => 99999, autoStart: false });
        expect(snapshot(back.game)).toBe(snapshot(c.game));
        expect(back.now()).toBe(12345);
    });

    it('終わったら保存を消す', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        while (!c.game.isOver) {
            now += 1000;
            c.tick();
        }
        expect(LocalGameController.loadSaved()).toBe(null);
    });
});

describe('記録からの再現', () => {
    it('リプレイは、記録の時刻どおりに同じ展開をたどり、最後に同じ局面になる', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        while (!c.game.isOver) {
            now += 200;
            c.tick();
            if (now % 2000 === 0 && !c.game.isOver) c.send({ type: 'ring', version: c.game.tableVersion });
        }
        const record = c.record();
        let clock = 0;
        const updates = [];
        const r = new ReplayController(record, { onUpdate: () => updates.push(r.game.commands.length) }, { clock: () => clock, speed: 4, autoStart: false });
        const firstT = record.commands[0].t;
        clock = (firstT - 1) / 4;
        r.tick();
        expect(r.game.commands).toHaveLength(0);
        clock = firstT / 4;
        r.tick();
        expect(r.game.commands.length).toBeGreaterThanOrEqual(1);
        clock = 1e9;
        r.tick();
        expect(r.finished).toBe(true);
        expect(snapshot(r.game)).toBe(snapshot(c.game));
        expect(r.game.result).toEqual(c.game.result);
        expect(updates.length).toBeGreaterThan(0);
        const options = { seed: record.seed, mode: record.mode, level: record.level, speed: record.speed };
        expect(Game.replay(record.players, options, record.commands).result).toEqual(c.game.result);
    });
});
