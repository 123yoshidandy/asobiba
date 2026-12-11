import { describe, it, expect } from 'vitest';
import Game, {
    STANDARD_LAYOUTS, normalizeOptions, initialPiles, normalizePiles, normalizeLimit, normalizeRule, normalizeLayout, normalizeMaxStones
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, snapshot, playMoves } from './helpers.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

describe('設定', () => {
    it('古い値・不明な値は、既定（3山・標準・7個・ふつう・上限なし）に直す', () => {
        expect(normalizeOptions({})).toEqual({ piles: 3, layout: 'standard', maxStones: 7, rule: 'normal', limit: 0 });
        expect(normalizeOptions({ piles: 9, layout: 'zzz', maxStones: 4, rule: 'x', limit: 1 })).toEqual({ piles: 3, layout: 'standard', maxStones: 7, rule: 'normal', limit: 0 });
        expect(normalizeOptions({ piles: 5, layout: 'random', maxStones: 9, rule: 'misere', limit: 4 })).toEqual({ piles: 5, layout: 'random', maxStones: 9, rule: 'misere', limit: 4 });
        expect([normalizePiles('3'), normalizeLimit(null), normalizeRule(undefined), normalizeLayout(5), normalizeMaxStones(7.5)]).toEqual([3, 0, 'normal', 'standard', 7]);
    });

    it('標準の並び：3山は 3・4・5、4山は 1・3・5・7、5山は 1・2・3・4・5', () => {
        expect(STANDARD_LAYOUTS).toEqual({ 3: [3, 4, 5], 4: [1, 3, 5, 7], 5: [1, 2, 3, 4, 5] });
        [3, 4, 5].forEach(piles => expect(makeGame(1, { piles }).piles).toEqual(STANDARD_LAYOUTS[piles]));
    });

    it('ランダム配置：同じシードなら同じ並び。山の数と石の数の範囲を守り、小さい順に並ぶ', () => {
        const a = initialPiles({ piles: 5, layout: 'random', maxStones: 9 }, 42);
        expect(initialPiles({ piles: 5, layout: 'random', maxStones: 9 }, 42)).toEqual(a);
        expect(a).toHaveLength(5);
        expect(a).toEqual([...a].sort((x, y) => x - y));
        for (let seed = 1; seed <= 50; seed++) {
            const piles = initialPiles({ piles: 4, layout: 'random', maxStones: 5 }, seed);
            piles.forEach(n => { expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(5); });
        }
        expect(initialPiles({ piles: 4, layout: 'random', maxStones: 5 }, 1)).not.toEqual(initialPiles({ piles: 4, layout: 'random', maxStones: 5 }, 2));
    });
});

