import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { normalizeTransfer } from '../public/js/game.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false, now: () => 5000 };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings = definition.settings.defaults()) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], settings, random: createRandom(5)
    });

    it('設定：受け流しと CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ transfer: 'off', cpuLevel: 'normal' });
        expect(definition.settings.validate({ transfer: 'on', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ transfer: 'on', cpuLevel: 'strong' });
        expect(definition.settings.validate({ transfer: 'x' }, definition.settings.defaults())).toEqual({ transfer: 'off', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ transfer: 3 }, definition.settings.defaults())).toThrow();
        expect(normalizeTransfer('on')).toBe('on');
        const game = create({ transfer: 'on', cpuLevel: 'strong' });
        expect(game.options.transfer).toBe('on');
        expect(game.players.flatMap(p => p.hand)).toHaveLength(18);
    });

    it('操作を受け付け、記録だけを保存して、読み込むと同じ状態に戻る', () => {
        const game = create();
        const ctx = ctxFor(game, game.attacker, { type: 'attack', indices: [0], extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'attack', indices: [0] });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(Object.keys(saved).sort()).toEqual(['commands', 'options', 'players']);
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const notTurn = game.players.find(p => p.id !== game.attacker).id;
        [[notTurn, { type: 'attack', indices: [0] }], [game.attacker, { type: 'attack', indices: [99] }], [game.attacker, { type: 'take' }],
            [game.attacker, { type: 'timeout', seats: [1] }], [0, { type: 'proxy' }], [0, null], [1, 'attack']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札の中身と、シードは送らない', () => {
        const game = create();
        game.players.forEach(p => {
            const text = JSON.stringify(definition.view(game, p.id, {}));
            game.players.filter(q => q.id !== p.id).forEach(q => q.hand.forEach(card => {
                if (p.hand.includes(card) || card === game.trumpCard) return;
                expect(text.includes(`"${card}"`)).toBe(false);
            }));
            expect(text).not.toContain('seed');
        });
        const spectator = JSON.stringify(definition.spectatorView(game, {}));
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        game.players.forEach(p => p.hand.forEach(card => { if (card !== game.trumpCard) expect(spectator.includes(`"${card}"`)).toBe(false); }));
    });

    it('勝ち負けの記録：負け（ドゥラーク）以外が勝ち。引き分けは全員', () => {
        const game = create();
        expect(definition.result(game)).toBe(null);
        game.phase = 'end';
        game.loser = 1;
        game.winners = [0, 2];
        expect(definition.result(game)).toEqual({ winners: [0, 2] });
        game.loser = null;
        game.winners = [0, 1, 2];
        expect(definition.result(game)).toEqual({ winners: [0, 1, 2] });
    });

    it('抜けた人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignored: false, ignore() { this.ignored = true; } };
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
        definition.onPlayerGone({ ...ctx, ignored: false }, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
    });

    it('手番が CPU のときだけ CPU が進む。人の手番では待つ', () => {
        const game = create();
        const humanTurn = !game.players[game.attacker].isCPU;
        expect(definition.cpu.needsStep(game)).toBe(!humanTurn);
        game.players.forEach(p => { p.isCPU = true; });
        const before = definition.cpu.progress(game);
        expect(definition.cpu.needsStep(game)).toBe(true);
        expect(definition.cpu.step(game, { now: 6000 })).toBe(true);
        expect(definition.cpu.progress(game)).toBe(before + 1);
    });

    it('CPU だけの部屋でも、最後まで進んで終わる', () => {
        const game = create({ transfer: 'on', cpuLevel: 'strong' });
        game.players.forEach(p => { p.isCPU = true; });
        for (let i = 0; i < 4000 && definition.cpu.needsStep(game); i++) expect(definition.cpu.step(game, {})).toBe(true);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.result(game).winners.length).toBeGreaterThan(0);
    });
});
