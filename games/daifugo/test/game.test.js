import { describe, it, expect } from 'vitest';
import Game, {
    DECK, JOKER, FIRST_CARD, analyzePlay, legalPlays, enumeratePlays, lockFrom, rankOf, sortCards, titlesFor, pointsFor,
    exchangePairs, normalizeRules, normalizeRounds
} from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, pass, snapshot, ALL_RULES, NO_RULES } from './helpers.js';

const cpuGame = (seed, options = {}) => new Game(players(options.count ?? 4, true), { seed, ...options });
// CPU だけで、条件を満たすまで進める
const runUntil = (game, done, profile = PROFILES.normal) => {
    let steps = 0;
    while (!game.isOver() && !done(game) && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('配る', () => {
    it.each([3, 4, 5])('%i人に53枚を配りきり、ダイヤの3を持つ人から始める', (count) => {
        const game = makeGame(3, { count });
        const all = game.players.flatMap(p => p.hand);
        expect(all.length).toBe(53);
        expect(new Set(all)).toEqual(new Set(DECK));
        const sizes = game.players.map(p => p.hand.length);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        expect(game.phase).toBe('play');
        expect(game.players[game.turn].hand).toContain(FIRST_CARD);
    });

    it('人数は3〜5人', () => {
        expect(() => new Game(players(2))).toThrow();
        expect(() => new Game(players(6))).toThrow();
    });

    it('ルールとラウンドの数は、既定と範囲に直す', () => {
        expect(normalizeRules()).toEqual({ revolution: true, eight: true, fall: true, stairs: true, bind: false, spade3: false, jback: false, give7: false, throw10: false, skip5: false, rev9: false, ban: false });
        expect(normalizeRules({ bind: 'on', eight: 'off', fall: false, stairs: true, jback: true })).toMatchObject({ bind: true, eight: false, fall: false, stairs: true, jback: true });
        expect([3, 5, '5', 4, undefined].map(normalizeRounds)).toEqual([3, 5, 5, 3, 3]);
    });
});

describe('出せる形', () => {
    it('1枚・同じ数字・階段を見分ける', () => {
        expect(analyzePlay(['5S'])).toMatchObject({ type: 'single', rank: 2 });
        expect(analyzePlay([JOKER])).toMatchObject({ type: 'single', rank: 13 });
        expect(analyzePlay(['5S', '5H'])).toMatchObject({ type: 'group', count: 2, rank: 2 });
        expect(analyzePlay(['5S', JOKER])).toMatchObject({ type: 'group', count: 2, rank: 2, joker: true });
        expect(analyzePlay(['5S', '6S', '7S'])).toMatchObject({ type: 'seq', low: 2, high: 4 });
        expect(analyzePlay(['KH', 'AH', '2H'])).toMatchObject({ type: 'seq', low: 10, high: 12 });
    });

    it('形にならない組は断る', () => {
        expect(analyzePlay(['5S', '6S'])).toBe(null);           // 階段は3枚から
        expect(analyzePlay(['5S', '6H', '7S'])).toBe(null);     // マークが違う
        expect(analyzePlay(['5S', '7S', '9S'])).toBe(null);
        expect(analyzePlay(['5S', '6H'])).toBe(null);
        expect(analyzePlay(['AS', '2S', '3S'])).toBe(null);     // 2 から 3 へは続かない
        expect(analyzePlay(['5S', '5S'])).toBe(null);
        expect(analyzePlay(['XX'])).toBe(null);
        expect(analyzePlay([])).toBe(null);
    });

    it('ジョーカーは階段の間を埋める。端に足すときは、強くなる側に足す', () => {
        expect(analyzePlay(['5S', JOKER, '7S'])).toMatchObject({ type: 'seq', low: 2, high: 4 });
        expect(analyzePlay(['5S', '6S', JOKER])).toMatchObject({ type: 'seq', low: 2, high: 4 });
        expect(analyzePlay(['5S', '6S', JOKER], true)).toMatchObject({ type: 'seq', low: 1, high: 3 });
        expect(analyzePlay(['AS', '2S', JOKER])).toMatchObject({ type: 'seq', low: 10, high: 12 });
        expect(analyzePlay(['3S', '4S', JOKER], true)).toMatchObject({ type: 'seq', low: 0, high: 2 });
    });

    it('手札から作れる形を挙げる', () => {
        const keys = enumeratePlays(['3S', '3H', '4S', '5S', JOKER]).map(c => c.join(' '));
        ['3S', '3S 3H', '3S JO', '3S 3H JO', '3S 4S 5S', '3S 4S 5S JO', '4S 5S JO'].forEach(key => expect(keys).toContain(key));
        expect(keys).not.toContain('3H 4S 5S');
        expect(new Set(keys).size).toBe(keys.length);
    });
});

describe('出す・パス', () => {
    const base = () => {
        const game = makeGame(1, { rules: NO_RULES });
        setup(game, { hands: [['3S', '4S', '9S', '9H', 'KD'], ['5H', '5D', '7C', 'AS'], ['6S', '6H', 'QS', '2D'], ['8C', 'TC', JOKER]], turn: 0 });
        return game;
    };

    it('場と同じ形・同じ枚数で、強い札だけを出せる', () => {
        const game = base();
        expect(play(game, 0, ['4S'])).toBe(true);
        expect(game.turn).toBe(1);
        expect(play(game, 1, ['5H', '5D'])).toBe(false);
        expect(game.lastError).toContain('1枚');
        expect(play(game, 1, ['7C'])).toBe(true);
        expect(play(game, 2, ['6S'])).toBe(false);
        expect(game.lastError).toBe('場より強い札を出します');
        expect(play(game, 2, ['2D'])).toBe(true);
        expect(play(game, 3, [JOKER])).toBe(true); // ジョーカーは 2 より強い
        expect(game.field.seat).toBe(3);
    });

    it('場に札がないときはパスできない。番でない人は出せない', () => {
        const game = base();
        expect(pass(game, 0)).toBe(false);
        expect(play(game, 1, ['7C'])).toBe(false);
        expect(play(game, 0, ['AS'])).toBe(false); // 持っていない
        expect(play(game, 0, ['3S', '9S'])).toBe(false);
    });

    it('ほかの全員がパスしたら場が流れ、最後に出した人から始める', () => {
        const game = base();
        play(game, 0, ['KD']);
        pass(game, 1);
        pass(game, 2);
        expect(game.field).not.toBe(null);
        pass(game, 3);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(0);
        expect(game.events.at(-1)).toMatchObject({ type: 'flush', reason: 'pass', leader: 0 });
    });

    it('パスしても、番が回ればまた出せる', () => {
        const game = base();
        play(game, 0, ['3S']);
        pass(game, 1);
        play(game, 2, ['6S']);
        pass(game, 3);
        pass(game, 0);
        expect(play(game, 1, ['7C'])).toBe(true);
        expect(game.passes).toEqual([]);
    });

    it('階段は、場の階段のいちばん強い札より、いちばん弱い札が強くなければならない', () => {
        const game = makeGame(1, { rules: NO_RULES });
        setup(game, { hands: [['3S', '4S', '5S', 'KD'], ['5H', '6H', '7H', '6D', '7D', '8D', '3C'], ['9C'], ['TC']], turn: 0 });
        play(game, 0, ['3S', '4S', '5S']);
        expect(play(game, 1, ['5H', '6H', '7H'])).toBe(false);
        expect(play(game, 1, ['6D', '7D', '8D'])).toBe(true);
    });

    it('断った操作は、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        [[0, { type: 'pass' }], [1, { type: 'play', cards: ['7C'] }], [0, { type: 'play', cards: ['3S', '4S'] }], [0, { type: 'play', cards: 'x' }],
            [0, { type: 'give', cards: ['3S'] }], [0, { type: 'unknown' }], [9, { type: 'pass' }], [0, null]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('ローカルルール', () => {
    const hands = () => [['4S', '4H', '4D', '4C', '9S', 'KD'], ['5H', '8D', '7C', 'AS', '3S'], ['6S', 'JH', 'QS', '2D'], ['8C', 'TC', JOKER, '3C']];

    it('革命：同じ数字を4枚出すと強さが逆になる。ジョーカーはいちばん強いまま。もう一度で戻る', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, revolution: true } });
        setup(game, { hands: [['4S', '4H', '4D', '4C', '9S', 'KD'], ['7S', '7H', '7D', '7C', '5H', '3S'], ['6S', 'QS', '2D'], ['TC', JOKER, '3C']], turn: 0 });
        play(game, 0, ['4S', '4H', '4D', '4C']);
        expect(game.revolution).toBe(true);
        expect(game.events.at(-1).fx).toEqual({ revolution: 'on' });
        [1, 2, 3].forEach(seat => pass(game, seat));
        play(game, 0, ['9S']);
        expect(play(game, 1, ['AS'])).toBe(false);
        expect(play(game, 1, ['5H'])).toBe(true);
        expect(play(game, 2, ['6S'])).toBe(false);
        pass(game, 2);
        expect(play(game, 3, [JOKER])).toBe(true);
        // 革命返し
        setup(game, { hands: [['9S'], ['7S', '7H', '7D', '7C', '3S'], ['6S'], ['TC']], turn: 1, revolution: true });
        play(game, 1, ['7S', '7H', '7D', '7C']);
        expect(game.revolution).toBe(false);
        expect(game.events.at(-1).fx).toEqual({ revolution: 'off' });
    });

    it('革命がなしなら、4枚出しても変わらない。階段では革命は起きない', () => {
        const off = makeGame(1, { rules: NO_RULES });
        setup(off, { hands: hands(), turn: 0 });
        play(off, 0, ['4S', '4H', '4D', '4C']);
        expect(off.revolution).toBe(false);
        const seq = makeGame(1, { rules: ALL_RULES });
        setup(seq, { hands: [['3S', '4S', '5S', '6S', '9D'], ['7C'], ['9C'], ['TC']], turn: 0 });
        play(seq, 0, ['3S', '4S', '5S', '6S']);
        expect(seq.revolution).toBe(false);
    });

    it('8切り：8を含む札を出すと場が流れ、出した人が続けて始める', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, eight: true } });
        setup(game, { hands: hands(), turn: 0 });
        play(game, 0, ['9S']);
        expect(play(game, 1, ['8D'])).toBe(false); // 8でも、弱ければ出せない
        setup(game, { hands: hands(), turn: 1 });
        play(game, 1, ['7C']);
        pass(game, 2);
        play(game, 3, ['8C']);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(3);
        expect(game.events.at(-1)).toMatchObject({ type: 'flush', reason: 'eight' });
        const off = makeGame(1, { rules: NO_RULES });
        setup(off, { hands: hands(), turn: 3 });
        play(off, 3, ['8C']);
        expect(off.turn).toBe(0);
    });

    it('縛り：同じマークが続いたら、場が流れるまでそのマークしか出せない（ジョーカーは出せる）', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, bind: true } });
        setup(game, { hands: [['3S', 'KD'], ['5S', '9D'], ['6H', '7S', 'QD'], ['TC', 'JS', JOKER]], turn: 0 });
        play(game, 0, ['3S']);
        play(game, 1, ['5S']);
        expect(game.lock).toEqual(['S']);
        expect(game.events.at(-1).fx).toEqual({ bind: true });
        expect(play(game, 2, ['6H'])).toBe(false);
        expect(game.lastError).toContain('縛り');
        expect(play(game, 2, ['7S'])).toBe(true);
        expect(play(game, 3, ['TC'])).toBe(false);
        expect(play(game, 3, [JOKER])).toBe(true);
        [0, 1, 2].forEach(seat => pass(game, seat));
        expect(game.lock).toBe(null);
    });

    it('縛りは、2枚でもマークの組が同じなら起きる。ジョーカーはどのマークにもなる', () => {
        const pair = (cards) => analyzePlay(cards);
        expect(lockFrom(pair(['3S', '3H']), pair(['5S', '5H']))).toEqual(['H', 'S']);
        expect(lockFrom(pair(['3S', '3H']), pair(['5S', '5D']))).toBe(null);
        expect(lockFrom(pair(['3S', '3H']), pair(['5S', JOKER]))).toEqual(['H', 'S']);
        expect(lockFrom(pair(['3S']), pair([JOKER]))).toBe(null);
        expect(lockFrom(null, pair(['5S']))).toBe(null);
    });

    it('スペ3返し：1枚のジョーカーに、スペードの3だけが勝ち、場が流れる', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, spade3: true } });
        setup(game, { hands: hands(), turn: 3 });
        play(game, 3, [JOKER]);
        pass(game, 0);
        expect(play(game, 1, ['AS'])).toBe(false);
        expect(play(game, 1, ['3S'])).toBe(true);
        expect(game.field).toBe(null);
        expect(game.turn).toBe(1);
        const off = makeGame(1, { rules: NO_RULES });
        setup(off, { hands: hands(), turn: 3 });
        play(off, 3, [JOKER]);
        pass(off, 0);
        expect(play(off, 1, ['3S'])).toBe(false);
    });

    it('11バック：J を出すと、場が流れるまで強さが逆になる', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, jback: true } });
        setup(game, { hands: hands(), turn: 2 });
        play(game, 2, ['JH']);
        expect(game.jback).toBe(true);
        expect(play(game, 3, [JOKER, '3C'])).toBe(false);
        expect(play(game, 3, ['TC'])).toBe(true);
        expect(play(game, 0, ['KD'])).toBe(false);
        expect(play(game, 0, ['9S'])).toBe(true);
        expect(play(game, 1, ['3S'])).toBe(true);
        [2, 3, 0].forEach(seat => pass(game, seat));
        expect(game.jback).toBe(false);
        expect(play(game, 1, ['5H'])).toBe(true);
        expect(play(game, 2, ['6S'])).toBe(true);
    });
});

