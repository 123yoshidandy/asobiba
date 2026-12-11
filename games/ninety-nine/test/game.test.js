import { describe, it, expect } from 'vitest';
import Game, { DECK, MIN_PLAYERS, MAX_PLAYERS, LIMIT, HAND_SIZE, deltasOf, isPlayable, sortHand } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, snapshot } from './helpers.js';

const allCards = (game) => [...game.players.flatMap(p => p.hand), ...game.drawPile, ...game.discardPile];
const playOut = (game) => {
    for (let i = 0; i < 5000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
    return game;
};

describe('配る', () => {
    it.each([[2], [3], [4], [5]])('%i人：3枚ずつ配り、52枚が1枚も欠けず重ならない', (count) => {
        const game = makeGame(7, count);
        game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
        expect(allCards(game).sort()).toEqual([...DECK].sort());
        expect(game.total).toBe(0);
    });

    it('人数は2〜5人', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(5);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(6))).toThrow();
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });

    it('手札は、数字の順に並んでいる', () => {
        const game = makeGame(3);
        game.players.forEach(p => expect(p.hand).toEqual(sortHand([...p.hand])));
    });
});

describe('札の効果（足す数）', () => {
    it('2・3・5・6・7・8はその数、J・Q は10を足す', () => {
        expect(['2S', '3S', '5S', '6S', '7S', '8S', 'JS', 'QS'].map(c => deltasOf(c, 0))).toEqual([[2], [3], [5], [6], [7], [8], [10], [10]]);
    });

    it('A は +1 か +11、10は -10 か +10', () => {
        expect(deltasOf('AS', 50)).toEqual([1, 11]);
        expect(deltasOf('TS', 50)).toEqual([-10, 10]);
    });

    it('4 と 9 は合計を変えない', () => {
        expect(deltasOf('4S', 70)).toEqual([0]);
        expect(deltasOf('9S', 99)).toEqual([0]);
    });

    it('K は合計を99にする', () => {
        expect(deltasOf('KS', 0)).toEqual([99]);
        expect(deltasOf('KS', 60)).toEqual([39]);
        expect(deltasOf('KS', 99)).toEqual([0]);
    });

    it('99を超える足し方は選べない。10の-10は合計が10以上のときだけ', () => {
        expect(deltasOf('AS', 88)).toEqual([1, 11]);
        expect(deltasOf('AS', 89)).toEqual([1]);
        expect(deltasOf('AS', 99)).toEqual([]);
        expect(deltasOf('TS', 95)).toEqual([-10]);
        expect(deltasOf('TS', 5)).toEqual([10]);
        expect(deltasOf('8S', 92)).toEqual([]);
        expect(deltasOf('8S', 91)).toEqual([8]);
        expect(isPlayable('JS', 90)).toBe(false);
    });
});

describe('出す', () => {
    const base = (total = 40) => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['5H', 'AS', 'TD'], ['KD', '3S', '2S'], ['QC', '4D', '9D']], total });
        return game;
    };

    it('札の数を足し、山札から1枚引いて3枚に戻り、手番が移る', () => {
        const game = base();
        expect(play(game, '5H')).toBe(true);
        expect(game.total).toBe(45);
        expect(game.players[0].hand.length).toBe(3);
        expect(game.players[0].hand).not.toContain('5H');
        expect(game.discardPile.at(-1)).toBe('5H');
        expect(game.turn).toBe(1);
    });

    it('A・10 は足す数を選ぶ。選ばなければ断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        expect(play(game, 'AS')).toBe(false);
        expect(game.lastError).toBe('足す数を選んでください');
        expect(play(game, 'AS', 5)).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(play(game, 'AS', 11)).toBe(true);
        expect(game.total).toBe(51);
    });

    it('選ぶ余地のない札は、足す数を送っても記録しない', () => {
        const game = base(95);
        expect(play(game, 'AS', 11)).toBe(true); // 95 + 11 は超えるので、+1 だけ
        expect(game.total).toBe(96);
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: 'AS', delta: null });
        const free = base();
        play(free, 'TD', -10);
        expect(free.commands.at(-1).command.delta).toBe(-10);
        expect(free.total).toBe(30);
    });

    it('99を超える札・持っていない札・番でない人は断り、状態を変えない', () => {
        const game = base(97);
        const before = snapshot(game);
        expect(play(game, '5H')).toBe(false);
        expect(game.lastError).toContain('99');
        expect(game.applyCommand(0, { type: 'play', card: 'KS', delta: null })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: 'KD', delta: null })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('4 は順番を逆にする（合計は変わらない）', () => {
        const game = base();
        game.turn = 2;
        expect(play(game, '4D')).toBe(true);
        expect(game.total).toBe(40);
        expect(game.dir).toBe(-1);
        expect(game.turn).toBe(1); // 2 の次は、逆回りで 1
    });

    it('9 は合計を変えずに、番が移る', () => {
        const game = base();
        game.turn = 2;
        play(game, '9D');
        expect(game.total).toBe(40);
        expect(game.turn).toBe(0);
    });

    it('K は合計を99にする', () => {
        const game = base();
        game.turn = 1;
        expect(play(game, 'KD')).toBe(true);
        expect(game.total).toBe(LIMIT);
    });

    it('山札がなくなったら、場の一番上以外の捨て札を切り直して引く', () => {
        const game = base();
        game.drawPile = [];
        game.discardPile = ['2D', '3D', '4H', '6S'];
        const before = allCards(game).sort();
        play(game, '5H');
        expect(game.players[0].hand.length).toBe(3);
        expect(game.discardPile.at(-1)).toBe('5H');
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
        expect(allCards(game).sort()).toEqual(before);
    });

    it('引く札がまったくなければ、手札は減ったまま続く', () => {
        const game = base();
        game.drawPile = [];
        game.discardPile = [];
        play(game, '5H');
        expect(game.players[0].hand.length).toBe(2);
        expect(game.turn).toBe(1);
    });
});

