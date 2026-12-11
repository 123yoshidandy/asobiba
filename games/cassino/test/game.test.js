import { describe, it, expect } from 'vitest';
import Game, {
    DECK, RANKS, valueOf, isFace, captureOptions, buildOptions, legalMoves, scoreRound, captureProblem, buildProblem,
    HAND_SIZE, TABLE_START, MAX_PLAYERS, TARGET_CHOICES, normalizeTarget, BIG_CASSINO, LITTLE_CASSINO
} from '../public/js/game.js';
import { players, makeGame, setup, capture, build, trail, snapshot } from './helpers.js';

const sorted = (list) => list.map(o => [...o].sort().join(',')).sort();

describe('札と数', () => {
    it('52枚で、A=1・2〜10・J=11・Q=12・K=13', () => {
        expect(DECK.length).toBe(52);
        expect(new Set(DECK).size).toBe(52);
        expect(RANKS.map(r => valueOf(`${r}S`))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        expect(isFace('JD')).toBe(true);
        expect(isFace('10D')).toBe(false);
    });

    it('目標の点は 11 か 21（既定 11）', () => {
        expect(TARGET_CHOICES).toEqual([11, 21]);
        expect(normalizeTarget(21)).toBe(21);
        expect(normalizeTarget('7')).toBe(11);
        expect(normalizeTarget(undefined)).toBe(11);
    });
});

describe('配り', () => {
    it.each([2, 3, 4])('%i人：場に4枚・各自に4枚。手札を使い切るたびに配り直し、山札は割り切れる', (count) => {
        const game = makeGame(5, { count });
        expect(game.table.length).toBe(TABLE_START);
        game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
        expect(game.deck.length).toBe(52 - TABLE_START - HAND_SIZE * count);
        expect((52 - TABLE_START) % (HAND_SIZE * count)).toBe(0);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(MAX_PLAYERS + 1))).toThrow();
    });
});

describe('取る', () => {
    it('同じ数の札を取る（取った札と出した札が自分の山へ）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD'], ['9C']], table: ['5C', '2D', 'KS'], deck: 10 });
        expect(capture(game, 0, '5S', ['5C'])).toBe(true);
        expect(game.table).toEqual(['2D', 'KS']);
        expect(game.players[0].captured).toEqual(['5S', '5C']);
        expect(game.turn).toBe(1);
    });

    it('合計で取る：何枚でも。同じ数の札があっても合計で取ってよい（簡易版：選べる）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', 'AD'], ['9C']], table: ['2D', '3C', '4S', 'KS'], deck: 10 });
        expect(capture(game, 0, '9S', ['2D', '3C', '4S'])).toBe(true);
        expect(game.table).toEqual(['KS']);
    });

    it('いくつもの組を、一度に取れる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['6H', 'AD'], ['9C']], table: ['3D', '6C', '2H', '4S', '9D'], deck: 10 });
        expect(capture(game, 0, '6H', ['6C', '2H', '4S'])).toBe(true);
        expect(game.table).toEqual(['3D', '9D']);
    });

    it('合計が合わない・分けられない選びは断る（状態は変わらない）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', 'AD'], ['9C']], table: ['2D', '3C', '4S', '5H'], deck: 10 });
        const before = snapshot(game);
        expect(capture(game, 0, '9S', ['2D', '3C'])).toBe(false);
        expect(capture(game, 0, '9S', [])).toBe(false);
        expect(capture(game, 0, '9S', ['2D', '3C', '4S', '5H'])).toBe(false); // 合計14
        expect(game.lastError).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('絵札は同じランクだけ。合計や組には使えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['KH', 'AD'], ['9C']], table: ['KC', '6D', '7S', 'QS'], deck: 10 });
        expect(captureOptions('KH', game.table, [])).toEqual([['KC']]);
        expect(capture(game, 0, 'KH', ['6D', '7S'])).toBe(false);
        expect(captureProblem('JD', ['JH'], ['JH'], [])).toBe(null);
        expect(captureProblem('4D', ['KC'], ['KC'], [])).not.toBe(null);
        expect(buildOptions('KH', ['KH', 'KD'], ['2C'], [], 0)).toEqual([]);
        expect(buildProblem('4D', ['KC'], ['4D', '9D'], ['KC'], [], 0)).not.toBe(null);
    });

    it('取る札は、選ぶ前に断られる：持っていない札・場にない札・自分の番でない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S'], ['5H']], table: ['5C'], deck: 10 });
        expect(capture(game, 1, '5H', ['5C'])).toBe(false);
        expect(capture(game, 0, '4S', ['5C'])).toBe(false);
        expect(capture(game, 0, '5S', ['5D'])).toBe(false);
        expect(game.applyCommand(0, { type: 'foo' })).toBe(false);
    });

    it('取り方の候補（重ならない組み合わせすべて）', () => {
        expect(sorted(captureOptions('5S', ['5C', '2D', '3H', '4S', 'AD'], []))).toEqual(sorted([['5C'], ['2D', '3H'], ['4S', 'AD'], ['5C', '2D', '3H'], ['5C', '4S', 'AD'], ['2D', '3H', '4S', 'AD'], ['5C', '2D', '3H', '4S', 'AD']]));
        expect(captureOptions('4S', ['KC', 'QD'], [])).toEqual([]);
    });
});

