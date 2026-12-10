import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (cpus = [false, true]) => definition.create({
        players: cpus.map((cpu, i) => ({ name: `P${i + 1}`, isCPU: cpu })), settings: {}, random: createRandom(5)
    });

    it('2〜3人で、足りない席は CPU で埋められる', () => {
        expect([definition.minPlayers, definition.maxPlayers, definition.allowCpu]).toEqual([2, 3, true]);
    });

    it('操作を受け付け、記録から同じ状態を再現できる。余計な項目は記録しない', () => {
        const game = create();
        const seat = game.turn;
        const ctx = ctxFor(game, seat, { type: 'play', extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type']);
        while (definition.cpu.needsStep(game)) definition.cpu.step(game);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作と知らない種類は断り、状態を変えない', () => {
        const game = create([false, false]);
        const waiting = (game.turn + 1) % 2;
        const before = snapshot(game);
        [[waiting, { type: 'play' }], [game.turn, { type: 'draw' }], [game.turn, { type: 'proxy' }], [game.turn, null], [game.turn, 'play']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected, JSON.stringify(command)).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('今の番が CPU の席のときだけ、サーバーがめくる。人の番では止まる', () => {
        const game = create([false, true, true]);
        let steps = 0;
        while (definition.cpu.needsStep(game) && steps < 5000) {
            expect(definition.cpu.step(game)).toBe(true);
            steps++;
        }
        // 人の番か、終わりで止まる
        expect(definition.isOver(game) || !game.players[game.turn].isCPU).toBe(true);
        expect(definition.cpu.progress(game)).toBe(game.commands.length);
    });

    it('手札の中身も、シードも送らない（枚数と、場の見える札だけ）', () => {
        const game = create([false, false]);
        definition.actions.command(ctxFor(game, game.turn, { type: 'play' }));
        const text = JSON.stringify(definition.view(game, 0, {}));
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hand"');
        const handCards = game.players.flatMap(p => p.hand);
        const shown = JSON.stringify(definition.spectatorView(game, {}));
        const leaked = handCards.filter(card => shown.includes(`"${card}"`));
        // 見えている札は、場に出た札（pile・lastPlay・lastTake）だけ
        expect(leaked).toEqual([]);
        expect(definition.spectatorView(game, {}).you).toBe(null);
    });

    it('since を渡すと、そのあとのログだけが届く', () => {
        const game = create([false, false]);
        const mark = definition.mark(game);
        definition.actions.command(ctxFor(game, game.turn, { type: 'play' }));
        expect(definition.view(game, 0, { since: mark }).logs.length).toBe(game.logs.length - mark);
        expect(definition.view(game, 0, {}).logs).toEqual(game.logs);
    });

    it('対戦中に部屋を出た人の席は、自動でめくる席になる（切断は待つ）。終わったあとは何もしない', () => {
        const game = create([false, false]);
        const left = ctxFor(game, 1, null);
        definition.onPlayerGone(left, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        expect(left.ignored).toBe(false);
        const away = ctxFor(game, 0, null);
        definition.onPlayerGone(away, { seat: 0, reason: 'disconnected' });
        expect(away.ignored).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
    });

    it('結果：勝った席。引き分けは引き分けとして記録する', () => {
        const game = create([true, true]);
        while (!game.isOver()) game.autoStep();
        const result = definition.result(game);
        expect(result.draw ? 'draw' : result.winners).toEqual(game.draw ? 'draw' : game.winners);
        game.draw = true;
        expect(definition.result(game)).toEqual({ draw: true });
    });
});
