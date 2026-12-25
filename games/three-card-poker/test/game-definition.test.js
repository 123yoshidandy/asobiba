import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { TIME_LIMITS } from '../public/js/game.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));
const create = (count, cpu = [], settings = definition.settings.defaults(), now = 1_000_000) => definition.create({ players: players(count, cpu), settings, random, now });

describe('ゲームの定義', () => {
    it('2〜5人で、CPU を入れられる', () => {
        expect(definition.minPlayers).toBe(2);
        expect(definition.maxPlayers).toBe(5);
        expect(definition.allowCpu).toBe(true);
    });

    it('部屋の設定：既定はふつう・20回。古い強さの名前や知らない値は読み替える', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', rounds: '20' });
        const current = definition.settings.defaults();
        expect(definition.settings.validate({ level: 'hard', rounds: '30' }, current)).toEqual({ level: 'strong', rounds: '30' });
        expect(definition.settings.validate({ level: 'x', rounds: '15' }, current)).toEqual(current);
    });

    it('設定どおりにゲームを作る。始まりの時刻を持つ', () => {
        const game = create(3, [], { level: 'easy', rounds: '10' });
        expect(game.options).toMatchObject({ rounds: 10, level: 'easy', startChips: 1000 });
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
        expect(restored.players.map(p => p.human)).toEqual([true, true, false, false]); // 最初から人間の席の印は残る
        expect(restored.players.map(p => p.chips)).toEqual(game.players.map(p => p.chips));
        expect(restored.dealer).toEqual(game.dealer);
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
        const game = create(5, [0, 1, 2, 3, 4], { ...definition.settings.defaults(), rounds: '10' });
        for (let i = 0; i < 5000 && !definition.isOver(game); i++) {
            expect(definition.cpu.needsStep(game)).toBe(true);
            definition.cpu.step(game, { now: 1_000_000 + i });
        }
        expect(definition.isOver(game)).toBe(true);
        expect(game.result.standings).toHaveLength(5);
        expect(definition.result(game)).toBeTruthy();
    });

    it('利用者ごとの記録：チップの多い順の順位。同じ額は同順位で、全員が同じなら全員が1位', () => {
        const game = create(3, [], { ...definition.settings.defaults(), rounds: '10' });
        game.players.forEach((p, i) => { p.chips = [1200, 900, 1000][i]; });
        expect(definition.result(game)).toEqual({ ranks: [1, 3, 2] });
        game.players.forEach((p, i) => { p.chips = [900, 900, 1000][i]; });
        expect(definition.result(game)).toEqual({ ranks: [2, 2, 1] });
        game.players.forEach(p => { p.chips = 1500; });
        expect(definition.result(game)).toEqual({ ranks: [1, 1, 1] });
    });

    it('ビューにシード・山札・ほかの席の札・ディーラーの札を入れない', () => {
        const game = create(3);
        [0, 1, 2].forEach(seat => game.applyCommand(seat, { type: 'bet', ante: 20 }));
        for (const view of [definition.view(game, 0, {}), definition.spectatorView(game, {})]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"deck"');
            expect(text).not.toContain('"level"');
            expect(view.dealer.cards).toEqual([null, null, null]);
        }
        expect(definition.view(game, 1, {}).players[0].hand.cards).toEqual([null, null, null]);
        expect(definition.view(game, 1, {}).players[1].hand.cards.every(Boolean)).toBe(true);
    });

    it('断る操作は reject する。端末から時間切れ・知らない操作は送れない', () => {
        const game = create(3);
        const errors = [];
        const reject = (message) => { errors.push(message); };
        const now = () => 1_000_100;
        definition.actions.command({ game, seat: 0, message: { command: { type: 'play' } }, reject, now });
        definition.actions.command({ game, seat: 0, message: { command: { type: 'timeup' } }, reject, now });
        definition.actions.command({ game, seat: 0, message: { command: { type: 'cheat' } }, reject, now });
        definition.actions.command({ game, seat: 0, message: { command: { type: 'bet', ante: 9999 } }, reject, now });
        definition.actions.command({ game, seat: 0, message: {}, reject, now });
        expect(errors).toHaveLength(5);
        expect(game.commands).toHaveLength(0);
    });

    it('操作に、サーバーの時刻（始まりからの経過）が記録される', () => {
        const game = create(2);
        definition.actions.command({ game, seat: 0, message: { command: { type: 'bet', ante: 20 } }, reject: () => { throw new Error('断られた'); }, now: () => 1_002_000 });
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

    it('ベット：期限は段階の始まり + 制限。切れたら、ベットしていない席は前回と同じアンティを賭ける', () => {
        const game = create(3);
        expect(due(game)).toBe(1_000_000 + TIME_LIMITS.bet);
        definition.actions.command({ game, seat: 0, message: { command: { type: 'bet', ante: 70 } }, reject: () => {}, now: () => 1_001_000 });
        expect(fire(game, 1_000_000 + TIME_LIMITS.bet + 3000)).toBe(true);
        expect(game.players.map(p => p.hand?.ante)).toEqual([70, 10, 10]);   // 席0 はそのまま、ほかは初回なので最小
        expect(game.phase).toBe('decide');
    });

    it('選択：切れたら、選んでいない席は、Q-6-4 以上ならプレイ、それ未満はフォールドして、勝負が決まる', () => {
        const game = create(2);
        [0, 1].forEach(seat => game.applyCommand(seat, { type: 'bet', ante: 50 }, 1000));
        expect(game.phase).toBe('decide');
        expect(due(game)).toBe(1_000_000 + game.phaseSince + TIME_LIMITS.decide);
        expect(fire(game, due(game) + 500)).toBe(true);
        expect(game.phase).toBe('result');
        expect(game.players.every(p => p.hand.decision !== null)).toBe(true);
    });

    it('結果：切れたら、次のラウンドへ進む。終わったゲームには期限がない', () => {
        const game = create(2);
        [0, 1].forEach(seat => game.applyCommand(seat, { type: 'bet', ante: 50 }, 1000));
        fire(game, 1_000_000 + 1000 + TIME_LIMITS.decide + 10);
        expect(game.phase).toBe('result');
        expect(fire(game, due(game) + 1)).toBe(true);
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
        const over = create(2, [0, 1], { ...definition.settings.defaults(), rounds: '10' });
        while (!over.isOver()) definition.cpu.step(over, { now: 0 });
        expect(due(over)).toBe(null);
    });

    it('時間切れの記録も、再現できる', () => {
        const game = create(2);
        game.applyCommand(0, { type: 'bet', ante: 50 }, 2000);
        fire(game, 1_000_000 + TIME_LIMITS.bet + 5000);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.phase).toBe(game.phase);
        expect(restored.players.map(p => p.chips)).toEqual(game.players.map(p => p.chips));
        expect(restored.phaseSince).toBe(game.phaseSince);
    });
});

describe('送る出来事', () => {
    it('since がないときは全部、対戦の途中は新しい16件だけを送る', () => {
        const players = Array.from({ length: 2 }, (_, i) => ({ name: `p${i}`, isCPU: true }));
        const settings = definition.settings.defaults();
        const random = () => 0.3;
        const game = definition.create({ players, settings, random, now: 0 });
        for (let i = 0; i < 400 && game.events.length < 30 && !game.isOver(); i++) definition.cpu.step(game, { settings, random, now: i });
        const all = definition.view(game, 0, { since: null }).events;
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(definition.view(game, 0, { since: game.logTotal }).events).toEqual(all.slice(-16));
        expect(definition.spectatorView(game, { since: game.logTotal }).events).toHaveLength(16);
    });
});