describe('組む', () => {
    const state = (game) => setup(game, { hands: [['4H', '7S', 'QD'], ['9C', '2D']], table: ['3C', 'KD'], deck: 10 });

    it('出した札と場の札を重ねて、手札に残した札の数の組を作る', () => {
        const game = makeGame(1);
        state(game);
        expect(build(game, 0, '4H', ['3C'])).toBe(true);
        expect(game.table).toEqual(['KD']);
        expect(game.builds).toEqual([{ id: 'b1', cards: ['4H', '3C'], value: 7, owner: 0 }]);
        expect(game.players[0].captured).toEqual([]);
        expect(game.events.at(-1).build.value).toBe(7);
    });

    it('手札にその数の札が残らないときは、組めない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4H', 'QD'], ['9C']], table: ['3C'], deck: 10 });
        expect(build(game, 0, '4H', ['3C'])).toBe(false);
        expect(game.lastError).toContain('7');
    });

    it('合計が10を超える組は作れない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9H', '10S'], ['9C']], table: ['5C'], deck: 10 });
        expect(build(game, 0, '9H', ['5C'])).toBe(false);
    });

    it('組はその数の札で取れる。取ると組の札もすべて自分の山へ', () => {
        const game = makeGame(1);
        state(game);
        build(game, 0, '4H', ['3C']);
        expect(capture(game, 1, '2D', ['b1'])).toBe(false); // 数が違う
        expect(capture(game, 1, '9C', ['b1'])).toBe(false);
        game.players[1].hand = ['7D', '2D'];
        expect(capture(game, 1, '7D', ['b1'])).toBe(true);
        expect(game.builds).toEqual([]);
        expect(game.players[1].captured).toEqual(['7D', '4H', '3C']);
    });

    it('組は、バラの札と合わせて、いっしょに取れる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['7D', 'AS'], ['9C']], table: ['3C', '4D', '7C'], builds: [{ id: 'b1', cards: ['5S', '2H'], value: 7, owner: 1 }], turn: 0, deck: 10 });
        expect(capture(game, 0, '7D', ['b1', '7C', '3C', '4D'])).toBe(true);
        expect(game.table).toEqual([]);
        expect(game.players[0].captured.length).toBe(6);
    });

    it('自分の組には足せて、相手の組には足せない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['2D', '9H', '5S'], ['9C']], table: [], builds: [{ id: 'b1', cards: ['3C', '2S'], value: 5, owner: 0 }, { id: 'b2', cards: ['AC', '2C'], value: 3, owner: 1 }], deck: 10 });
        expect(build(game, 0, '2D', ['b2'])).toBe(false);
        // 自分の5の組に2を足して7（手札に7はない）→ 断る。手札の9を残して4の...ではなく 5 + 2 = 7 は不可
        expect(build(game, 0, '2D', ['b1'])).toBe(false);
        game.players[0].hand = ['2D', '7H', '5S'];
        expect(build(game, 0, '2D', ['b1'])).toBe(true);
        expect(game.builds.find(b => b.value === 7).cards.sort()).toEqual(['2D', '2S', '3C']);
        expect(game.builds.length).toBe(2);
    });

    it('組む手の候補は、手札に残る数の組だけ', () => {
        const options = buildOptions('4H', ['4H', '7S', '9D'], ['3C', '5D', 'KD'], [], 0);
        expect(options.map(o => o.value).sort()).toEqual([7, 9]);
        expect(options.find(o => o.value === 9).take).toEqual(['5D']);
    });
});

describe('置く', () => {
    it('どの札も、いつでも場に置ける（取れるときも）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD'], ['9C']], table: ['5C'], deck: 10 });
        expect(trail(game, 0, '5S')).toBe(true);
        expect(game.table).toEqual(['5C', '5S']);
        expect(game.events.at(-1).action).toBe('trail');
    });

    it('置くときに場の札は選べない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S', 'AD'], ['9C']], table: ['5C'], deck: 10 });
        expect(game.applyCommand(0, { type: 'play', card: '5S', action: 'trail', take: ['5C'] })).toBe(false);
    });

    it('打てる手の一覧は、置く手を必ず含む（進まなくならない）', () => {
        const moves = legalMoves(['4S', 'KD'], ['9C'], [], 0);
        expect(moves.filter(m => m.action === 'trail').length).toBe(2);
    });
});

