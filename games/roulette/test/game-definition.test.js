import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { TIME_LIMITS } from '../public/js/game.js';

const random = () => 0.42;
const players = (count, cpu = []) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu.includes(i) }));
const create = (count, cpu = [], settings = definition.settings.defaults(), now = 1_000_000) => definition.create({ players: players(count, cpu), settings, random, now });
const bet = (game, seat, bets, at = 1_001_000) => definition.actions.command({ game, seat, message: { command: { type: 'bet', bets } }, reject: (m) => { throw new Error(m); }, now: () => at });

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

    it('設定どおりにゲームを作る（対戦モード）。始まりの時刻を持つ', () => {
        const game = create(3, [], { level: 'easy', rounds: '10' });
        expect(game.options).toMatchObject({ mode: 'versus', rounds: 10, level: 'easy', startChips: 1000 });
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
        expect(restored.history).toEqual(game.history);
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

    it('利用者ごとの記録：持ち点の多い順（同点は同じ順位）。全員同じなら、全員が1位（引き分け）', () => {
        const game = create(3, [], { ...definition.settings.defaults(), rounds: '10' });
        game.players.forEach((p, i) => { p.chips = [1200, 900, 1200][i]; });
        expect(definition.result(game)).toEqual({ ranks: [1, 3, 1] });
        game.players.forEach(p => { p.chips = 1000; });
        expect(definition.result(game)).toEqual({ ranks: [1, 1, 1] });
    });

    it('ビューにシード・CPU の強さを入れない。ほかの席のベットは、玉が回るまで入れない', () => {
        const game = create(3);
        bet(game, 0, [{ key: 'n:9', amount: 10 }]);
        for (const view of [definition.view(game, 1, {}), definition.spectatorView(game, {})]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"level"');
            expect(view.players[0].bets).toEqual([]);
        }
    });

    it('断る操作は reject する。端末から時間切れ・知らない操作・やめる（対戦では使えない）は送れない', () => {
        const game = create(3);
        const errors = [];
        const reject = (message) => { errors.push(message); };
        const now = () => 1_000_100;
        const send = (command) => definition.actions.command({ game, seat: 0, message: { command }, reject, now });
        send({ type: 'next' });
        send({ type: 'timeup' });
        send({ type: 'cheat' });
        send({ type: 'quit' });
        send({ type: 'bet', bets: [{ key: 'red', amount: 99999 }] });
        send({ type: 'bet', bets: [{ key: 'red', amount: 3 }] });
        definition.actions.command({ game, seat: 0, message: {}, reject, now });
        expect(errors).toHaveLength(7);
        expect(game.commands).toHaveLength(0);
    });

    it('操作に、サーバーの時刻（始まりからの経過）が記録される', () => {
        const game = create(2);
        bet(game, 0, [{ key: 'red', amount: 20 }], 1_002_000);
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

    it('ベット：期限は段階の始まり + 制限。切れたら、ベットしていない席は前回と同じ賭け（初回は見送り）', () => {
        const game = create(3);
        expect(due(game)).toBe(1_000_000 + TIME_LIMITS.bet);
        bet(game, 0, [{ key: 'red', amount: 70 }]);
        expect(fire(game, 1_000_000 + TIME_LIMITS.bet + 3000)).toBe(true);
        expect(game.players.map(p => p.bets.length)).toEqual([1, 0, 0]);
        expect(game.phase).toBe('result');
    });

    it('結果：期限は段階の始まり + 制限。切れたら、次のラウンドへ進む。終わったゲームには期限がない', () => {
        const game = create(2);
        [0, 1].forEach(seat => bet(game, seat, [], 1_001_000));
        expect(game.phase).toBe('result');
        expect(due(game)).toBe(1_000_000 + game.phaseSince + TIME_LIMITS.result);
        expect(fire(game, due(game) + 1)).toBe(true);
        expect(game.phase).toBe('bet');
        expect(game.round).toBe(2);
        const over = create(2, [0, 1], { ...definition.settings.defaults(), rounds: '10' });
        while (!over.isOver()) definition.cpu.step(over, { now: 0 });
        expect(due(over)).toBe(null);
    });

    it('時間切れの記録も、再現できる', () => {
        const game = create(2);
        bet(game, 0, [{ key: 'red', amount: 50 }], 1_002_000);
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