describe('あがりと順位', () => {
    it('手札がなくなった順に順位が決まり、順位の点が入る', () => {
        const game = makeGame(1, { rules: NO_RULES });
        setup(game, { hands: [['KD'], ['5H', 'AS'], ['6S', '2D', '3D'], ['8C', 'TC', '3C', '4C']], turn: 0 });
        play(game, 0, ['KD']);
        expect(game.players[0]).toMatchObject({ out: true, place: 0 });
        play(game, 1, ['AS']);
        play(game, 2, ['2D']);
        pass(game, 3);
        pass(game, 1);
        play(game, 2, ['3D']);
        play(game, 3, ['4C']);
        play(game, 1, ['5H']);
        expect(game.finished.slice(0, 2)).toEqual([0, 1]);
        pass(game, 2);
        // あがった人の札が場に残ったまま全員がパスしたら、次の人から始める
        pass(game, 3);
        expect(game.turn).toBe(2);
        play(game, 2, ['6S']);
        // 3人があがったので、残った1人が最下位。次のラウンドが始まる
        expect(game.ranking).toEqual([0, 1, 2, 3]);
        expect(game.players.map(p => p.score)).toEqual([3, 2, 1, 0]);
        expect(game.round).toBe(2);
        expect(game.phase).toBe('exchange');
    });

    it('呼び名と点', () => {
        expect(titlesFor(3)).toEqual(['大富豪', '平民', '大貧民']);
        expect(titlesFor(4)).toEqual(['大富豪', '富豪', '貧民', '大貧民']);
        expect(titlesFor(5)).toEqual(['大富豪', '富豪', '平民', '貧民', '大貧民']);
        expect([0, 1, 2, 3].map(place => pointsFor(place, 4))).toEqual([3, 2, 1, 0]);
        expect(exchangePairs([2, 0, 1])).toEqual([{ rich: 2, poor: 1, count: 2 }]);
        expect(exchangePairs([2, 0, 1, 3, 4])).toEqual([{ rich: 2, poor: 4, count: 2 }, { rich: 0, poor: 3, count: 1 }]);
    });

    it('都落ち：前の大富豪が1位を取れなかったら、その場で最下位になる', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, fall: true } });
        setup(game, { hands: [['KD'], ['5H', 'AS'], ['6S', '2D'], ['8C', 'TC']], turn: 0, ranking: [1, 0, 2, 3], round: 2 });
        play(game, 0, ['KD']);
        expect(game.fallen).toBe(1);
        expect(game.players[1]).toMatchObject({ out: true, place: 3 });
        expect(game.players[1].hand).toEqual([]);
        expect(game.turn).toBe(2);
        play(game, 2, ['2D']);
        pass(game, 3);
        play(game, 2, ['6S']);
        expect(game.ranking).toEqual([0, 2, 3, 1]);
    });

    it('都落ちがなしなら起きない。前の大富豪が1位なら起きない。1ラウンド目は起きない', () => {
        const off = makeGame(1, { rules: NO_RULES });
        setup(off, { hands: [['KD'], ['5H', 'AS'], ['6S'], ['8C']], turn: 0, ranking: [1, 0, 2, 3], round: 2 });
        play(off, 0, ['KD']);
        expect(off.fallen).toBe(null);
        const king = makeGame(1, { rules: ALL_RULES });
        setup(king, { hands: [['KD'], ['5H', 'AS'], ['6S'], ['9C']], turn: 0, ranking: [0, 1, 2, 3], round: 2 });
        play(king, 0, ['KD']);
        expect(king.fallen).toBe(null);
        const first = makeGame(1, { rules: ALL_RULES });
        setup(first, { hands: [['KD'], ['5H', 'AS'], ['6S'], ['9C']], turn: 0 });
        play(first, 0, ['KD']);
        expect(first.fallen).toBe(null);
    });
});

