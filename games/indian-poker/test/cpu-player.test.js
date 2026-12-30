import { describe, it, expect } from 'vitest';
import Game, { power } from '../public/js/game.js';
import {
    normalizeLevel, LEVELS, PROFILES, cpuActors, runCpuStep, suggest, posterior, winChance, analyzeObservation, observationFromView
} from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, act, snapshot } from './helpers.js';

const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（同じシードなので毎回同じ。2人の勝ちの割合で比べる）', () => {
        const games = 300;
        const strong = runMatches({ games, profiles: ['strong', 'normal'], rounds: 20 });
        const normal = runMatches({ games, profiles: ['normal', 'easy'], rounds: 20 });
        expect(strong.stuck + normal.stuck).toBe(0);
        expect(strong.wins[0] / strong.finished).toBeGreaterThan(0.56);
        expect(normal.wins[0] / normal.finished).toBeGreaterThan(0.72);
        expect(mean(strong.chips[0])).toBeGreaterThan(mean(strong.chips[1]) + 8);
        expect(mean(normal.chips[0])).toBeGreaterThan(mean(normal.chips[1]) + 8);
    }, 60000);

    it.each(['easy', 'normal', 'strong', 'random'])('%s：どの局面でも、通る手だけを選び、止まらずに終局まで進む', (level) => {
        [[1, 2], [2, 3], [3, 4]].forEach(([seed, count]) => {
            const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed, rounds: 10 });
            for (let i = 0; i < 6000 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                expect(seat, '動く CPU がいない').not.toBeUndefined();
                expect(runCpuStep(game, seat, PROFILES[level]), game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        });
    });

    it('同じ局面なら、同じ手を選ぶ（再現がずれない）。ゲームの乱数も、状態も使わない', () => {
        const a = makeGame(4, 3);
        const b = makeGame(4, 3);
        a.random();
        const before = snapshot(b);
        Object.keys(PROFILES).forEach(key => {
            const level = PROFILES[key];
            const x = new Game(a.persist().players, a.persist().options, []);
            const y = new Game(b.persist().players, b.persist().options, []);
            expect(runCpuStep(x, x.turn, level)).toBe(true);
            expect(runCpuStep(y, y.turn, level)).toBe(true);
            expect(x.commands).toEqual(y.commands);
        });
        expect(snapshot(b)).toBe(before);
    });
});

describe('自分の札をのぞかない', () => {
    // 自分の札だけを入れ替えた2つのゲームで、同じ手を選ぶ（残りは同じ）
    it.each(['easy', 'normal', 'strong', 'hint'])('%s：自分の札が違っても、同じ手を選ぶ（何手目でも）', (key) => {
        for (let seed = 1; seed <= 40; seed++) {
            const a = makeGame(seed, 3);
            for (let step = 0; step < 6 && a.phase === 'bet'; step++) {
                const seat = a.turn;
                // 今の局面を作り直し、動く席の札だけを別の札に替える
                const saved = a.persist();
                const b = Game.replay(saved.players, saved.options, saved.commands);
                b.players[seat].card = a.players[seat].card === 13 ? 2 : 13;
                expect(b.observe(seat)).toEqual(a.observe(seat));
                expect(runCpuStep(a, seat, PROFILES[key])).toBe(true);
                expect(runCpuStep(b, seat, PROFILES[key])).toBe(true);
                expect(b.commands.at(-1).command).toEqual(a.commands.at(-1).command);
            }
        }
    });

    it('CPU とヒントが読む情報（observe）に、自分の札は入らない', () => {
        const game = makeGame(8, 4);
        game.players.forEach(p => {
            const obs = game.observe(p.id);
            expect(obs.cards[p.id]).toBe(null);
            expect(JSON.stringify(Object.keys(obs).sort())).toBe(JSON.stringify(['cards', 'history', 'inHand', 'seat']));
        });
    });

    it('ビューから作った見える情報は、ゲームから作ったものと同じ（オンライン対戦の画面の読みも同じ）', () => {
        const game = makeGame(9, 4);
        act(game, 'raise', 20);
        act(game, 'fold');
        const seat = game.turn;
        const fromGame = game.observe(seat);
        const fromView = observationFromView(createGameView(game, seat));
        expect(fromView).toEqual(fromGame);
    });
});