describe('ゲームの進行', () => {
    it('人数は2人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(3))).toThrow();
    });

    it('石を取ると山が減り、手番が移る。巡は席0に戻るたびに増える', () => {
        const game = makeGame();
        expect(game.turn).toBe(0);
        playMoves(game, [[2, 3]]);
        expect(game.piles).toEqual([3, 4, 2]);
        expect(game.turn).toBe(1);
        expect(game.round).toBe(1);
        playMoves(game, [[1, 1]]);
        expect(game.turn).toBe(0);
        expect(game.round).toBe(2);
        expect(game.players[0].taken).toBe(3);
        expect(game.players[1].taken).toBe(1);
    });

    it('最後の石を取った人の勝ち。そのあとの操作は断る', () => {
        const game = makeGame(1, { piles: 3 });
        playMoves(game, [[0, 3], [1, 4], [2, 5]]); // 席0が最後の山を取る
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(1, { type: 'take', pile: 0, count: 1 })).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
        expect(game.actors()).toEqual([]);
    });

    it('ミゼア：最後の石を取った人の負け', () => {
        const game = makeGame(1, { rule: 'misere' });
        playMoves(game, [[0, 3], [1, 4], [2, 5]]);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
        expect(game.logs.at(-1)).toMatch(/負け/);
    });

    it('1回に取れる数の上限を守る（上限を超える手は断り、状態を変えない）', () => {
        const game = makeGame(1, { limit: 2 });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'take', pile: 2, count: 3 })).toBe(false);
        expect(game.lastError).toMatch(/2個まで/);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'take', pile: 2, count: 2 })).toBe(true);
        expect(game.maxTake(0)).toBe(2);
    });

    it('不正な操作は、理由を返して状態を変えない', () => {
        const game = makeGame();
        const before = snapshot(game);
        const bad = [
            [1, { type: 'take', pile: 0, count: 1 }, 'あなたの番ではありません'],
            [0, { type: 'take', pile: 3, count: 1 }, 'その山はありません'],
            [0, { type: 'take', pile: -1, count: 1 }, 'その山はありません'],
            [0, { type: 'take', pile: 0, count: 0 }, '1個以上取ってください'],
            [0, { type: 'take', pile: 0, count: 1.5 }, '1個以上取ってください'],
            [0, { type: 'take', pile: 0, count: 4 }, 'その山には、そんなに石がありません'],
            [0, { type: 'take', pile: '0', count: 1 }, 'その山はありません'],
            [0, { type: 'pass' }, '今はその操作はできません'],
            [0, null, '操作が正しくありません'],
            [5, { type: 'take', pile: 0, count: 1 }, '参加していません']
        ];
        bad.forEach(([seat, command, message]) => {
            expect(game.applyCommand(seat, command), message).toBe(false);
            expect(game.lastError).toBe(message);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('記録する操作は type・pile・count だけ（余計な項目は捨てる）', () => {
        const game = makeGame();
        game.applyCommand(0, { type: 'take', pile: 0, count: 1, junk: 'x'.repeat(50) });
        expect(game.commands[0].command).toEqual({ type: 'take', pile: 0, count: 1 });
    });

    it('イベント：取った・手番・終わり', () => {
        const game = makeGame(1, { piles: 3 });
        playMoves(game, [[0, 3]]);
        expect(game.events.map(e => e.type)).toEqual(['turn', 'take', 'turn']);
        expect(game.events[1]).toMatchObject({ seat: 0, pile: 0, count: 3, left: 0 });
        playMoves(game, [[1, 4], [2, 5]]);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [0], lastSeat: 0 });
    });
});

describe('ビュー', () => {
    it('伏せる情報はなく、シードは入らない。山・設定・直前の手が入る', () => {
        const game = makeGame(7, { layout: 'random', piles: 4 });
        playMoves(game, [[0, 1]]);
        const a = createGameView(game, 0);
        const b = createGameView(game, 1);
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
        expect(JSON.stringify(a)).not.toMatch(/seed/);
        expect(a.piles).toEqual(game.piles);
        expect(a.initial).toEqual(game.initial);
        expect(a.config).toEqual({ piles: 4, layout: 'random', maxStones: 7, rule: 'normal', limit: 0 });
        expect(a.lastMove).toEqual({ seat: 0, pile: 0, count: 1 });
        expect(createGameView(game, null).you).toBe(null);
    });
});

describe('記録からの再現', () => {
    const settingsList = [
        {}, { piles: 4 }, { piles: 5, layout: 'random', maxStones: 9 }, { rule: 'misere' }, { limit: 3 }, { rule: 'misere', limit: 2, layout: 'random', piles: 4 }
    ];
    settingsList.forEach(options => {
        it(`CPU が最後まで打った記録から、同じゲームを作り直せる（${JSON.stringify(options)}）`, () => {
            const game = new Game(players(2, true), { seed: 13, ...options });
            let steps = 0;
            while (!game.isOver() && steps++ < 1000) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.winners).toEqual(game.winners);
        });
    });

    it('途中までの記録からも再現でき、続きを同じように打てる', () => {
        const game = makeGame(3, { layout: 'random', piles: 4 });
        playMoves(game, [[0, 1]]);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.piles).toEqual(game.piles);
        expect(again.turn).toBe(game.turn);
        again.applyCommand(again.turn, { type: 'take', pile: 1, count: 1 });
        game.applyCommand(game.turn, { type: 'take', pile: 1, count: 1 });
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('通らない操作が混じった記録は、再現できず例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 0, command: { type: 'take', pile: 0, count: 99 } }])).toThrow();
    });
});
