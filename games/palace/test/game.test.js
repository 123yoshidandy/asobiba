import { describe, it, expect } from 'vitest';
import Game, { DECK, canPlayOn, burnReason, runLength, valueOf, sortHand } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, blind, take, startPlay, snapshot } from './helpers.js';

describe('配り方と入れ替え', () => {
    it('各自に、手札3枚・上の札3枚・下の札3枚を配り、残りを山札にする（札は重ならない）', () => {
        [2, 3, 4].forEach(count => {
            const game = makeGame(3, count);
            game.players.forEach(p => {
                expect(p.hand).toHaveLength(3);
                expect(p.up).toHaveLength(3);
                expect(p.down).toHaveLength(3);
            });
            const all = [...game.drawPile, ...game.players.flatMap(p => [...p.hand, ...p.up, ...p.down])];
            expect(all).toHaveLength(52);
            expect(new Set(all)).toEqual(new Set(DECK));
            expect(game.phase).toBe('swap');
            expect(game.actors()).toEqual(game.players.map(p => p.id));
        });
    });

    it('手札と上の札を入れ替えられる。上の札に置いた札は全員に見え、手札に入れた上の札はみんなが知っている', () => {
        const game = makeGame(5);
        const [hand] = game.players[0].hand;
        const [up] = game.players[0].up;
        expect(game.applyCommand(0, { type: 'swap', hand, up })).toBe(true);
        expect(game.players[0].up).toContain(hand);
        expect(game.players[0].hand).toContain(up);
        expect(game.known[0]).toContain(up);
        expect(createGameView(game, 2).players[0].up).toContain(hand);
    });

    it('入れ替えの断り：持っていない札・終えたあと・始まったあと', () => {
        const game = makeGame(5);
        const before = snapshot(game);
        const [hand] = game.players[0].hand;
        const [up] = game.players[0].up;
        const other = game.players[1].hand[0];
        [{ type: 'swap', hand: other, up }, { type: 'swap', hand, up: other }, { type: 'swap', hand: 1, up }].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
        });
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'ready' })).toBe(true);
        expect(game.applyCommand(0, { type: 'swap', hand, up })).toBe(false);
        expect(game.applyCommand(0, { type: 'ready' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', cards: [hand] })).toBe(false); // まだ始まっていない
    });

    it('全員が終えると始まり、最初に出す席はシードから決まる', () => {
        const game = makeGame(7, 3);
        game.players.slice(0, 2).forEach(p => game.applyCommand(p.id, { type: 'ready' }));
        expect(game.phase).toBe('swap');
        expect(game.actors()).toEqual([2]);
        game.applyCommand(2, { type: 'ready' });
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(game.first);
        expect(makeGame(7, 3).first).toBe(game.first);
    });
});

describe('札の強さ', () => {
    it('同じか大きい札が出せる。2 と 10 はいつでも出せる。場が空か 2 のときは何でも出せる', () => {
        expect(canPlayOn('9S', '7H')).toBe(true);
        expect(canPlayOn('7S', '7H')).toBe(true);
        expect(canPlayOn('6S', '7H')).toBe(false);
        expect(canPlayOn('AS', 'KH')).toBe(true);
        expect(canPlayOn('KS', 'AH')).toBe(false);
        expect(canPlayOn('2S', 'AH')).toBe(true);
        expect(canPlayOn('TS', 'AH')).toBe(true);
        expect(canPlayOn('3S', '2H')).toBe(true);
        expect(canPlayOn('3S', null)).toBe(true);
        expect(['3', '9', 'J', 'K', 'A'].map(r => valueOf(`${r}S`))).toEqual([3, 9, 11, 13, 14]);
    });

    it('手札は数字の順に並ぶ', () => {
        expect(sortHand(['KS', '2H', '9C', 'AD', 'TS', '3H'])).toEqual(['2H', '3H', '9C', 'TS', 'KS', 'AD']);
    });

    it('焼却：10 か、場の上から同じ数字が4枚', () => {
        expect(burnReason(['5S', 'TH'])).toBe('ten');
        expect(burnReason(['KS', '9S', '9H', '9C', '9D'])).toBe('four');
        expect(burnReason(['9S', '9H', '9C'])).toBe(null);
        expect(burnReason([])).toBe(null);
        expect(runLength(['3S', '9S', '9H'])).toBe(2);
    });
});

