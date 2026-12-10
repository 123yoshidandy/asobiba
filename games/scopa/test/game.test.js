import { describe, it, expect } from 'vitest';
import Game, {
    DECK, SETTEBELLO, MAX_ROUNDS, valueOf, primeOf, capturesFor, legalMoves, scoreRound, sortCards, normalizeTarget, cardName
} from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, snapshot } from './helpers.js';

const cpuGame = (seed, options = {}) => new Game(players(options.count ?? 2, true), { seed, ...options });
// CPU だけで、条件を満たすまで進める
const runUntil = (game, done, profile = PROFILES.normal) => {
    let steps = 0;
    while (!game.isOver() && !done(game) && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('札', () => {
    it('40枚で、数は A=1・2〜7・J=8・Q=9・K=10。プリミエラの値は 7=21・6=18・A=16・5=15・4=14・3=13・2=12・絵札=10', () => {
        expect(DECK.length).toBe(40);
        expect(new Set(DECK).size).toBe(40);
        expect(['AD', '2C', '7S', 'JB', 'QD', 'KC'].map(valueOf)).toEqual([1, 2, 7, 8, 9, 10]);
        expect(['7D', '6C', 'AS', '5B', '4D', '3C', '2S', 'JB', 'QD', 'KC'].map(primeOf)).toEqual([21, 18, 16, 15, 14, 13, 12, 10, 10, 10]);
        expect(cardName(SETTEBELLO)).toBe('コインの7');
    });

    it('手札の並びは、コイン・カップ・剣・棍棒の順に、小さい順', () => {
        expect(sortCards(['KB', '3S', 'AD', '7C', '2D'])).toEqual(['AD', '2D', '7C', '3S', 'KB']);
    });
});

describe('取れる組み合わせ', () => {
    it('同じ数の札があれば、その札を1枚だけ取る（合計では取れない）', () => {
        expect(capturesFor('3B', ['3C', 'AD', '2S'])).toEqual([['3C']]);
        expect(capturesFor('3B', ['3C', '3D', 'AD', '2S'])).toEqual([['3C'], ['3D']]);
    });

    it('同じ数がなければ、合計がその数になる組み合わせを、何枚でも取れる', () => {
        expect(capturesFor('5B', ['2D', '3C', 'KS'])).toEqual([['2D', '3C']]);
        expect(capturesFor('7B', ['AD', '2C', '4S', '6B', 'KS']).sort((a, b) => a.length - b.length)).toEqual([['AD', '6B'], ['AD', '2C', '4S']]);
        expect(capturesFor('KB', ['AD', '2C', '3S', '4B'])).toEqual([['AD', '2C', '3S', '4B']]);
    });

    it('取れなければ空。取れる札があるときは、置く手は打てない', () => {
        expect(capturesFor('4S', ['KC', 'QD'])).toEqual([]);
        expect(legalMoves(['4S', '5B'], ['KC', '5D'])).toEqual([{ card: '4S', take: [] }, { card: '5B', take: ['5D'] }]);
    });
});

describe('配る', () => {
    it.each([[2, 6], [3, 4], [4, 3]])('%i人：場に4枚、3枚ずつ配る。配りきるまで %i回配る', (count, deals) => {
        const game = makeGame(3, { count });
        expect(game.table.length).toBe(4);
        game.players.forEach(p => expect(p.hand.length).toBe(3));
        expect(game.deck.length).toBe(40 - 4 - 3 * count);
        const all = [...game.table, ...game.deck, ...game.players.flatMap(p => p.hand)];
        expect(new Set(all)).toEqual(new Set(DECK));
        // 1ラウンドを進めて、配った回数を数える
        const g = cpuGame(3, { count });
        let dealt = 1;
        let steps = 0;
        while (g.round === 1 && steps++ < 1000) {
            const before = g.dealNo;
            runCpuStep(g, cpuActors(g)[0], PROFILES.normal);
            if (g.round === 1 && g.dealNo > before) dealt = g.dealNo;
        }
        expect(dealt).toBe(deals);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('最初の場に K が3枚以上あるときは、切り直す', () => {
        for (let seed = 1; seed <= 300; seed++) {
            const game = makeGame(seed, { count: 2 });
            expect(game.table.filter(c => c[0] === 'K').length).toBeLessThan(3);
        }
    });

    it('最初に出す人は、ラウンドごとに1つ進む', () => {
        const game = runUntil(cpuGame(5, { count: 3 }), g => g.round === 2);
        expect(game.first).toBe(1);
        expect(game.turn).toBe(1);
    });

    it('目標の点は 7 か 11（それ以外は 7）', () => {
        expect([7, 11, '11', 5, undefined].map(normalizeTarget)).toEqual([7, 11, 11, 7, 7]);
    });
});

describe('手番', () => {
    it('同じ数の札を取ると、場と手札から消え、取った札の山に入る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD', '2D'], ['7C', '9D', 'KS']], table: ['5C', '2C', 'KS'], deck: 20 });
        expect(play(game, 0, '5S', ['5C'])).toBe(true);
        expect(game.table).toEqual(['2C', 'KS']);
        expect(game.players[0].captured).toEqual(['5S', '5C']);
        expect(game.players[0].hand).toEqual(['AD', '2D']);
        expect(game.turn).toBe(1);
        expect(game.commands.at(-1)).toEqual({ playerId: 0, command: { type: 'play', card: '5S', take: ['5C'] } });
    });

    it('合計で取るときは、組み合わせを選べる。記録する take は場の並びの順', () => {
        const game = makeGame(1);
        setup(game, { hands: [['7S', 'AD'], ['7C', '9D']], table: ['AC', '2C', '4S', '6B'], deck: 10 });
        expect(play(game, 0, '7S', ['6B', 'AC'])).toBe(true);
        expect(game.table).toEqual(['2C', '4S']);
        expect(game.commands.at(-1).command.take).toEqual(['AC', '6B']);
    });

    it('取れる札がないときは、場に置く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'AD'], ['7C', '9D']], table: ['KC', 'QD'], deck: 10 });
        expect(play(game, 0, '4S')).toBe(true);
        expect(game.table).toEqual(['KC', 'QD', '4S']);
        expect(game.players[0].captured).toEqual([]);
        expect(game.lastCapturer).toBe(null);
    });

    it('断る操作は、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD', '2D'], ['7C', '9D', 'KS']], table: ['5C', 'AC', '4C', 'KS'], deck: 10 });
        const before = snapshot(game);
        const bad = [
            [1, '7C', []],                 // 自分の番ではない
            [0, '9D', []],                 // 持っていない札
            [0, '5S', []],                 // 取れるのに置く
            [0, '5S', ['AC', '4C']],       // 同じ数の札があるのに、合計で取る
            [0, '5S', ['5C', 'AC']],       // 余計な札を取る
            [0, '5S', ['KS']],             // 取れない札
            [0, '5S', ['5C', '5C']],       // 同じ札を2回
            [0, '5S', ['ZZ']],             // 場にない札
            [0, 'AD', ['4C']],             // 合計が違う
            [0, '2D', ['AC']],             // 1つ足りない
            [5, '5S', ['5C']]              // いない席
        ];
        bad.forEach(([seat, card, take]) => {
            expect(play(game, seat, card, take), JSON.stringify([seat, card, take])).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        [null, 'play', { type: 'pass' }, { type: 'play', card: 5 }, { type: 'play', card: '5S', take: 'x' }].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });

    it('取れない札は、置くしかない（取る札を指定すると断る）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'AD'], ['7C', '9D']], table: ['KC', 'QD'], deck: 10 });
        expect(play(game, 0, '4S', ['KC'])).toBe(false);
        expect(game.lastError).toBe('その札では取れません');
    });
});

