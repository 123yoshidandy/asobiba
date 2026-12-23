import { describe, it, expect } from 'vitest';
import Game, { DECK, JOKER, JOKER2, isPair, removePairs, bucketOf, rankOf, normalizeMode } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, draw, identity, snapshot } from './helpers.js';

const allCards = (game) => [...game.players.flatMap(p => p.hand), ...game.discards.flat(), ...(game.hidden ? [game.hidden] : [])];
const playOut = (game, profile) => {
    for (let i = 0; i < 5000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn, profile);
    return game;
};

describe('配る', () => {
    it.each([2, 3, 4, 5])('%i人：53枚を配りきり、そろった札を捨てる', (count) => {
        const game = makeGame(7, count);
        expect(allCards(game).sort()).toEqual([...DECK, JOKER].sort());
        game.players.forEach(p => expect(removePairs(p.hand).pairs).toEqual([]));
        game.discards.forEach(([a, b]) => expect(isPair(a, b)).toBe(true));
        expect(game.players.filter(p => p.hand.includes(JOKER)).length).toBe(1);
    });

    it('ジジ抜き：ジョーカーを使わず、1枚を伏せて抜く', () => {
        const game = makeGame(7, 4, 'jiji');
        expect(DECK).toContain(game.hidden);
        expect(allCards(game).sort()).toEqual([...DECK].sort());
        expect(allCards(game)).not.toContain(JOKER);
    });

    it('人数は2〜5人。知らないルールの名前はババ抜きにする', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(6))).toThrow();
        expect(normalizeMode('x')).toBe('baba');
        expect(new Game(players(3), { seed: 1, mode: 'jiji' }).mode).toBe('jiji');
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });
});

describe('引く', () => {
    it('手番の人が、1つ前の席から引く。そろわなければ右端に加える', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S'], ['4S', '5S'], ['6S', JOKER]], turn: 1 });
        expect(game.target()).toBe(0);
        expect(game.applyCommand(0, { type: 'draw', index: 0 })).toBe(false); // 手番でない
        expect(game.applyCommand(1, { type: 'draw', index: 2 })).toBe(false); // ない場所
        expect(game.applyCommand(1, { type: 'draw', index: 1.5 })).toBe(false);
        expect(draw(game, 1)).toBe(true);
        expect(game.players[0].hand).toEqual(['2S']);
        expect(game.players[1].hand).toEqual(['4S', '5S', '3S']);
        expect(game.turn).toBe(2);
        expect(game.target()).toBe(1);
    });

    it('同じ数字がそろったら、2枚を捨てる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S'], ['4S', '3H'], ['6S', JOKER]], turn: 1 });
        const before = game.discards.length;
        draw(game, 1);
        expect(game.players[1].hand).toEqual(['4S']);
        expect(game.discards.length).toBe(before + 1);
        expect(game.discards.at(-1)).toEqual(['3H', '3S']);
        expect(game.events.at(-1).pair).toEqual(['3H', '3S']);
    });

    it('ジョーカーは、どの札ともそろわない', () => {
        expect(isPair(JOKER, JOKER)).toBe(false);
        expect(isPair(JOKER, 'AS')).toBe(false);
        expect(isPair('AS', 'AH')).toBe(true);
        expect(isPair('AS', '2S')).toBe(false);
    });

    it('手札がなくなった人は、あがって飛ばされる', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['2S'], ['4S', '5S'], ['6S', JOKER], ['7S', '8S']], turn: 1 });
        draw(game, 0); // 席1が席0の最後の1枚を引く
        expect(game.finished).toEqual([0]);
        expect(game.turn).toBe(2);
        draw(game, 0); // 席2が席1から
        expect(game.turn).toBe(3);
        draw(game, 0);
        expect(game.turn).toBe(1); // 席0は飛ばす
        expect(game.target()).toBe(3);
    });

    it('引かれてなくなった人と、そろえてなくなった人が同時なら、引かれた人が先のあがり', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S'], ['3H'], ['6S', JOKER, '7S']], turn: 1 });
        draw(game, 0);
        expect(game.finished).toEqual([0, 1]);
        expect(game.isOver()).toBe(true);
        expect(game.loser).toBe(2);
        expect(game.winners).toEqual([0, 1]);
    });

    it('最後の1人になったら終わり。ババを持っている人の負け', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['3S', JOKER], ['3H']], turn: 1 });
        draw(game, 1); // ババを引く
        expect(game.isOver()).toBe(false);
        expect(game.turn).toBe(0);
        draw(game, 0); // 3 がそろって、席0があがり
        expect(game.isOver()).toBe(true);
        expect(game.loser).toBe(1);
        expect(game.players[1].hand).toEqual([JOKER]);
        expect(game.applyCommand(1, { type: 'draw', index: 0 })).toBe(false);
    });

    it.each([[2, 'baba'], [3, 'baba'], [5, 'baba'], [2, 'jiji'], [4, 'jiji']])('%i人の%s：最後まで進み、残るのは1枚', (count, mode) => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = playOut(new Game(players(count, true), { seed, mode }));
            expect(game.isOver()).toBe(true);
            expect(game.finished.length).toBe(count - 1);
            const last = game.players[game.loser].hand;
            expect(last.length).toBe(1);
            if (mode === 'baba') expect(last[0]).toBe(JOKER);
            else expect(rankOf(last[0])).toBe(rankOf(game.hidden));
        }
    });
});