describe('札を出す', () => {
    const base = (extra = {}) => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['5S', '8H', '8D', 'KC'], ['3C'], ['4D']], pile: ['7S'], turn: 0, drawPile: ['2S', '3S', '4S', '6S'], ...extra });
        return game;
    };

    it('場の札と同じか大きい札を出せ、小さい札は断る。断っても状態は変わらない', () => {
        const game = base();
        const before = snapshot(game);
        expect(play(game, '5S')).toBe(false);
        expect(game.lastError).toBe('その札は出せません');
        expect(play(game, 'QQ')).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(1, { type: 'play', cards: ['3C'] })).toBe(false); // 自分の番ではない
        expect(play(game, '8H')).toBe(true);
        expect(game.top).toBe('8H');
        expect(game.turn).toBe(1);
    });

    it('同じ数字は、まとめて出せる。違う数字を混ぜたり、同じ札を2回書いたりはできない', () => {
        const game = base();
        expect(play(game, '8H', 'KC')).toBe(false);
        expect(play(game, '8H', '8H')).toBe(false);
        expect(play(game)).toBe(false);
        expect(play(game, '8H', '8D')).toBe(true);
        expect(game.pile.slice(-2)).toEqual(['8H', '8D']);
        expect(game.commands.at(-1).command).toEqual({ type: 'play', cards: ['8H', '8D'] });
    });

    it('出したあと、手札が3枚に足りなければ、山札から3枚になるまで補う', () => {
        const game = base();
        play(game, '8H', '8D'); // 手札 4 → 2。山札から1枚
        expect(game.players[0].hand).toHaveLength(3);
        expect(game.drawPile).toHaveLength(3);
        const view = createGameView(game, 0);
        expect(view.events.at(-1).type).toBe('refill');
        expect(createGameView(game, 1).events.at(-1).cards).toBe(null); // 補った札は本人だけ
    });

    it('山札がなければ補わない', () => {
        const game = base({ drawPile: [] });
        play(game, '8H', '8D');
        expect(game.players[0].hand).toHaveLength(2);
    });

    it('2 は、いつでも出せて、次の人は何でも出せる', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['2C', '5S'], ['3H', '4D']], pile: ['AS'], turn: 0 });
        expect(play(game, '2C')).toBe(true);
        expect(play(game, '3H')).toBe(true);
    });

    it('10 は、場の札をすべて焼却して、同じ人がもう一度出す', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['TC', '5S'], ['3H']], pile: ['AS', 'KH', 'QD'], turn: 0 });
        expect(play(game, 'TC')).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.gone).toEqual(['AS', 'KH', 'QD', 'TC']);
        expect(game.turn).toBe(0);
        expect(play(game, '5S')).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('同じ数字が場の上に4枚続いたら、人をまたいでも焼却して、出した人がもう一度出す', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['9C', '9D', 'JS'], ['9H', 'KS']], pile: ['3S', '9S'], turn: 1 });
        expect(play(game, '9H')).toBe(true);
        expect(game.turn).toBe(0);
        expect(play(game, '9C', '9D')).toBe(true);
        expect(game.pile).toEqual([]);
        expect(game.turn).toBe(0);
        expect(game.logs.at(-1)).toContain('4枚続いて');
    });

    it('3枚では焼却しない', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['9C', '9D', 'JS'], ['9H', 'KS']], pile: ['3S', '9S'], turn: 0 });
        play(game, '9C', '9D');
        expect(game.pile).toHaveLength(4);
        expect(game.turn).toBe(1);
    });
});

describe('場の札を取る', () => {
    it('出せる札がないときだけ、場の札を全部取れる。取ると次の人の番になる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['4S', '5H'], ['KD'], ['3C']], pile: ['QS', 'KH'], turn: 0 });
        expect(game.playable(0)).toEqual([]);
        expect(take(game)).toBe(true);
        expect(game.players[0].hand).toEqual(['4S', '5H', 'QS', 'KH']);
        expect(game.pile).toEqual([]);
        expect(game.known[0]).toEqual(['QS', 'KH']);
        expect(game.turn).toBe(1);
    });

    it('出せる札があるときは取れない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['KS', '5H'], ['KD'], ['3C']], pile: ['QS'], turn: 0 });
        expect(take(game)).toBe(false);
        expect(game.lastError).toContain('出せる札');
    });
});

