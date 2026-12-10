import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { snapshot } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore → 期限）を、共通部品なしでなぞる
const ctxFor = (game, seat, command, now = 1_000_000) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false, now: () => now };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

const START = 1_000_000;
const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }], random: createRandom(5), settings, now: START });

describe('オンライン対戦のゲームの定義', () => {
    it('ロビーの設定は形・カードの枚数・自動の印・CPU の強さ。知らない値は既定に読み替える', () => {
        const defaults = definition.settings.defaults();
        expect(defaults).toEqual({ mode: 'line', cards: 2, auto: false, level: 'normal' });
        expect(definition.settings.validate({ mode: 'blackout', cards: 4, auto: true, level: 'hard' }, defaults)).toEqual({ mode: 'blackout', cards: 4, auto: true, level: 'strong' });
        expect(definition.settings.validate({ mode: 'zzz', cards: 9, auto: 'yes', level: null }, defaults)).toEqual(defaults);
        expect(definition.settings.validate({}, { mode: 'corners', cards: 3, auto: true, level: 'easy' })).toEqual({ mode: 'corners', cards: 3, auto: true, level: 'easy' });
    });

    it('設定でゲームが始まり、始まりの時刻（サーバーの時刻）を持つ', () => {
        const game = create({ mode: 'corners', cards: 3, auto: true, level: 'strong' });
        expect(game.options).toMatchObject({ mode: 'corners', cards: 3, auto: true });
        expect(game.level).toBe('strong');
        expect(game.startedAt).toBe(START);
        expect(game.players[0].cards).toHaveLength(3);
        expect(definition.view(game, 0, {}).mode).toBe('corners');
    });

    it('端末から送れるのは、印・宣言・早送りの draw と close だけ。時刻はサーバーで付ける（端末の時刻は無視）', () => {
        const game = create({ cards: 1 });
        const ctx = ctxFor(game, 0, { type: 'draw', t: 1, extra: 'x'.repeat(100) }, START + 7000);
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'draw', t: 7000 });
        const number = game.called[0];
        const cell = game.players[0].cards[0].cells.indexOf(number);
        if (cell >= 0) {
            definition.actions.command(ctxFor(game, 0, { type: 'mark', card: 0, cell, t: 5, extra: 1 }, START + 8000));
            expect(game.commands.at(-1).command).toEqual({ type: 'mark', card: 0, cell, t: 8000 });
        }
    });

    it('知らない種類・まだ出ていない数字・形式がおかしい操作は断り、状態を変えない', () => {
        const game = create({ cards: 1 });
        const before = snapshot(game);
        [[0, { type: 'proxy' }], [0, null], [0, 'draw'], [9, { type: 'draw' }], [0, { type: 'mark', card: 0, cell: 3 }], [0, { type: 'close' }]].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('操作を受け付け、保存して読み込むと、記録から同じ状態を再現できる（強さと始まりの時刻も残る）', () => {
        const game = create({ cards: 2, level: 'easy' });
        definition.actions.command(ctxFor(game, 1, { type: 'draw' }, START + 3000));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        const restored = definition.restore(saved);
        expect(snapshot(restored)).toBe(snapshot(game));
        expect(restored.level).toBe('easy');
        expect(restored.startedAt).toBe(START);
    });

    it('ビューは自分のカードだけを見せる。ほかの人のカードの中身・シード・先の玉は入らない', () => {
        const game = create({ cards: 2 });
        const a = definition.view(game, 0, {});
        const b = definition.view(game, 1, {});
        expect(a.mine).toHaveLength(2);
        expect(a.mine[0].cells).toEqual(game.players[0].cards[0].cells);
        expect(b.mine[0].cells).toEqual(game.players[1].cards[0].cells);
        expect(a.players[1].cards).toBe(null);
        const spectator = definition.spectatorView(game, {});
        expect(spectator.you).toBe(null);
        expect(spectator.mine).toBe(null);
        const text = JSON.stringify([a, b, spectator]);
        expect(text).not.toMatch(/seed|random|deck/);
        expect(a.called).toEqual([]);
        expect(a.remaining).toBe(75);
    });

    it('終わるとだれのカードも見せる', () => {
        const game = create({ cards: 1 });
        for (let i = 0; i < 75; i++) game.applyCommand(0, { type: 'draw', t: game.drawDue() });
        game.applyCommand(0, { type: 'close', t: game.endDue() });
        const view = definition.view(game, 1, {});
        expect(view.phase).toBe('end');
        expect(view.players.every(p => p.cards.length === 1)).toBe(true);
        expect(definition.result(game)).toEqual({ draw: true });
    });

    it('期限：次に起きる時刻（サーバーの時刻）を返し、来たらそこまでを起こす。終わったら null', () => {
        const game = create({ cards: 1 });
        expect(definition.deadline(game)).toBe(START + 2500);
        const ctx = ctxFor(game, null, null, START + 2400);
        definition.onDeadline(ctx);
        expect(ctx.ignored).toBe(true);                 // まだ何も起きない
        const late = ctxFor(game, null, null, START + 2500);
        definition.onDeadline(late);
        expect(game.called).toHaveLength(1);
        expect(game.commands[0].command.t).toBe(2500);     // 記録の時刻は、届いた時刻ではなく、起きる時刻
        // 長く間があいたあとの1回の確かめで、そのあいだの玉・CPU の動きをまとめて起こす（時刻は起きる時刻）
        definition.onDeadline(ctxFor(game, null, null, START + 20000));
        expect(game.called.length).toBeGreaterThanOrEqual(4);
        const times = game.commands.map(c => c.command.t);
        expect([...times].sort((a, b) => a - b)).toEqual(times);
        expect(Math.max(...times)).toBeLessThanOrEqual(20000);
        game.phase = 'end';
        expect(definition.deadline(game)).toBe(null);
    });

    it('全員 CPU なら、期限を進めるだけで最後まで進む', () => {
        const game = create({ cards: 1, level: 'strong' });
        game.players.forEach(p => { p.isCPU = true; });
        let guard = 0;
        while (!definition.isOver(game) && guard++ < 500) {
            const due = definition.deadline(game);
            if (due === null) break;
            definition.onDeadline(ctxFor(game, null, null, due));
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.winners.length).toBeGreaterThan(0);
        expect(definition.result(game)).toEqual({ winners: game.winners });
    });

    it('対戦中に部屋を出た人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });

    it('席を引き継いだ CPU も、記録の再現がずれない', () => {
        const game = create({ cards: 1 });
        definition.actions.command(ctxFor(game, 0, { type: 'draw' }, START + 2500));
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        definition.onDeadline(ctxFor(game, null, null, START + 30000));
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(saved.commands.length).toBe(game.commands.length);
        expect(definition.restore(saved).called).toEqual(game.called);
    });
});

describe('記録からの再現', () => {
    it('全員 CPU の対戦の記録から、同じゲームを作り直せる（保存して読み込んでも同じ）', () => {
        ['line', 'corners', 'blackout'].forEach(mode => {
            const game = create({ mode, cards: 2 });
            game.players.forEach(p => { p.isCPU = true; });
            let guard = 0;
            while (!definition.isOver(game) && guard++ < 500) definition.onDeadline(ctxFor(game, null, null, definition.deadline(game)));
            expect(definition.isOver(game)).toBe(true);
            const again = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.winners).toEqual(game.winners);
        });
    });
});