describe('並べる', () => {
    it('手札を並べ替え、1枚を飛び出させる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S'], ['5S', '6S'], ['7S', JOKER]], turn: 1 });
        expect(game.applyCommand(0, { type: 'arrange', order: [2, 0, 1], raised: 0 })).toBe(true);
        expect(game.players[0].hand).toEqual(['4S', '2S', '3S']);
        expect(game.raised[0]).toBe(0);
        expect(game.events.at(-1)).toMatchObject({ type: 'arrange', seat: 0, moved: true });
    });

    it('正しくない並べ方は断り、状態を変えない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S'], ['5S', '6S'], ['7S', JOKER]], turn: 1 });
        const before = snapshot(game);
        [{ order: [0, 1] }, { order: [0, 0, 1] }, { order: [0, 1, 3] }, { order: 'x' }, { order: [0, 1, 2], raised: 3 }, { order: [0, 1, 2], raised: -1 }]
            .forEach(command => expect(game.applyCommand(0, { type: 'arrange', ...command })).toBe(false));
        expect(snapshot(game)).toBe(before);
    });

    it('飛び出した札より前が引かれたら、場所を詰める。その札が引かれたら、なくなる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S'], ['5S', '6S'], ['7S', JOKER]], turn: 1 });
        game.applyCommand(0, { type: 'arrange', order: [0, 1, 2], raised: 2 });
        draw(game, 0);
        expect(game.raised[0]).toBe(1);
        setup(game, { hands: [['2S', '3S', '4S'], ['5S', '6S'], ['7S', JOKER]], turn: 1 });
        game.applyCommand(0, { type: 'arrange', order: [0, 1, 2], raised: 1 });
        draw(game, 1);
        expect(game.raised[0]).toBe(null);
    });

    it('引く場所の癖を数える', () => {
        expect([0, 1, 2, 3, 4, 5].map(i => bucketOf(i, 6))).toEqual([0, 0, 1, 1, 2, 2]);
        expect([0, 1].map(i => bucketOf(i, 2))).toEqual([0, 2]);
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S', '4S'], ['5S', '6S'], ['7S', JOKER]], turn: 1 });
        game.applyCommand(0, { type: 'arrange', order: [0, 1, 2], raised: 2 });
        draw(game, 2);
        expect(game.habits[1]).toEqual({ buckets: [0, 0, 1], offered: 1, taken: 1 });
    });
});