describe('手札・上の札・下の札', () => {
    it('手札があるうちは上の札を出せず、手札がなくなると上の札を使う', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['5S'], ['6H']], ups: [['AC', 'KD'], ['9S']], pile: [], turn: 0 });
        expect(game.stage(0)).toBe('hand');
        expect(play(game, 'AC')).toBe(false);
        play(game, '5S');
        play(game, '6H');
        expect(game.stage(0)).toBe('up');
        expect(game.playable(0)).toEqual(['KD', 'AC']);
        expect(play(game, 'KD')).toBe(true);
    });

    it('上の札で出せないとき、場の札を取ると手札に戻る', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [[], ['3H']], ups: [['5C'], ['9S']], pile: ['KS'], turn: 0 });
        expect(take(game)).toBe(true);
        expect(game.stage(0)).toBe('hand');
    });

    it('下の札は、手札と上の札がなくなってから、見ずに1枚めくる。出せればそのまま続く', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [[], ['3H']], ups: [[], ['9S']], downs: [['8C', 'AD'], ['4X']], pile: ['7S'], turn: 0 });
        expect(game.stage(0)).toBe('down');
        expect(play(game, '8C')).toBe(false);
        expect(take(game)).toBe(false);
        expect(blind(game, 5)).toBe(false);
        expect(blind(game, 0)).toBe(true);
        expect(game.top).toBe('8C');
        expect(game.players[0].down).toEqual(['AD']);
        expect(game.turn).toBe(1);
        expect(game.events.find(e => e.type === 'blind')).toMatchObject({ card: '8C', ok: true });
    });

    it('下の札が出せなければ、その札も含めて場の札を全部取る', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [[], ['3H']], ups: [[], ['9S']], downs: [['5C', 'AD'], ['4X']], pile: ['KS', 'QH'], turn: 0 });
        expect(blind(game, 0)).toBe(true);
        expect(game.players[0].hand).toEqual(['5C', 'QH', 'KS']);
        expect(game.pile).toEqual([]);
        expect(game.turn).toBe(1);
    });

    it('手札がある間は、下の札をめくれない', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['5S'], ['3H']], pile: [], turn: 0 });
        expect(blind(game, 0)).toBe(false);
    });
});

describe('勝ち', () => {
    it('全部の札を最初になくした人の勝ち。終わったあとは操作できない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['5S'], ['KD'], ['3C']], downs: [[], ['4X'], ['4X']], pile: [], turn: 0 });
        expect(play(game, '5S')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'take' })).toBe(false);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [0] });
    });

    it('最後の1枚が 10 でも勝ち。最後に下の札を出せても勝ち', () => {
        const a = makeGame(1, 2);
        setup(a, { hands: [['TS'], ['3C']], downs: [[], ['4X']], pile: ['KS'], turn: 0 });
        play(a, 'TS');
        expect(a.winners).toEqual([0]);
        const b = makeGame(1, 2);
        setup(b, { hands: [[], ['3C']], ups: [[], ['5S']], downs: [['QC'], ['4X']], pile: ['7S'], turn: 0 });
        blind(b, 0);
        expect(b.winners).toEqual([0]);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、ほかの人の手札・下の札・山札の中身・シードは入らない。上の札は全員に見える', () => {
        const game = makeGame(11, 3);
        startPlay(game);
        const text = JSON.stringify(createGameView(game, 1));
        const open = new Set([...game.players[1].hand, ...game.players.flatMap(p => p.up)]);
        const hidden = [...game.players[0].hand, ...game.players[2].hand, ...game.players.flatMap(p => p.down), ...game.drawPile];
        hidden.filter(card => !open.has(card)).forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(createGameView(game, null).hand).toEqual([]);
        expect(createGameView(game, 1).playable).toEqual(game.turn === 1 ? game.playable(1) : []);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4], [4, 4]])('CPU だけで最後まで遊んだ記録から、同じ局面を再現できる（シード %i・%i人）', (seed, count) => {
        const game = new Game(players(count, true), { seed });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            expect(runCpuStep(game, seat, PROFILES.strong)).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const replayed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(replayed)).toBe(snapshot(game));
    });

    it('再現できない操作の記録は、例外にする', () => {
        const game = makeGame(1, 2);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'take' } }])).toThrow();
    });
});
