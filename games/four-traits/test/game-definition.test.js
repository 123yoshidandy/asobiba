import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, random: createRandom(5) });

    it('操作を受け付け、記録から同じ状態を再現する（余計な項目は記録しない）', () => {
        const game = create();
        const ctx = ctxFor(game, 0, { type: 'give', piece: 3, extra: 'x' });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBeNull();
        expect(game.commands[0].command).toEqual({ type: 'give', piece: 3 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [null, 'give', { type: 'undo' }, { type: 'give', piece: 16 }, { type: 'give', piece: 'a' }, { type: 'place', to: 0 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('2×2 の設定は部屋で選ぶ。知らない値と、設定のない部屋は「なし」', () => {
        expect(definition.settings.defaults().square).toBe('off');
        expect(definition.settings.validate({ square: 'on' }, { square: 'off', level: 'normal' }).square).toBe('on');
        expect(definition.settings.validate({ square: 1 }, {}).square).toBe('off');
        expect(create({ square: 'on' }).square).toBe(true);
        expect(create().square).toBe(false);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; p.cpuLevel = 'normal'; });
        for (let steps = 0; !definition.isOver(game) && steps < 40; steps++) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
    });
});
