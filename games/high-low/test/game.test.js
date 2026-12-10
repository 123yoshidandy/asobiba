import { describe, it, expect } from 'vitest';
import Game, { DECK, LIVES, TURNS, strengthOf, multiplierFor, oddsOf, countRanks } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, stack, guess, snapshot, players } from './helpers.js';

const playOut = (game, profile = PROFILES.normal, limit = 5000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn, profile);
    return game;
};

describe('配り方と強さ', () => {
    it('52枚から1枚を場に出し、残りの51枚が山札になる（ジョーカーなし）', () => {
        const game = makeGame(3);
        expect(game.deck).toHaveLength(51);
        const all = [game.field, ...game.deck];
        expect(new Set(all).size).toBe(52);
        expect([...all].sort()).toEqual([...DECK].sort());
        expect(all).not.toContain('JK');
    });

    it('強さは 2 が最弱、A が最強（スートは関係ない）', () => {
        expect(strengthOf('2S')).toBeLessThan(strengthOf('3S'));
        expect(strengthOf('KH')).toBeLessThan(strengthOf('AC'));
        expect(strengthOf('TD')).toBeLessThan(strengthOf('JD'));
        expect(strengthOf('7S')).toBe(strengthOf('7H'));
    });

    it('同じシードなら同じ並び、違うシードなら違う並び', () => {
        expect(makeGame(5).field).toBe(makeGame(5).field);
        expect(makeGame(5).deck).toEqual(makeGame(5).deck);
        expect(makeGame(5).deck).not.toEqual(makeGame(6).deck);
    });

    it('人数は1〜4人', () => {
        expect(() => new Game([], {})).toThrow();
        expect(() => new Game(players(5), {})).toThrow();
        [1, 2, 3, 4].forEach(n => expect(new Game(players(n), { seed: 1 }).players).toHaveLength(n));
    });

    it('残りの札の数え上げ：高い札・低い札・同じ強さの札の枚数', () => {
        const counts = countRanks(DECK);
        expect(oddsOf(counts, '7H')).toEqual({ high: 28, low: 20, same: 4 });
        expect(oddsOf(counts, '2S')).toEqual({ high: 48, low: 0, same: 4 });
        expect(oddsOf(counts, 'AS')).toEqual({ high: 0, low: 48, same: 4 });
    });
});