describe('スコパ', () => {
    it('場の札を全部取ると、スコパで1点', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4D', 'AD'], ['7C', '9D']], table: ['4C'], deck: 10 });
        expect(play(game, 0, '4D', ['4C'])).toBe(true);
        expect(game.players[0].scopes).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'play', scopa: true });
        expect(game.table).toEqual([]);
    });

    it('合計で全部取っても、スコパ', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5D', 'AD'], ['7C', '9D']], table: ['2C', '3S'], deck: 10 });
        expect(play(game, 0, '5D', ['2C', '3S'])).toBe(true);
        expect(game.players[0].scopes).toBe(1);
    });

    it('最後の1手でのスコパは、数えない。残った札は、最後に取った人のもの', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4D'], ['7C']], table: ['4C', '3S'], deck: 0, turn: 0, lastCapturer: 1, captured: [['AD'], ['AC']] });
        expect(play(game, 0, '4D', ['4C'])).toBe(true);
        expect(game.table).toEqual(['3S']);
        game.turn = 1;
        // 場に3が残る。最後の1手は 7（取れない）なので、場に置いて終わる
        expect(play(game, 1, '7C')).toBe(true);
        const end = game.events.find(e => e.type === 'sweep');
        expect(end).toMatchObject({ seat: 0, cards: ['3S', '7C'] });
        expect(game.history.length).toBe(1);
    });

    it('最後の1手で場を全部取っても、スコパにならない', () => {
        const game = makeGame(1);
        setup(game, { hands: [[], ['4D']], table: ['4C'], deck: 0, turn: 1, captured: [['AD'], []] });
        expect(play(game, 1, '4D', ['4C'])).toBe(true);
        expect(game.history[0]).toBeDefined();
        const round = game.events.find(e => e.type === 'roundEnd');
        expect(round.details.scopes).toEqual([0, 0]);
    });
});