describe('自分の札の読み', () => {
    const obs = (cards, history = []) => ({ seat: 0, cards, inHand: cards.map(() => true), history });
    const entry = (kind, facing = false) => ({ seat: 1, kind, facing, toCall: facing ? 20 : 0, pot: 30, alive: [0, 1] });

    it('見えている札は、自分の札の候補から減る。全部の枚数が見えていれば、その数字ではない', () => {
        const post = posterior(obs([null, 7]));
        expect(post.reduce((s, p) => s + p, 0)).toBeCloseTo(1);
        expect(post[7]).toBeLessThan(post[8]);
        expect(post[0]).toBe(0);
        // 3人で 7 が4枚とも見えたら、自分は 7 ではない（4人のとき）
        const four = posterior({ seat: 0, cards: [null, 7, 7, 7], inHand: [true, true, true, true], history: [] });
        expect(four[7]).toBeGreaterThan(0);
    });

    it('相手が強気に上げたら、自分の札は弱そう。降りたら、強そう（相手の目には、自分の札が映っているから）', () => {
        const cards = [null, 7];
        for (const model of ['simple', 'modeled']) {
            const raised = posterior(obs(cards, [entry('raise')]), 1, model);
            const folded = posterior(obs(cards, [entry('fold', true)]), 1, model);
            const none = posterior(obs(cards), 1, model);
            const o = obs(cards);
            expect(winChance(o, raised), model).toBeLessThan(winChance(o, none));
            expect(winChance(o, folded), model).toBeGreaterThan(winChance(o, none));
        }
    });

    it('evidence を 0 にすると、動きの記録を使わない', () => {
        const o = obs([null, 7], [entry('raise')]);
        expect(posterior(o, 0)).toEqual(posterior(obs([null, 7]), 0));
        expect(analyzeObservation(o, 0).equity).toBeCloseTo(analyzeObservation(obs([null, 7]), 0).equity);
    });

    it('自分より強い札が見えていれば、勝つ確率は、その札を上回る札の見込み', () => {
        // 相手が A（最強）なら、勝てるのは A だけ（残り3枚のうち、同じ A は引き分け扱い）
        const o = obs([null, 1]);
        const post = posterior(o, 0);
        expect(winChance(o, post)).toBeCloseTo(post[1] / 2);
        expect(winChance(obs([null, 2]), posterior(obs([null, 2]), 0))).toBeGreaterThan(0.9);
        // 降りた人の札は、勝負の相手に数えない
        const folded = { ...obs([null, 1, 5]), inHand: [true, false, true] };
        expect(winChance(folded, posterior(folded, 0))).toBeGreaterThan(winChance(obs([null, 1, 5]), posterior(obs([null, 1, 5]), 0)));
        expect(power(1)).toBe(14);
    });
});

describe('つよいの読み', () => {
    it('最後のラウンドで、チップが大きく勝っていて、相手がオールインしたら、降りて逃げ切る', () => {
        const game = makeGame(2, 2);
        game.round = game.options.rounds;
        const first = game.turn;
        const other = 1 - first;
        game.players[first].chips = 40;
        game.players[other].chips = 150;
        game.players.forEach(p => { p.card = 8; });
        expect(game.applyCommand(first, { type: 'allin' })).toBe(true);
        expect(runCpuStep(game, other, PROFILES.strong)).toBe(true);
        expect(game.commands.at(-1).command.type).toBe('fold');
    });
});

describe('賭け方の傾向', () => {
    it('見えている札がみんな弱ければ上げ、強い札が見えれば、大きな賭けには降りる（つよい）', () => {
        const weakTable = makeGame(7, 3);
        const first = weakTable.turn;
        weakTable.players.forEach(p => { if (p.id !== first) p.card = 2; });
        expect(['raise', 'allin']).toContain(suggest(weakTable, first).type);

        const strongTable = makeGame(7, 3);
        act(strongTable, 'raise', 60); // 先に大きく賭ける
        const second = strongTable.turn;
        strongTable.players.forEach(p => { if (p.id !== second) p.card = 1; });
        expect(suggest(strongTable, second).type).toBe('fold');
    });
});