describe('点', () => {
    it('札の枚数3点・スペード1点・大カシノ2点・小カシノ1点・A 1枚1点', () => {
        const a = [BIG_CASSINO, LITTLE_CASSINO, 'AS', 'AH', '3S', '4S', '5S', '6C', '7C', '8C', '9C'];
        const b = ['KD', 'QD', 'AD', 'JC', 'JD', '5C', '7H', '8D'];
        const d = scoreRound([a, b]);
        expect(d.cards.winner).toBe(0);
        expect(d.spades.counts).toEqual([5, 0]);
        expect(d.spades.winner).toBe(0);
        expect(d.big).toBe(0);
        expect(d.little).toBe(0);
        expect(d.aces.counts).toEqual([2, 1]);
        expect(d.points).toEqual([3 + 1 + 2 + 1 + 2, 1]);
    });

    it('札の枚数・スペードが同数なら、だれにも入らない', () => {
        const d = scoreRound([['AS', '3S', '4D'], ['KS', 'QS', '5D']]);
        expect(d.cards.winner).toBe(null);
        expect(d.spades.winner).toBe(null);
        expect(d.points).toEqual([1, 0]);
    });

    it('1ラウンドの全部の札を数えると、合計11点', () => {
        const half = DECK.filter((_, i) => i % 2 === 0);
        const other = DECK.filter((_, i) => i % 2 === 1);
        const d = scoreRound([half, other]);
        const total = d.points.reduce((s, p) => s + p, 0);
        expect(total).toBeLessThanOrEqual(11);
        const d3 = scoreRound([DECK.slice(0, 30), DECK.slice(30)]);
        expect(d3.points.reduce((s, p) => s + p, 0)).toBe(3 + 1 + 2 + 1 + 4 - (d3.spades.winner === null ? 1 : 0));
    });
});

describe('ラウンドと終局', () => {
    it('最後の1手のあと、場に残った札（組の札も）は最後に取った人のもの', () => {
        const game = makeGame(1);
        setup(game, { hands: [['5S'], []], table: ['KC'], builds: [{ id: 'b1', cards: ['2D', '3D'], value: 5, owner: 1 }], turn: 0, deck: 0, lastCapturer: 1, captured: [[], ['AC']] });
        expect(trail(game, 0, '5S')).toBe(true);
        expect(game.history.length).toBe(1);
        expect(game.lastRound.details.cards.counts[1]).toBe(5);
        expect(game.round).toBe(2);
    });

    it('手札を使い切ったら配り直す（山札があるあいだ）', () => {
        const game = makeGame(2);
        const dealt = game.deck.length;
        for (let i = 0; i < 8; i++) expect(trail(game, game.turn, game.players[game.turn].hand[0])).toBe(true);
        expect(game.dealNo).toBe(2);
        expect(game.deck.length).toBe(dealt - 8);
        game.players.forEach(p => expect(p.hand.length).toBe(4));
    });

    it('目標の点に届いた人がいれば終わる。一番が同点なら続く', () => {
        const game = makeGame(1, { target: 11 });
        game.players[0].score = 10;
        game.players[1].score = 10;
        setup(game, { hands: [['5S'], []], table: [], turn: 0, deck: 0, lastCapturer: 0, captured: [[BIG_CASSINO, LITTLE_CASSINO, 'AC'], ['AD', 'AH', 'KD', 'QD', 'JD']] });
        expect(trail(game, 0, '5S')).toBe(true);
        expect(game.isOver()).toBe(false); // 同点なら続く：どちらも 10 +（4 対 6）
        expect(game.round).toBe(2);
    });

    it('最初に出す人は、ラウンドごとに進む', () => {
        const game = makeGame(3, { count: 3 });
        expect(game.first).toBe(0);
        setup(game, { hands: [['5S'], [], []], table: [], turn: 0, deck: 0 });
        trail(game, 0, '5S');
        expect(game.round).toBe(2);
        expect(game.first).toBe(1);
        expect(game.turn).toBe(1);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('全員がでたらめに打って最後まで進み、記録から同じ局面を再現できる（シード %i・%i人）', (seed, count) => {
        const game = makeGame(seed, { count });
        let n = 0;
        while (!game.isOver() && n++ < 3000) {
            const moves = game.legalFor(game.turn);
            const move = moves[(n * 7 + seed) % moves.length];
            expect(game.applyCommand(game.turn, { type: 'play', card: move.card, action: move.action, take: move.take }), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('記録に合わない操作は、再現で例外になる', () => {
        const game = makeGame(4);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'play', card: 'AS', action: 'trail', take: [] } }])).toThrow();
    });

    it('同じシードなら、同じ配り', () => {
        expect(makeGame(9).table).toEqual(makeGame(9).table);
        expect(makeGame(9).players[0].hand).toEqual(makeGame(9).players[0].hand);
        expect(makeGame(9).table).not.toEqual(makeGame(10).table);
    });
});