describe('予想（1人用）', () => {
    it('当たると、10点×倍率が入り、連続が増える。めくった札が新しい場の札になる', () => {
        const game = makeGame();
        stack(game, '7H', ['KD', '2S', '9C']);
        expect(guess(game, 'high')).toBe(true);
        const p = game.players[0];
        expect([p.score, p.streak, p.best, p.correct]).toEqual([10, 1, 1, 1]);
        expect(game.field).toBe('KD');
        expect(game.last).toMatchObject({ n: 1, from: '7H', card: 'KD', choice: 'high', result: 'hit', gained: 10, multiplier: 1 });
        expect(guess(game, 'low')).toBe(true);
        expect([p.score, p.streak]).toEqual([20, 2]);
        expect(game.field).toBe('2S');
    });

    it('外れると、ライフが1つ減り、連続が 0 に戻る（最高は残る）', () => {
        const game = makeGame();
        stack(game, '7H', ['KD', '9S', '3C', '4D']);
        guess(game, 'high');
        guess(game, 'low');          // 9 は 勝つ側の K より低い → 当たり（K → 9）
        expect(game.players[0].streak).toBe(2);
        guess(game, 'high');         // 9 → 3 は低い → 外れ
        const p = game.players[0];
        expect([p.lives, p.streak, p.best, p.misses]).toEqual([LIVES - 1, 0, 2, 1]);
        expect(game.last.result).toBe('miss');
        expect(game.isOver()).toBe(false);
    });

    it('同じ強さは引き分け：ライフも連続も変わらず、続けられる', () => {
        const game = makeGame();
        stack(game, '9H', ['9S', 'AD', '2C']);
        guess(game, 'high');
        const p = game.players[0];
        expect([p.lives, p.streak, p.score, p.ties]).toEqual([LIVES, 0, 0, 1]);
        expect(game.last.result).toBe('tie');
        expect(game.field).toBe('9S');
        expect(game.turn).toBe(0);
        expect(game.isOver()).toBe(false);
        guess(game, 'high');
        expect(game.players[0].streak).toBe(1);
    });

    it('倍率：連続 0〜2 で ×1、3〜5 で ×2、…、最大 ×5', () => {
        expect([0, 2, 3, 5, 6, 9, 12, 20].map(multiplierFor)).toEqual([1, 1, 2, 2, 3, 4, 5, 5]);
        const game = makeGame();
        stack(game, '2S', ['3S', '4S', '5S', '6S', '7S']);
        for (let i = 0; i < 5; i++) guess(game, 'high');
        // 10 + 10 + 10 + 20 + 20
        expect(game.players[0].score).toBe(70);
        expect(game.last).toMatchObject({ gained: 20, multiplier: 2 });
    });

    it('場の札が 2 のときの「ロー」は当たらない（同じ強さなら引き分け）', () => {
        const game = makeGame();
        stack(game, '2S', ['5D', '2H']);
        guess(game, 'low');
        expect(game.last.result).toBe('miss');
        stack(game, '2S', ['2H']);
        guess(game, 'low');
        expect(game.last.result).toBe('tie');
    });

    it('ライフがなくなると終わる', () => {
        const game = makeGame();
        stack(game, '7H', ['2S', '5D', 'AD', '3C', '9H']);
        ['high', 'low', 'low'].slice(0, LIVES).forEach(choice => guess(game, choice));
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('lives');
        expect(game.winners).toEqual([0]);
        expect(guess(game, 'high')).toBe(false);
    });

    it('山札を使い切ると終わる（ライフが残っていても）', () => {
        const game = makeGame();
        stack(game, '2S', ['3S', '4S']);
        guess(game, 'high');
        expect(game.isOver()).toBe(false);
        guess(game, 'high');
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('deck');
        expect(game.players[0].lives).toBe(LIVES);
    });

    it('断る操作は、状態を変えない', () => {
        const game = makeGame();
        const before = snapshot(game);
        [[0, { type: 'guess', choice: 'middle' }], [0, { type: 'guess' }], [0, { type: 'pass' }], [0, null], [0, 'guess'], [1, { type: 'guess', choice: 'high' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('予想（交代制）', () => {
    it('当たるあいだは同じ人が続け、外れたら次の人に交代する', () => {
        const game = makeGame(1, 3);
        stack(game, '7H', ['KD', 'AS', '2C', '9D']);
        guess(game, 'high');
        expect(game.turn).toBe(0);
        guess(game, 'high');
        expect(game.turn).toBe(0);
        guess(game, 'high');       // A → 2 は外れ
        expect(game.turn).toBe(1);
        expect(game.players[0]).toMatchObject({ best: 2, streak: 0, turns: 1 });
        expect(game.last).toMatchObject({ result: 'miss', seat: 0, streak: 2 });
    });

    it('自分の番でない人の操作は断る', () => {
        const game = makeGame(1, 2);
        expect(game.applyCommand(1, { type: 'guess', choice: 'high' })).toBe(false);
        expect(game.lastError).toMatch(/番/);
        expect(game.commands).toHaveLength(0);
    });

    it('引き分けでは番は替わらない', () => {
        const game = makeGame(1, 2);
        stack(game, '5H', ['5S', '6S']);
        guess(game, 'high');
        expect(game.turn).toBe(0);
    });

    it(`全員が ${TURNS} 回ずつ番を終えたら終わり。最高の連続が多い人の勝ち`, () => {
        const game = makeGame(1, 2);
        // 席0：2連続→外れ、1連続→外れ、1連続→外れ。席1：外れ、1連続→外れ、1連続→外れ（すべてハイと予想）
        stack(game, '7H', ['KD', 'AS', '3C', '2D', '5H', '2S', '3H', '2C', '4D', '2H', '3D', '2S', '9C']);
        for (let i = 0; i < 12; i++) {
            expect(game.isOver(), `${i}回目`).toBe(false);
            guess(game, 'high');
        }
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('turns');
        expect(game.players.map(p => [p.best, p.turns])).toEqual([[2, TURNS], [1, TURNS]]);
        expect(game.winners).toEqual([0]);
        expect(game.deck).toHaveLength(1);
    });

    it('終わりの決め方：最高の連続→当たった回数。同じなら引き分け', () => {
        const game = makeGame(1, 3);
        const [a, b, c] = game.players;
        [a.best, a.correct, b.best, b.correct, c.best, c.correct] = [4, 6, 4, 7, 2, 9];
        game.players.forEach(p => { p.turns = TURNS; });
        game.endGame('turns');
        expect(game.winners).toEqual([1]);
        expect(game.ranking()).toEqual([{ id: 1, place: 1 }, { id: 0, place: 2 }, { id: 2, place: 3 }]);
        [a.correct, b.correct] = [7, 7];
        game.endGame('turns');
        expect(game.winners).toEqual([0, 1]);
        expect(game.ranking().map(r => r.place)).toEqual([1, 1, 3]);
    });

    it('CPU どうしで最後まで進み、全員が番を終えるか山札が尽きて終わる', () => {
        [2, 3, 4].forEach(n => {
            const game = playOut(new Game(players(n, true), { seed: n }), PROFILES.strong);
            expect(game.isOver()).toBe(true);
            expect(['turns', 'deck']).toContain(game.reason);
            expect(game.winners.length).toBeGreaterThan(0);
            if (game.reason === 'turns') expect(game.players.every(p => p.turns === TURNS)).toBe(true);
        });
    });

    it('1人用では、外れてもライフ以外の交代は起きない', () => {
        const game = makeGame();
        stack(game, '7H', ['2S', '9D']);
        guess(game, 'high');
        expect(game.turn).toBe(0);
        expect(game.players[0].turns).toBe(0);
    });
});

describe('ビュー', () => {
    it('山札の並び・シード・操作の記録は入らず、残りの札の数え上げは入る', () => {
        const game = makeGame(9, 2);
        guess(game, 'high');
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        expect(text).not.toContain('commands');
        expect(view.deckCount).toBe(game.deck.length);
        expect(view.remaining).toEqual(countRanks(game.deck));
        expect(Object.values(view.remaining).reduce((s, n) => s + n, 0)).toBe(game.deck.length);
        expect(view.field).toBe(game.field);
        expect(view.you).toBe(0);
        expect(createGameView(game, null).you).toBe(null);
    });

    it('ログは since より後だけを返す', () => {
        const game = makeGame(2);
        guess(game, 'high');
        const view = createGameView(game, 0, { since: 1 });
        expect(view.logs).toHaveLength(game.logs.length - 1);
        expect(view.logCount).toBe(game.logs.length);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 1], [2, 2], [3, 3], [4, 4]])('記録から同じゲームになる（%i人・シード %i）', (count, seed) => {
        const game = playOut(new Game(players(count, true), { seed }), PROFILES.strong);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録も再現できる', () => {
        const game = makeGame(4, 3, true);
        for (let i = 0; i < 12; i++) runCpuStep(game, game.turn, PROFILES.normal);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('再現できない記録は、理由つきで失敗する', () => {
        const game = makeGame(4);
        expect(() => Game.replay(game.persist().players, game.persist().options, [{ playerId: 0, command: { type: 'guess', choice: 'middle' } }])).toThrow(/再現できませんでした/);
    });
});