describe('脱落と勝ち', () => {
    it('合計が上がっても、出せる札があれば脱落しない', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['5H', '6S', '8D'], ['9H', '2S', '3D'], ['TH', '5S', '5D'], ['KH', '2D', '3S']], total: 85 });
        // 0 が 5 を出して90。次の 1 は 9 があるので出せる
        play(game, '5H');
        expect(game.total).toBe(90);
        expect(game.turn).toBe(1);
        // 1 が 9 を出して90のまま。次の 2 は 10(-10)・5 が出せる
        play(game, '9H');
        expect(game.turn).toBe(2);
        // 2 は10を引いて -10 で出せる。ここでは 5 を出して95にする
        play(game, '5S');
        expect(game.total).toBe(95);
        // 3 は K・2・3 が出せる
        expect(game.turn).toBe(3);
    });

    it('どの札も99を超えるなら脱落。脱落した人の手札は捨て札に入り、全員に見える', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['5H', '6S', '8D'], ['7H', '8S', 'JD'], ['2C', '3C', '4C']], total: 90 });
        // 0 が 5 を出して95。次の 1 は 7・8・J のどれも超える
        play(game, '5H');
        expect(game.players[1].alive).toBe(false);
        expect(game.out).toEqual([1]);
        expect(game.players[1].hand).toEqual([]);
        ['7H', '8S', 'JD'].forEach(card => expect(game.discardPile).toContain(card));
        expect(game.discardPile.at(-1)).toBe('5H');
        expect(game.turn).toBe(2);
        const event = game.events.find(e => e.type === 'out');
        expect(event.reveal.sort()).toEqual(['7H', '8S', 'JD'].sort());
        const view = createGameView(game, 2);
        expect(view.events.find(e => e.type === 'out').reveal.length).toBe(3);
        expect(view.players[1].alive).toBe(false);
    });

    it('最後の1人が残ったら、その人の勝ちで終わる', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['5H', '6S', '8D'], ['7H', '8S', 'JD']], total: 90 });
        play(game, '5H');
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.turn).toBe(null);
        expect(game.applyCommand(0, { type: 'play', card: '6S', delta: null })).toBe(false);
    });

    it('向きが逆なら、脱落した人を飛ばして進む', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['4H', '6S', '8D'], ['2H', '3S', '5D'], ['7H', '8S', 'JD'], ['2C', '3C', '5C']], total: 92, turn: 0 });
        // 0 が4を出して逆回りに。次は3
        play(game, '4H');
        expect(game.dir).toBe(-1);
        expect(game.turn).toBe(3);
    });

    it('全員がCPUなら、どの人数でも最後まで進む', () => {
        [2, 3, 4, 5].forEach(count => {
            for (let seed = 1; seed <= 20; seed++) {
                const game = playOut(new Game(players(count, true), { seed }));
                expect(game.isOver(), `${count}人 シード${seed}`).toBe(true);
                expect(game.winners.length).toBe(1);
                expect(game.out.length).toBe(count - 1);
                expect(game.aliveSeats()).toEqual(game.winners);
            }
        });
    });

    it('札は、ゲームの間ずっと52枚のまま', () => {
        const game = makeGame(5, 4);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            runCpuStep(game, game.turn);
            expect([...allCards(game)].sort()).toEqual([...DECK].sort());
        }
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、ほかの人の手札・山札の中身・シードは入らない', () => {
        const game = makeGame(4, 4);
        const view = createGameView(game, 1);
        const text = JSON.stringify(view);
        const open = new Set([...game.players[1].hand, ...game.discardPile]);
        [...game.players.filter(p => p.id !== 1).flatMap(p => p.hand), ...game.drawPile].filter(c => !open.has(c))
            .forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('seed');
        expect(view.hand).toEqual(game.players[1].hand);
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('引いた札は、引いた本人にだけ見える', () => {
        const game = makeGame(2, 3);
        play(game, game.playable(game.turn)[0], deltasOf(game.playable(game.turn)[0], 0)[0]);
        const seat = game.commands[0].playerId;
        const draw = game.events.find(e => e.type === 'draw');
        expect(createGameView(game, seat).events.find(e => e.type === 'draw').card).toBe(draw.card);
        expect(createGameView(game, (seat + 1) % 3).events.find(e => e.type === 'draw').card).toBe(null);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4], [4, 5]])('記録から同じ状態になる（シード %i・%i人）', (seed, count) => {
        const game = playOut(new Game(players(count, true), { seed }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きを同じように進められる', () => {
        const game = new Game(players(4, true), { seed: 9 });
        for (let i = 0; i < 10; i++) runCpuStep(game, game.turn);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        playOut(game);
        playOut(again);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('通らない記録は、再現のときに分かる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 1, command: { type: 'play', card: 'AS', delta: null } }])).toThrow();
    });
});
