import { describe, it, expect } from 'vitest';
import LocalGameController, { ReplayController } from '../public/js/game-controller.js';
import { START_MS } from '../public/js/game.js';
import { snapshot } from './helpers.js';

const setup = {
    mode: 'cpu',
    players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
    level: 'strong', seed: 21
};

describe('ローカルのコントローラー', () => {
    it('時計が進むと、めくり直しと CPU の手が起きる。止めている間は時計も止まる', () => {
        let now = 1000;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        expect(c.now()).toBe(0);
        c.pause();
        now += 60000;
        c.tick();
        expect(c.game.commands).toHaveLength(0);
        expect(c.send({ type: 'flip' })).toBe(false);
        c.resume();
        expect(c.now()).toBe(0);
        now += START_MS;
        c.tick();
        expect(c.game.flips).toBe(1);
        for (let i = 0; i < 400 && !c.game.commands.some(cmd => cmd.seat === 1 && cmd.type === 'play'); i++) {
            now += 100;
            c.tick();
        }
        expect(c.game.commands.some(cmd => cmd.seat === 1 && cmd.type === 'play')).toBe(true);
    });

    it('人の操作は今の時計の時刻で記録する。断られたら onError', () => {
        let now = 0;
        const errors = [];
        const c = new LocalGameController(setup, { onError: message => errors.push(message) }, { clock: () => now, autoStart: false });
        now = START_MS;
        expect(c.send({ type: 'play', slot: 9, pile: 0 })).toBe(false);
        expect(errors).toHaveLength(1);
        expect(c.game.commands[0]).toMatchObject({ type: 'flip', t: START_MS });
    });

    it('記録を返し、リプレイは同じ展開を時刻どおりに見せる', () => {
        let now = 0;
        const c = new LocalGameController(setup, {}, { clock: () => now, autoStart: false });
        for (let i = 0; i < 4000 && !c.game.isOver; i++) {
            now += 100;
            c.tick();
        }
        expect(c.game.isOver).toBe(true);
        const record = c.record();
        let replayNow = 0;
        const replay = new ReplayController(record, {}, { clock: () => replayNow, speed: 4, autoStart: false });
        replay.tick();
        expect(replay.finished).toBe(false);
        replayNow += c.game.lastT;
        replay.tick();
        expect(replay.finished).toBe(true);
        expect(snapshot(replay.game)).toBe(snapshot(c.game));
    });
});
