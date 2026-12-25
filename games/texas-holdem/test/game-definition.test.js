import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { normalizeHands, TURN_MS, READY_MS } from '../public/js/game.js';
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

    it('設定：ハンド数と CPU の強さ。知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ hands: '20', cpuLevel: 'normal', holeCards: '2', deck: 'full', knockout: 'off' });
        expect(definition.settings.validate({ hands: '30', cpuLevel: 'hard' }, definition.settings.defaults())).toEqual({ hands: '30', cpuLevel: 'strong', holeCards: '2', deck: 'full', knockout: 'off' });
        expect(definition.settings.validate({ hands: 7 }, definition.settings.defaults())).toEqual({ hands: '20', cpuLevel: 'normal', holeCards: '2', deck: 'full', knockout: 'off' });
        expect(() => definition.settings.validate({ hands: 'x' }, definition.settings.defaults())).toThrow();
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
        expect(normalizeHands(10)).toBe(10);
        const game = create({ hands: '10', cpuLevel: 'strong' });
        expect(game.options.hands).toBe(10);
        expect(game.options.cpuLevel).toBe('strong');
    });

    it('始まった時刻から持ち時間を数える。操作の時刻は、端末の申告ではなくサーバーの時刻を記録する', () => {
        const game = create(undefined, 1000);
        expect(definition.deadline(game)).toBe(game.waitingHumans().length > 0 ? 1000 + TURN_MS : null);
        const seat = game.players.findIndex(p => !p.isCPU);
        game.turn = seat;
        game.arm();
        const ctx = ctxFor(game, seat, { type: 'raise', amount: 60, at: 1, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual({ type: 'raise', amount: 60, at: 5000 });
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('期限が来たら、操作していない人の代わりに動く。期限がないとき・人が待たれていないときは何もしない', () => {
        const game = create(undefined, 0);
        // 人が動く番にする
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

    it('ハンドの結果の「次へ」にも期限がある。押していない人が押したことになる', () => {
        const game = create(undefined, 0);
        const alive = game.players.filter(p => !p.out);
        // 全員が降りて、結果にする
        for (let i = 0; i < 4 && game.phase === 'bet'; i++) game.applyCommand(game.turn, { type: 'fold', at: 100 });
        expect(game.phase).toBe('showdown');
        expect(definition.deadline(game)).toBe(100 + READY_MS);
        const ctx = ctxFor(game, null, null, 100 + READY_MS + 1);
        definition.onDeadline({ ...ctx, game });
        expect(game.waitingHumans()).toEqual([]);
        expect(alive.length).toBe(4);
    });

    it('通らない操作と知らない種類・時間切れの申告は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        const notTurn = game.players.find(p => p.id !== game.turn).id;
        [[notTurn, { type: 'fold' }], [game.turn, { type: 'check' }], [game.turn, { type: 'raise', amount: 21 }], [game.turn, { type: 'ready' }],
            [0, { type: 'timeout', seats: [1] }], [0, { type: 'proxy' }], [0, null], [1, 'fold']].forEach(([seat, command]) => {
            const ctx = ctxFor(game, seat, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの人の手札の中身と、山札・シードは送らない。ショーダウンまで残った人の手札だけを、結果と一緒に送る', () => {
        const game = create();
        game.players.forEach(p => {
            const view = definition.view(game, p.id, {});
            const text = JSON.stringify(view);
            expect(view.hand).toEqual(game.players[p.id].hole);
            game.players.filter(q => q.id !== p.id).forEach(q => q.hole.forEach(card => expect(text.includes(`"${card}"`), `${card} が席${p.id}に漏れた`).toBe(false)));
            expect(text).not.toMatch(/seed|deck/);
        });
        expect(definition.spectatorView(game, {}).hand).toEqual([]);
        const spectator = JSON.stringify(definition.spectatorView(game, {}));
        game.players.forEach(q => q.hole.forEach(card => expect(spectator.includes(`"${card}"`)).toBe(false)));
        // 全員が合わせてショーダウンまで進むと、残った人の手札が見える
        checkDown(game);
        expect(game.phase).toBe('showdown');
        const view = definition.view(game, 0, {});
        expect(view.players.filter(p => p.shown).length).toBe(game.contenders().length);
        expect(view.result.hands.filter(Boolean).length).toBe(game.contenders().length);
    });

    it('降りた人は、ショーダウンでも手札を見せない。最後の1人になったときも、見せない', () => {
        const game = create();
        const folder = game.turn;
        const cards = [...game.players[folder].hole];
        game.applyCommand(folder, { type: 'fold' });
        checkDown(game);
        const others = game.players.filter(p => p.id !== folder);
        const text = JSON.stringify(definition.view(game, others[0].id, {}));
        cards.forEach(card => expect(text.includes(`"${card}"`)).toBe(false));

        const fold = create();
        for (let i = 0; i < 3; i++) fold.applyCommand(fold.turn, { type: 'fold' });
        expect(fold.result.uncontested).toBe(true);
        const loser = fold.players.find(p => p.id !== fold.result.winners[0] && p.id !== 0);
        const view = JSON.stringify(definition.view(fold, fold.result.winners[0] === 0 ? 1 : 0, {}));
        loser.hole.forEach(card => expect(view.includes(`"${card}"`)).toBe(false));
    });

    it('勝ち負けの記録：最後にチップがいちばん多い人が勝ち（同じなら引き分け）', () => {
        const game = create();
        expect(definition.result(game)).toBe(null);
        game.players[2].chips = 1500;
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
        while (game.phase === 'bet' && !game.players[game.turn].isCPU) game.applyCommand(game.turn, { type: 'call' });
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
