import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { MIN_POWER } from '../public/js/game.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings, n = 3) => definition.create({
        players: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 })),
        random: createRandom(5),
        settings
    });
    // CPU の番のあいだは進める
    const toHuman = (game) => {
        while (!definition.isOver(game) && definition.cpu.needsStep(game)) definition.cpu.step(game);
    };

    it('ロビーは2〜4人で、CPU で埋められる', () => {
        expect([definition.minPlayers, definition.maxPlayers, definition.allowCpu]).toEqual([2, 4, true]);
    });

    it('打つ操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        toHuman(game);
        const ctx = ctxFor(game, 0, { type: 'shot', angle: 0.2, power: 0.5, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'shot', angle: 0.2, power: 0.5 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
        expect(definition.restore(saved).level).toBe('normal');
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        toHuman(game);
        const before = snapshot(game);
        [{ type: 'roll' }, { type: 'proxy' }, null, 'shot', { type: 'shot', angle: 0, power: MIN_POWER / 3 }, { type: 'shot', angle: 'x', power: 1 }].forEach(command => {
            const ctx = ctxFor(game, 0, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const late = ctxFor(game, 1, { type: 'shot', angle: 0, power: 0.5 });
        definition.actions.command(late);
        expect(late.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('部屋の設定：CPU の強さ（旧い id は読み替え、知らない値は今の設定のまま）', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', holes: 9 });
        expect(definition.settings.validate({ level: 'easy' }, definition.settings.defaults()).level).toBe('easy');
        expect(definition.settings.validate({ level: 'hard' }, definition.settings.defaults()).level).toBe('strong');
        expect(definition.settings.validate({ level: 5 }, { level: 'easy' })).toEqual({ level: 'easy', holes: 9 });
        expect(definition.create({ players: [{ name: 'a' }, { name: 'b' }], random: createRandom(1), settings: { level: 'strong' } }).level).toBe('strong');
    });

    it('CPU の番は進められ、強さの設定を使う。打つのは1打ずつ', () => {
        const game = create({ level: 'strong' });
        expect(definition.cpu.needsStep(game)).toBe(game.current !== 0);
        let n = 0;
        while (definition.cpu.needsStep(game) && n < 5) {
            const before = game.commands.length;
            expect(definition.cpu.step(game)).toBe(true);
            expect(game.commands.length).toBe(before + 1);
            n++;
        }
        expect(definition.cpu.progress(game)).toBe(game.commands.length);
    });

    it('対戦中に部屋を出た人の席は CPU が引き継ぐ。切断は待つ。記録の再現はずれない', () => {
        const game = create({}, 3);
        game.players.forEach(p => { p.isCPU = false; });
        const left = ctxFor(game, 1, null);
        definition.onPlayerGone(left, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const dropped = ctxFor(game, 2, null);
        definition.onPlayerGone(dropped, { seat: 2, reason: 'disconnected' });
        expect(dropped.ignored).toBe(true);
        expect(game.players[2].isCPU).toBe(false);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(saved.players[1].isCPU).toBe(true);
    });

    it('ビューには、シードも記録も入らない。ボールの位置と軌道が全員に同じに見える', () => {
        const game = create();
        toHuman(game);
        definition.actions.command(ctxFor(game, 0, { type: 'shot', angle: 0.1, power: 0.6 }));
        const views = [0, 1, 2].map(seat => definition.view(game, seat, { since: 0 }));
        expect(JSON.stringify(views)).not.toMatch(/seed|commands/);
        expect(views.map(v => JSON.stringify(v.players)).every(s => s === JSON.stringify(views[0].players))).toBe(true);
        expect(views[0].events.some(e => e.type === 'shot' && e.path.length > 10)).toBe(true);
        expect(definition.mark(game)).toBe(game.eventSeq);
    });
});