describe('交換と終わり', () => {
    it.each([3, 4, 5])('%i人：大貧民は強い2枚を大富豪へ渡し、大富豪が選んだ2枚を受け取る。大貧民から始める', (count) => {
        const game = runUntil(cpuGame(11, { count }), g => g.round === 2);
        expect(game.phase).toBe('exchange');
        const [top, second] = game.tribute;
        expect(top).toMatchObject({ rich: game.ranking[0], poor: game.ranking.at(-1), count: 2, fromRich: null });
        expect(game.tribute.length).toBe(count >= 4 ? 2 : 1);
        if (second) expect(second).toMatchObject({ rich: game.ranking[1], poor: game.ranking.at(-2), count: 1 });
        // 渡した札は、渡した人の残りのどの札よりも弱くない
        const weakestGiven = Math.min(...top.fromPoor.map(rankOf));
        expect(Math.max(...game.players[top.poor].hand.map(rankOf))).toBeLessThanOrEqual(weakestGiven);
        top.fromPoor.forEach(card => expect(game.players[top.rich].hand).toContain(card));
        expect(game.actors().sort()).toEqual(game.tribute.map(t => t.rich).sort());
        // 富む側が選ぶ
        const sizes = game.players.map(p => p.hand.length);
        game.tribute.forEach(t => {
            const cards = game.players[t.rich].hand.slice(0, t.count);
            expect(game.applyCommand(t.poor, { type: 'give', cards })).toBe(false);
            expect(game.applyCommand(t.rich, { type: 'give', cards: cards.slice(1) })).toBe(false);
            expect(game.applyCommand(t.rich, { type: 'give', cards })).toBe(true);
            t.given = cards;
        });
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(game.ranking.at(-1));
        game.tribute.forEach(t => {
            t.given.forEach(card => expect(game.players[t.poor].hand).toContain(card));
            expect(game.players[t.rich].hand.length).toBe(sizes[t.rich] - t.count);
            expect(game.players[t.poor].hand.length).toBe(sizes[t.poor] + t.count);
        });
        expect(game.players.flatMap(p => p.hand).length).toBe(53);
        expect(game.players.every(p => p.hand.join() === sortCards(p.hand).join())).toBe(true);
    });

    it.each([[3, 3], [5, 4]])('%iラウンドで終わり、点の合計が一番多い人が勝つ', (rounds, count) => {
        const game = runUntil(cpuGame(5, { rounds, count }), () => false);
        expect(game.isOver()).toBe(true);
        expect(game.round).toBe(rounds);
        const total = rounds * (count * (count - 1) / 2);
        expect(game.players.reduce((s, p) => s + p.score, 0)).toBe(total);
        const best = Math.max(...game.players.map(p => p.score));
        expect(game.winners).toEqual(game.players.filter(p => p.score === best).map(p => p.id));
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
    });

    it('どのルールの組み合わせでも、出せる形は場の決まりを満たす', () => {
        const game = cpuGame(21, { rules: ALL_RULES });
        let steps = 0;
        while (!game.isOver() && steps++ < 3000) {
            if (game.phase === 'play') {
                const ctx = game.context();
                legalPlays(game.players[game.turn].hand, ctx).forEach(p => {
                    if (ctx.field) expect([p.type, p.count]).toEqual([ctx.field.type, ctx.field.count]);
                });
            }
            runCpuStep(game, cpuActors(game)[0], PROFILES.random);
        }
        expect(game.isOver()).toBe(true);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 3, undefined], [2, 4, ALL_RULES], [3, 5, NO_RULES]])('シード %i・%i人：記録から同じ局面になる', (seed, count, rules) => {
        const game = runUntil(cpuGame(seed, { count, rules }), () => false, PROFILES.easy);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('途中の記録からも再現でき、続きを打てる', () => {
        const game = runUntil(cpuGame(8), g => g.commands.length >= 70);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        runUntil(copy, () => false);
        expect(copy.isOver()).toBe(true);
    });

    it('記録するのは、決めた項目だけ', () => {
        const game = makeGame(4);
        const seat = game.turn;
        expect(game.applyCommand(seat, { type: 'play', cards: [FIRST_CARD], extra: 'x' })).toBe(true);
        expect(game.commands.at(-1)).toEqual({ playerId: seat, command: { type: 'play', cards: [FIRST_CARD] } });
    });
});

describe('階段なし', () => {
    it('階段は断り、状態を変えない。同じ数字は出せる', () => {
        const game = makeGame(1, { rules: { ...NO_RULES, stairs: false } });
        setup(game, { hands: [['3S', '4S', '5S', '6H', '6D'], ['7H'], ['8H'], ['9H']] });
        expect(play(game, 0, ['3S', '4S', '5S'])).toBe(false);
        expect(game.lastError).toBe('階段はなしのルールです');
        expect(game.players[0].hand).toHaveLength(5);
        expect(game.legalFor(0).some(p => p.type === 'seq')).toBe(false);
        expect(play(game, 0, ['6H', '6D'])).toBe(true);
    });

    it('設定を持たない古い保存は、階段ありのまま読める', () => {
        const { stairs, ...old } = NO_RULES;
        expect(makeGame(1, { rules: old }).options.rules.stairs).toBe(true);
    });
});