describe('知っていること', () => {
    it('引かれた札は、引いた人の右端にあると分かる。並べ替えられると、場所は分からなくなる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S'], ['4S', '5S'], ['6S', JOKER]], turn: 1 });
        draw(game, 1); // 席1が席0から 3S を引く
        expect(game.known[0][1]).toEqual([null, null, '3S']);
        expect(game.known[2][1]).toEqual([null, null, null]); // 見ていただけの人は知らない
        draw(game, 2); // 席2が席1から 3S を引く。席0は場所を追えている
        expect(game.known[0][2]).toEqual([null, null, '3S']);
        game.applyCommand(2, { type: 'arrange', order: [2, 0, 1], raised: null });
        expect(game.known[0][2]).toEqual([null, null, null]);
        expect(game.loose[0][2]).toEqual(['3S']);
    });

    it('並べ方を変えなければ、知っていることは残る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['2S', '3S'], ['4S', '5S'], ['6S', JOKER]], turn: 1 });
        draw(game, 1);
        game.applyCommand(1, { type: 'arrange', order: identity(game, 1), raised: 0 });
        expect(game.known[0][1]).toEqual([null, null, '3S']);
    });

    it('ビューには、ほかの人の手札の中身を入れない', () => {
        const game = makeGame(5, 4);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        const open = new Set([...game.players[0].hand, ...game.discards.flat()]);
        game.players.slice(1).flatMap(p => p.hand).filter(c => !open.has(c)).forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
        expect(text).not.toContain('"hands"');
        expect(view.players[1].count).toBe(game.players[1].hand.length);
    });

    it('引いた札は、関わった2人だけに見せる。ジジ抜きで伏せた札は、終わるまで見せない', () => {
        const game = makeGame(1, 3, 'jiji');
        setup(game, { hands: [['2S', '3S'], ['4S', '5S'], ['6S', '7S']], turn: 1 });
        draw(game, 1);
        const cardFor = (seat) => createGameView(game, seat).events.at(-1).card;
        expect(cardFor(0)).toBe('3S');
        expect(cardFor(1)).toBe('3S');
        expect(cardFor(2)).toBe(null);
        expect(cardFor(null)).toBe(null);
        expect(createGameView(game, 0).hidden).toBe(null);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain(`"${game.hidden}"`);
    });
});

describe('記録からの再現', () => {
    it.each([['baba', 4], ['jiji', 3]])('%s・%i人：途中でも終わりでも、記録から同じ状態になる', (mode, count) => {
        const game = new Game(players(count, true), { seed: 21, mode });
        for (let i = 0; i < 12; i++) runCpuStep(game, cpuActors(game)[0]);
        const half = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(half.players, half.options, half.commands))).toBe(snapshot(game));
        playOut(game);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('記録するのは、決めた項目だけ', () => {
        const game = makeGame(3, 3);
        game.applyCommand(game.turn, { type: 'draw', index: 0, extra: 'x' });
        expect(game.commands.at(-1).command).toEqual({ type: 'draw', index: 0 });
        expect(game.applyCommand(0, { type: 'cheat' })).toBe(false);
        expect(game.applyCommand(9, { type: 'draw', index: 0 })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
    });
});

describe('ジョーカー2枚', () => {
    it('54枚を配り、ジョーカー同士はそろわない', () => {
        const game = new Game(players(4), { seed: 3, jokers: 2 });
        expect(allCards(game).sort()).toEqual([...DECK, JOKER, JOKER2].sort());
        expect(isPair(JOKER, JOKER2)).toBe(false);
    });

    it('項目のない古い保存と、ジジ抜きは1枚', () => {
        expect(new Game(players(3), { seed: 1 }).options.jokers).toBe(1);
        expect(new Game(players(3), { seed: 1, mode: 'jiji', jokers: 2 }).options.jokers).toBe(1);
    });

    it('残りがジョーカーだけになったら終わり、持っている2人の負け', () => {
        const game = new Game(players(3), { seed: 1, jokers: 2 });
        setup(game, { hands: [['3S', JOKER], ['3H'], [JOKER2]], turn: 1 });
        expect(draw(game, 0)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.losers).toEqual([0, 2]);
        expect(game.winners).toEqual([1]);
    });

    it.each([2, 3, 4, 5])('%i人：どの強さでも、CPU だけで最後まで進み、記録から再現できる', (count) => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = playOut(new Game(players(count, true), { seed, jokers: 2 }), PROFILES[['easy', 'normal', 'strong', 'random'][seed % 4]]);
            expect(game.isOver()).toBe(true);
            expect(game.losers.flatMap(s => game.players[s].hand).sort()).toEqual([JOKER, JOKER2]);
            const saved = game.persist();
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });
});