describe('点の数え方', () => {
    const cards = (list) => list.split(' ');

    it('カード・コイン・セッテベッロ・プリミエラ・スコパを、それぞれ1点', () => {
        const a = cards('7D 6D AC 5S 3B 2D KS QB JC 4S 2C 3S');
        const b = cards('5D 7C 6B AD 4D 3D 7S 6S 2B 5C');
        const d = scoreRound([a, b], [1, 0]);
        expect(d.cards).toEqual({ counts: [12, 10], winner: 0 });
        expect(d.coins).toEqual({ counts: [3, 4], winner: 1 });
        expect(d.settebello).toBe(0);
        expect(d.prime.totals).toEqual([65, 76]);
        expect(d.prime.winner).toBe(1);
        expect(d.points).toEqual([3, 2]); // あなた：カード・セッテベッロ・スコパ、相手：コイン・プリミエラ
    });

    it('同数・同点は、だれにも点が入らない', () => {
        const a = cards('7D 6C 5S 4B 2D');
        const b = cards('7C 6S 5B 4D 2C');
        const d = scoreRound([a, b], [0, 0]);
        expect(d.cards.winner).toBe(null);
        expect(d.coins.counts).toEqual([2, 1]);
        expect(d.prime.totals[0]).toBe(21 + 18 + 15 + 14);
        const tie = scoreRound([cards('7D 6C AS 5B'), cards('7C 6S AB 5D')], [0, 0]);
        expect(tie.prime.winner).toBe(null);
    });

    it('4つのスートがそろっていない人は、プリミエラを争えない', () => {
        const d = scoreRound([cards('7D 7C 7S 6D 6C'), cards('2D 2C 2S 2B')], [0, 0]);
        expect(d.prime.totals).toEqual([null, 12 * 4]);
        expect(d.prime.winner).toBe(1);
    });

    it('3人・4人でも数える（同数のトップが2人なら、だれにも入らない）', () => {
        const d = scoreRound([cards('AD 2D 3D'), cards('AC 2C 3C'), cards('AS 2S'), cards('AB')], [0, 0, 2, 0]);
        expect(d.cards.winner).toBe(null);
        expect(d.coins.winner).toBe(0);
        expect(d.points).toEqual([1, 0, 2, 0]);
    });

    it('プリミエラは、各スートで一番値の大きい札を選ぶ', () => {
        const d = scoreRound([cards('AD 7D 2C 6C 4S KS 3B QB')], [0]);
        expect(d.prime.best[0]).toEqual(['7D', '6C', '4S', '3B']);
        expect(d.prime.totals[0]).toBe(21 + 18 + 14 + 13);
    });
});

