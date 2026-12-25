import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { TIME_LIMITS } from '../public/js/game.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));
const create = (count, cpu = [], settings = definition.settings.defaults(), now = 1_000_000) => definition.create({ players: players(count, cpu), settings, random, now });
const send = (game, seat, type, at = 1_001_000) => definition.actions.command({ game, seat, message: { command: { type } }, reject: (m) => { throw new Error(m); }, now: () => at });

describe('ゲームの定義', () => {
    it('2〜6人で、CPU を入れられる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(6);
        expect(definition.allowCpu).toBe(true);
    });

    it('部屋の設定：既定はふつう・10回。古い強さの名前や知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', rounds: '10' });
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ level: 'hard', rounds: '20' }, current)).toEqual({ level: 'strong', rounds: '20' });
        expect(definition.settings.validate({ level: 'x', rounds: '15' }, current)).toEqual(current);
    });

    it('設定どおりにゲームを作る。始まりの時刻を持つ', () => {
        const game = create(3, [], { level: 'easy', rounds: '5' });
        expect(game.options).toMatchObject({ rounds: 5, level: 'easy' });
        expect(game.startedAt).toBe(1_000_000);
    });

    it('保存して読み込むと、同じ局面になる。CPU に替わった席も、時刻も残る', () => {
        const game = create(4, [2, 3]);
        for (let i = 0; i < 12 && definition.cpu.needsStep(game); i++) definition.cpu.step(game, { now: 1_000_500 });
        const ignore = () => { throw new Error('引き継がなかった'); };
        definition.onPlayerGone({ game, ignore }, { seat: 1, reason: 'left' });
        expect(game.players[1].isCPU).toBe(true);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.players.map(p => p.isCPU)).toEqual([false, true, true, true]);
        expect(restored.players.map(p => p.human)).toEqual([true, true, false, false]);
        expect(restored.players.map(p => p.cards)).toEqual(game.players.map(p => p.cards));
        expect(restored.options).toEqual(game.options);
        expect(restored.startedAt).toBe(1_000_000);
    });

    it('切断は待つ（CPU に替えない）', () => {
        const game = create(3);
        let ignored = false;
        definition.onPlayerGone({ game, ignore: () => { ignored = true; } }, { seat: 1, reason: 'disconnected' });
        expect(ignored).toBe(true);
        expect(game.players[1].isCPU).toBe(false);
    });

    it('全員が CPU なら、最後まで進む', () => {
        const game = create(5, [0, 1, 2, 3, 4], { ...definition.settings.defaults(), rounds: '5' });
        for (let i = 0; i < 5000 && !definition.isOver(game); i++) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            definition.cpu.step(game, { now: 1_000_000 + i });
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.result.standings).toHaveLength(5);
        expect(definition.result(game)).toBeTruthy();
    });

    it('利用者ごとの記録：ポイントの順位（同じ点は同じ順位）', () => {
        const game = create(3, [], { ...definition.settings.defaults(), rounds: '5' });
        game.players.forEach((p, i) => { p.total = [3, -1, 3][i]; });
        expect(definition.result(game)).toEqual({ ranks: [1, 3, 1] });
        game.players.forEach(p => { p.total = 0; });
        expect(definition.result(game)).toEqual({ ranks: [1, 1, 1] });
    });

    it('ビューにシード・山札・ほかの席の札を入れない', () => {
        const game = create(3);
        for (const view of [definition.view(game, 0, {}), definition.spectatorView(game, {})]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"deck"');
            expect(text).not.toContain('"level"');
        }
        expect(definition.view(game, 0, {}).players[1].cards).toEqual([null, null]);
    });

    it('断る操作は reject する。端末から時間切れ・知らない操作は送れない', () => {
        const game = create(3);
        const errors = [];
        const reject = (message) => { errors.push(message); };
        const now = () => 1_000_100;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'hit' } }, reject, now });   // 親は子を待つ
        definition.actions.command({ game, seat: 1, message: { command: { type: 'timeup' } }, reject, now });
        definition.actions.command({ game, seat: 1, message: { command: { type: 'cheat' } }, reject, now });
        definition.actions.command({ game, seat: 1, message: { command: { type: 'bet', amount: 5 } }, reject, now });
        definition.actions.command({ game, seat: 1, message: {}, reject, now });
        expect(errors).toHaveLength(5);
        expect(game.commands).toHaveLength(0);
    });

    it('操作に、サーバーの時刻（始まりからの経過）が記録される', () => {
        const game = create(2);
        send(game, 1, 'stand', 1_002_000);
        expect(game.commands[0].t).toBe(2000);
    });
});

describe('時間切れ', () => {
    const due = (game) => definition.deadline(game);
    const fire = (game, at) => {
        let ignored = false;
        definition.onDeadline({ game, now: () => at, ignore: () => { ignored = true; } });
        return !ignored;
    };

    it('手の選択：期限は段階の始まり + 制限。切れたら、子は勝負になり、親の番になる（期限は親の番の始まりから数え直す）', () => {
        const game = create(3);
        expect(due(game)).toBe(1_000_000 + TIME_LIMITS.play);
        const at = 1_000_000 + TIME_LIMITS.play + 3000;
        expect(fire(game, at)).toBe(true);
        expect(game.players[1].done && game.players[2].done).toBe(true);
        expect(game.parentTurn).toBe(true);
        expect(game.phaseSince).toBe(at - 1_000_000);
        expect(due(game)).toBe(at + TIME_LIMITS.play);
        expect(fire(game, due(game) + 10)).toBe(true);
        expect(game.phase).toBe('result');
    });

    it('結果：切れたら、次のラウンドへ進む。終わったゲームには期限がない', () => {
        const game = create(2);
        fire(game, 1_000_000 + TIME_LIMITS.play + 10);
        fire(game, due(game) + 1);
        if (game.phase === 'result') {
            expect(fire(game, due(game) + 1)).toBe(true);
            expect(game.round).toBe(2);
        }
        const over = create(2, [0, 1], { ...definition.settings.defaults(), rounds: '5' });
        while (!over.isOver()) definition.cpu.step(over, { now: 0 });
        expect(due(over)).toBe(null);
    });

    it('時間切れの記録も、再現できる', () => {
        const game = create(3);
        send(game, 1, 'stand', 1_002_000);
        fire(game, 1_000_000 + TIME_LIMITS.play + 5000);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.phase).toBe(game.phase);
        expect(restored.players.map(p => p.done)).toEqual(game.players.map(p => p.done));
        expect(restored.phaseSince).toBe(game.phaseSince);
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
