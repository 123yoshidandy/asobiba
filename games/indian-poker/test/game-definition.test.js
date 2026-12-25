import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { normalizeRounds, TURN_MS, READY_MS, DECK } from '../public/js/game.js';
import { randomKeysIn } from 'test-kit/online.js';
import { snapshot, checkDown } from './helpers.js';

// netplay-kit が行う流れ（create → 操作 → persist → restore）を、共通部品なしでなぞる
const ctxFor = (game, seat, command, now = 5000) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false, now: () => now };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = (settings = definition.settings.defaults(), now = 1000) => definition.create({
        players: [{ name: 'A' }, { name: 'B' }, { name: 'C', isCPU: true }, { name: 'D', isCPU: true }], settings, random: createRandom(5), now
    });

    it('設定：ラウンド数と CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ rounds: '20', cpuLevel: 'normal' });
        expect(definition.settings.validate({ rounds: '30', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ rounds: '30', cpuLevel: 'strong' });
        expect(definition.settings.validate({ rounds: 7 }, definition.settings.defaults())).toEqual({ rounds: '20', cpuLevel: 'normal' });
        expect(() => definition.settings.validate({ rounds: 'x' }, definition.settings.defaults())).toThrow();
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
        expect(normalizeRounds(10)).toBe(10);
        const game = create({ rounds: '10', cpuLevel: 'strong' });
        expect(game.options.rounds).toBe(10);
        expect(game.options.cpuLevel).toBe('strong');
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(4);
    });

    it('始まった時刻から持ち時間を数える。操作の時刻は、端末の申告ではなくサーバーの時刻を記録する', () => {
        const game = create(undefined, 1000);
        expect(definition.deadline(game)).toBe(game.waitingHumans().length > 0 ? 1000 + TURN_MS : null);
        while (game.players[game.turn].isCPU) game.applyCommand(game.turn, { type: 'check', at: 1000 }); // 人の番まで進める
        const seat = game.turn;
        const ctx = ctxFor(game, seat, { type: 'raise', amount: 20, at: 1, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'raise', amount: 20, at: 5000 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('期限が来たら、操作していない人の代わりに動く。期限がないとき・人が待たれていないときは何もしない', () => {
        const game = create(undefined, 0);
        const human = game.players.findIndex(p => !p.isCPU);
        game.turn = human;
        game.arm();
        expect(definition.deadline(game)).toBe(TURN_MS);
        const ctx = ctxFor(game, null, null, TURN_MS + 1);
        definition.onDeadline({ ...ctx, game });
        expect(ctx.ignored).toBe(false);
        expect(game.commands.at(-1).command).toEqual({ type: 'timeout', seats: [human], at: TURN_MS + 1 });
        expect(['fold', 'check']).toContain(game.events.findLast(e => e.type === 'action').kind);
        // CPU の番なら、期限はない
        game.turn = 2;
        expect(definition.deadline(game)).toBe(null);
        const again = ctxFor(game, null, null);
        definition.onDeadline({ ...again, game });
        expect(again.ignored).toBe(true);
    });

    it('ラウンドの結果の「次へ」にも期限がある。押していない人が押したことになる', () => {
        const game = create(undefined, 0);
        // 全員が降りて、結果にする
        game.applyCommand(game.turn, { type: 'raise', amount: 20, at: 100 });
        for (let i = 0; i < 3 && game.phase === 'bet'; i++) game.applyCommand(game.turn, { type: 'fold', at: 100 });
        expect(game.phase).toBe('showdown');
        expect(definition.deadline(game)).toBe(100 + READY_MS);
        const ctx = ctxFor(game, null, null, 100 + READY_MS + 1);
        definition.onDeadline({ ...ctx, game });
        expect(game.waitingHumans()).toEqual([]);
    });

    it('通らない操作と知らない種類・時間切れの申告は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const notTurn = game.players.find(p => p.id !== game.turn).id;
        [[notTurn, { type: 'fold' }], [game.turn, { type: 'call' }], [game.turn, { type: 'raise', amount: 3 }], [game.turn, { type: 'ready' }],
            [0, { type: 'timeout', seats: [1] }], [0, { type: 'proxy' }], [0, null], [1, 'fold']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('自分の札は、ラウンドが終わるまで、その人のビューに入らない。ほかの人の札は見える。山札・シードも入らない', () => {
        const game = create();
        game.players.forEach(p => {
            const view = definition.view(game, p.id, {});
            expect(view.you).toBe(p.id);
            expect(view.revealed).toBe(false);
            expect(view.cards[p.id]).toBe(null);
            game.players.filter(q => q.id !== p.id).forEach(q => expect(view.cards[q.id]).toBe(q.card));
            // ビューの中のどこにも、自分の札の場所に札がない（イベントにも）
            view.events.forEach(event => {
                expect(event.state.revealed).toBe(false);
                expect(event.cards[p.id]).toBe(null);
                game.players.filter(q => q.id !== p.id).forEach(q => expect(event.cards[q.id]).toBe(q.card));
            });
            expect(JSON.stringify(view)).not.toMatch(/seed|deck/);
            expect(randomKeysIn(view)).toEqual([]);
            expect(view.logs.join('')).not.toMatch(/札を開く/);
        });
        // 観戦者には、開くまで、どの札も見せない
        const spectator = definition.spectatorView(game, {});
        expect(spectator.you).toBe(null);
        expect(spectator.cards.every(card => card === null)).toBe(true);
        spectator.events.forEach(event => expect(event.cards.every(card => card === null)).toBe(true));
    });

    it('ラウンドが終わると、全員の札（降りた人の札も、自分の札も）が見える', () => {
        const game = create();
        game.applyCommand(game.turn, { type: 'raise', amount: 20 });
        game.applyCommand(game.turn, { type: 'fold' });
        const mark = game.logs.length;
        checkDown(game);
        expect(game.phase).toBe('showdown');
        game.players.forEach(p => {
            const view = definition.view(game, p.id, { since: mark });
            expect(view.revealed).toBe(true);
            expect(view.cards).toEqual(game.players.map(q => q.card));
            expect(view.logs.join('')).toMatch(/札を開く|ほかの全員がフォールド/);
        });
        expect(definition.spectatorView(game, {}).cards).toEqual(game.players.map(q => q.card));
    });

    it('次のラウンドが始まると、新しい自分の札は、また隠れる（前のラウンドの記録の札は、開いたまま）', () => {
        const game = create();
        checkDown(game);
        const opened = game.players.map(p => p.card);
        game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));
        expect(game.round).toBe(2);
        const view = definition.view(game, 1, {});
        expect(view.cards[1]).toBe(null);
        const oldEvent = view.events.find(e => e.type === 'showdown');
        expect(oldEvent.cards).toEqual(opened); // 開いたあとの記録
        expect(view.events.filter(e => !e.state.revealed).every(e => e.cards[1] === null)).toBe(true);
        expect(DECK.length).toBe(52);
    });

    it('勝ち負けの記録：最後にチップがいちばん多い人が勝ち（同じなら引き分け）', () => {
        const game = create();
        expect(definition.result(game)).toBe(null);
        game.players[2].chips = 300;
        game.finishGame();
        expect(definition.result(game)).toEqual({ winners: [2] });
        expect(definition.isOver(game)).toBe(true);
    });

    it('抜けた人の席は CPU が続ける。切断は待つ', () => {
        const game = create();
        const ctx = { game, ignored: false, ignore() { this.ignored = true; } };
        definition.onPlayerGone(ctx, { seat: 0, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
        expect(game.players[0].isCPU).toBe(false);
        definition.onPlayerGone({ ...ctx, ignored: false }, { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        expect(game.players[0].human).toBe(true); // 人として始めた印は残る（再現がずれない）
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).players[0].human).toBe(true);
    });

    it('人の番のあいだは CPU が動かず、CPU の番になれば CPU が進む', () => {
        const game = create();
        const humanTurn = game.players[game.turn].isCPU === false;
        expect(definition.cpu.needsStep(game)).toBe(!humanTurn);
        while (game.phase === 'bet' && !game.players[game.turn].isCPU) game.applyCommand(game.turn, { type: game.toCall(game.turn) > 0 ? 'call' : 'check' });
        if (game.phase === 'bet') {
            expect(definition.cpu.needsStep(game)).toBe(true);
            const before = game.commands.length;
            expect(definition.cpu.step(game, { now: 6000 })).toBe(true);
            expect(game.commands).toHaveLength(before + 1);
            expect(game.commands.at(-1).command.at).toBe(6000);
        }
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 4 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        let value = 7;
        const random = () => (value = value * 16807 % 2147483647) / 2147483647;
        const game = definition.create({ players, settings: definition.settings.defaults(), random, now: 0 });
        for (let i = 0; i < 1000 && game.events.length < 30; i++) definition.cpu.step(game, { random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