describe('ラウンドと終わり', () => {
    it('全員 CPU の対戦が、どの人数・目標でも最後まで進み、全部の札が取られる', () => {
        for (const count of [2, 3, 4]) {
            for (const target of [7, 11]) {
                const game = runUntil(cpuGame(7 + count, { count, target }), () => false);
                expect(game.isOver()).toBe(true);
                expect(game.table.length).toBe(0);
                expect(game.winners.length).toBeGreaterThan(0);
                const best = Math.max(...game.players.map(p => p.score));
                expect(game.winners).toEqual(game.players.filter(p => p.score === best).map(p => p.id));
            }
        }
    });

    it('ラウンドの終わりに、取った札は全部で40枚になり、点が足される', () => {
        const game = cpuGame(11, { count: 3 });
        runUntil(game, g => g.history.length === 1);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.details.cards.counts.reduce((s, n) => s + n, 0)).toBe(40);
        expect(game.players.map(p => p.score)).toEqual(end.details.points);
        expect(game.lastRound.round).toBe(1);
    });

    it('目標に届いても、一番が同点なら、次のラウンドで決める', () => {
        const game = makeGame(1);
        setup(game, { hands: [[], ['4D']], table: ['4C'], deck: 0, turn: 1, captured: [['AD', '7D'], ['AC']] });
        game.players[0].score = 6;
        game.players[1].score = 6;
        expect(play(game, 1, '4D', ['4C'])).toBe(true);
        // このラウンドでどちらも7点以上になったとき、一番が同点なら続く
        const [a, b] = game.players.map(p => p.score);
        expect(game.isOver()).toBe(a !== b && Math.max(a, b) >= 7);
        if (!game.isOver()) expect(game.round).toBe(2);
    });

    it(`${MAX_ROUNDS}ラウンドで打ち切り、同点の全員を勝ちとする`, () => {
        const game = makeGame(1);
        game.round = MAX_ROUNDS;
        setup(game, { hands: [[], ['4D']], table: ['4C'], deck: 0, turn: 1, captured: [[], []] });
        game.players[0].score = 3;
        game.players[1].score = 0;
        expect(play(game, 1, '4D', ['4C'])).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toContain(0);
    });

    it('終わったあとの操作は断る', () => {
        const game = runUntil(cpuGame(2), () => false);
        expect(game.applyCommand(0, { type: 'play', card: '7D', take: [] })).toBe(false);
        expect(game.actors()).toEqual([]);
    });
});

describe('ビュー', () => {
    it('ほかの人の手札と山札は見えない', async () => {
        const { createGameView } = await import('../public/js/game-view.js');
        const game = makeGame(4, { count: 3 });
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.captured).toEqual([]);
        expect(view.players.map(p => p.count)).toEqual([3, 3, 3]);
        const text = JSON.stringify(view);
        expect(text).not.toContain('"hands"');
        expect(text).not.toContain('"deck"');
        const deal = view.events.find(e => e.type === 'deal');
        expect(deal.hand).toEqual(game.players[1].hand);
        expect(createGameView(game, null).hand).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('シード %i・%i人：記録から同じ局面になる', (seed, count) => {
        const game = runUntil(cpuGame(seed, { count }), () => false, PROFILES.easy);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('途中の記録からも再現でき、続きを打てる', () => {
        const game = runUntil(cpuGame(8, { count: 3 }), g => g.commands.length >= 40);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        runUntil(copy, () => false);
        expect(copy.isOver()).toBe(true);
    });

    it('記録するのは、決めた項目だけ', () => {
        const game = makeGame(4);
        const move = game.legalFor(0)[0];
        expect(game.applyCommand(0, { type: 'play', card: move.card, take: move.take, extra: 'x' })).toBe(true);
        expect(game.commands.at(-1)).toEqual({ playerId: 0, command: { type: 'play', card: move.card, take: move.take } });
    });

    it('壊れた記録は、再現でエラーになる', () => {
        const game = makeGame(4);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'play', card: 'ZZ', take: [] } }])).toThrow();
    });
});
