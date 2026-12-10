import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions, winsNeeded, FIELD_SIZE, HAND_SIZE } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { monthOf, idByTag } from '../public/js/cards.js';
import { players, makeGame, setup, play, c, snapshot } from './helpers.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const special = (game, kind) => game.events.filter(e => e.type === 'special' && e.kind === kind);

describe('配り', () => {
    it('手札10枚ずつ・場8枚・山20枚。同じ札は1枚もない', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            const all = [...game.field, ...game.stock, ...game.players.flatMap(p => p.hand)];
            expect(all.length).toBe(48);
            expect(new Set(all).size).toBe(48);
            expect(game.field.length).toBe(FIELD_SIZE);
            game.players.forEach(p => expect(p.hand.length).toBe(HAND_SIZE));
            expect(game.stock.length).toBe(20);
        }
    });
    it('場に同じ月が4枚並ぶ配りはしない', () => {
        for (let seed = 1; seed <= 200; seed++) {
            const game = makeGame(seed);
            const counts = new Map();
            game.field.forEach(card => counts.set(monthOf(card), (counts.get(monthOf(card)) ?? 0) + 1));
            expect(Math.max(...counts.values())).toBeLessThan(4);
        }
    });
    it('設定を決まった形に直す（局数は1・3・5、上がり点は3・5・7）', () => {
        expect(normalizeOptions({ seed: 1 })).toEqual({ seed: 1, rounds: 3, threshold: 5 });
        expect(normalizeOptions({ seed: 1, rounds: '5', threshold: 7 })).toMatchObject({ rounds: 5, threshold: 7 });
        expect(normalizeOptions({ seed: 1, rounds: 6, threshold: 4 })).toMatchObject({ rounds: 3, threshold: 5 });
        expect([1, 3, 5].map(winsNeeded)).toEqual([1, 2, 3]);
    });
});

describe('取り方', () => {
    it('同じ月があれば合わせて取り、なければ場に置く。続けて山をめくる', () => {
        const game = makeGame(3);
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 3), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
        play(game, { type: 'play', card: c(1, 2), target: null });
        expect(game.players[0].captured).toEqual(expect.arrayContaining([c(1, 2), c(1, 3)]));
        expect(game.field).toContain(c(12, 1)); // 山の札は合う札がなく、場に置かれた
        expect(game.turn).toBe(1);
    });
    it('場に2枚あれば取る1枚を選ぶ。3枚あれば4枚とも取る', () => {
        const game = makeGame(3);
        setup(game, { hands: [[c(8, 2), c(5, 2)], [c(9, 2)]], field: [c(8, 0), c(8, 3), c(2, 2)], stock: [c(11, 3), c(12, 1)] });
        expect(game.applyCommand(0, { type: 'play', card: c(8, 2), target: null })).toBe(false);
        play(game, { type: 'play', card: c(8, 2), target: c(8, 3) });
        expect(game.field).toContain(c(8, 0));
        const g2 = makeGame(3);
        setup(g2, { hands: [[c(8, 2), c(5, 2)], [c(9, 2)]], field: [c(8, 0), c(8, 1), c(8, 3)], stock: [c(11, 3), c(12, 1)] });
        play(g2, { type: 'play', card: c(8, 2), target: null });
        expect(g2.players[0].captured).toEqual(expect.arrayContaining([c(8, 0), c(8, 1), c(8, 2), c(8, 3)]));
    });
    it('めくった札で2枚から選ぶときは、選ぶまで待つ', () => {
        const game = makeGame(3);
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 3), c(6, 0), c(6, 1)], stock: [c(11, 3), c(6, 2)] });
        play(game, { type: 'play', card: c(1, 2), target: null });
        expect(game.phase).toBe('pick');
        expect(game.legalFor(0).map(m => m.target).sort()).toEqual([c(6, 0), c(6, 1)]);
        play(game, { type: 'pick', target: c(6, 1) });
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
    });
});

describe('特別な出来事', () => {
    it('ポク：出した札も山の札も同じ月なら、3枚が場に残る。あとで4枚を取った人は相手のカスをもらう', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [[c(5, 1), c(1, 2)], [c(5, 3), c(9, 2)]], field: [c(5, 0), c(10, 2)], stock: [c(12, 1), c(5, 2)],
            captured: [[c(1, 3)], []]
        });
        play(game, { type: 'play', card: c(5, 1), target: null });
        expect(game.field).toEqual(expect.arrayContaining([c(5, 0), c(5, 1), c(5, 2)]));
        expect(game.players[0].captured).toEqual([c(1, 3)]);
        expect(game.stacks).toEqual({ 5: 0 });
        expect(special(game, 'ppeok').length).toBe(1);
        play(game, { type: 'play', card: c(5, 3), target: null });
        expect(game.players[1].captured).toEqual(expect.arrayContaining([c(5, 0), c(5, 1), c(5, 2), c(5, 3), c(1, 3)]));
        expect(game.players[0].captured).toEqual([]);
        expect(game.stacks).toEqual({});
        expect(special(game, 'ppeokTake')[0].stolen).toEqual([c(1, 3)]);
    });
    it('ポクを出した本人が取り返すと、カスを2枚もらう', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [[c(5, 3), c(9, 2)], [c(1, 2)]], field: [c(5, 0), c(5, 1), c(5, 2), c(10, 2)], stock: [c(12, 1), c(7, 2)],
            captured: [[], [c(2, 2), c(2, 3), c(3, 2)]], stacks: { 5: 0 }
        });
        play(game, { type: 'play', card: c(5, 3), target: null });
        expect(special(game, 'ppeokTake')[0].stolen.length).toBe(2);
        expect(game.players[1].captured.length).toBe(1);
    });
    it('タジャク：場に同じ月が2枚あり、出した札と山の札の両方がその月なら、4枚とも取って相手のカスをもらう', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [[c(5, 2), c(1, 2)], [c(9, 2)]], field: [c(5, 0), c(5, 1), c(10, 2)], stock: [c(12, 1), c(5, 3)],
            captured: [[], [c(3, 2)]]
        });
        play(game, { type: 'play', card: c(5, 2), target: c(5, 0) });
        expect(game.players[0].captured).toEqual(expect.arrayContaining([c(5, 0), c(5, 1), c(5, 2), c(5, 3), c(3, 2)]));
        expect(special(game, 'ttadak').length).toBe(1);
        expect(game.players[1].captured).toEqual([]);
    });
    it('ッサル：手番の終わりに場が空になったら、相手のカスをもらう', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [[c(5, 1), c(1, 2)], [c(9, 2)]], field: [c(5, 0), c(9, 0)], stock: [c(12, 1), c(9, 1)],
            captured: [[], [c(3, 2)]]
        });
        play(game, { type: 'play', card: c(5, 1), target: null });
        expect(game.field).toEqual([]);
        expect(special(game, 'ssul').length).toBe(1);
        expect(game.players[0].captured).toContain(c(3, 2));
    });
    it('相手にカスがなければ、もらえない（特別な出来事は起きる）', () => {
        const game = makeGame(3);
        setup(game, { hands: [[c(5, 1), c(1, 2)], [c(9, 2)]], field: [c(5, 0), c(9, 0)], stock: [c(12, 1), c(9, 1)] });
        play(game, { type: 'play', card: c(5, 1), target: null });
        expect(special(game, 'ssul')[0].stolen).toEqual([]);
    });
});

describe('ゴーとストップ', () => {
    // 席0が、ホンダンの最後の1枚を取る直前（上がり点3）
    const nearHongdan = (extra = {}) => {
        const game = makeGame(3, { threshold: 3, rounds: 3 });
        const red = idByTag('red');
        setup(game, {
            hands: [[c(3, 2), c(12, 2), c(7, 2)], [c(10, 2), c(2, 3), c(4, 2)]], field: [red[2], c(10, 1)], stock: [c(8, 3), c(11, 3), c(7, 3)],
            captured: [[red[0], red[1]], [idByTag('blue')[0], idByTag('blue')[1]]], ...extra
        });
        return game;
    };
    it('上がり点に届いたら、ゴーかストップかを選ぶ', () => {
        const game = nearHongdan();
        play(game, { type: 'play', card: c(3, 2), target: null });
        expect(game.phase).toBe('go');
        expect(game.legalFor(0)).toEqual([{ type: 'go', call: true }, { type: 'go', call: false }]);
        expect(game.applyCommand(0, { type: 'play', card: c(12, 2), target: null })).toBe(false);
    });
    it('上がり点に届かなければ選ばない', () => {
        const game = nearHongdan();
        game.options.threshold = 7;
        play(game, { type: 'play', card: c(3, 2), target: null });
        expect(game.phase).toBe('play');
        expect(game.turn).toBe(1);
    });
    it('ストップ：役の点を得て、その局が終わる。親は上がった人', () => {
        const game = nearHongdan();
        play(game, { type: 'play', card: c(3, 2), target: null });
        play(game, { type: 'go', call: false });
        expect(game.players[0].score).toBe(3);
        expect(game.players[0].wins).toBe(1);
        expect(game.dealer).toBe(0);
        expect(game.round).toBe(2);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ winner: 0, points: 3, reason: 'stop' });
    });
    it('ゴー：続ける。点が増えるまで、もう選ばない', () => {
        const game = nearHongdan();
        play(game, { type: 'play', card: c(3, 2), target: null });
        play(game, { type: 'go', call: true });
        expect(game.players[0].go).toBe(1);
        expect(game.baseline[0]).toBe(3);
        expect(game.turn).toBe(1);
        expect(game.phase).toBe('play');
    });
    it('ゴーバク：ゴーをした人が、相手に先に上がられると、相手の点が2倍', () => {
        const game = nearHongdan();
        play(game, { type: 'play', card: c(3, 2), target: null });
        play(game, { type: 'go', call: true });
        play(game, { type: 'play', card: c(10, 2), target: null }); // 席1が青短の3枚目を取る
        expect(game.phase).toBe('go');
        play(game, { type: 'go', call: false });
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ winner: 1, baks: ['go'], base: 3, points: 6 });
        expect(game.players[1].score).toBe(6);
    });
    it('手札がなくなったときに上がり点に届けば、そのまま上がる', () => {
        const game = nearHongdan();
        game.players[0].hand = [c(3, 2)];
        play(game, { type: 'play', card: c(3, 2), target: null });
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ winner: 0 });
    });
    it('手札が切れたとき、ゴーをした人がいればその人の上がり。いなければ流れで、局は数えない', () => {
        const run = (go) => {
            const game = makeGame(5, { rounds: 3 });
            setup(game, { hands: [[c(1, 2)], [c(2, 2)]], field: [c(6, 0), c(7, 0)], stock: [c(8, 3), c(9, 3)], go });
            game.options.threshold = 7;
            play(game, { type: 'play', card: c(1, 2), target: null });
            play(game, { type: 'play', card: c(2, 2), target: null });
            return game;
        };
        const nagari = run([0, 0]);
        expect(nagari.events.find(e => e.type === 'roundEnd')).toMatchObject({ winner: null, reason: 'nagari' });
        expect(nagari.round).toBe(1);
        expect(nagari.players.map(p => p.wins)).toEqual([0, 0]);
        expect(nagari.phase).toBe('play');
        const exhaust = run([1, 0]);
        expect(exhaust.events.find(e => e.type === 'roundEnd')).toMatchObject({ winner: 0, reason: 'exhaust' });
    });
});

describe('局数と勝ち', () => {
    it('先に過半数の局を取った人の勝ち（1局なら1局、3局なら2局）', () => {
        const game = makeGame(3, { rounds: 3, threshold: 3 });
        const win = (seat) => {
            const red = idByTag('red');
            setup(game, { hands: [[c(3, 2), c(12, 2)], [c(10, 2), c(2, 3)]], field: [red[2], c(10, 1)], stock: [c(8, 3), c(11, 3)], captured: [[red[0], red[1]], [red[0], red[1]].map(() => 0)], turn: seat });
            game.players.forEach(p => { p.captured = []; });
            game.players[seat].captured = [red[0], red[1]];
            game.players[seat].hand = [c(3, 2), c(12, 2)];
            game.players[1 - seat].hand = [c(10, 2), c(2, 3)];
            play(game, { type: 'play', card: c(3, 2), target: null });
            play(game, { type: 'go', call: false });
        };
        win(0);
        expect(game.isOver()).toBe(false);
        win(0);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.players[0].wins).toBe(2);
    });
    it('流れが続いても、打ち切って終わる（勝ち数と点で決める）', () => {
        const game = makeGame(5, { rounds: 1, threshold: 7 });
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            for (const seat of game.actors()) {
                const [first] = game.legalFor(seat);
                game.applyCommand(seat, game.phase === 'go' ? { type: 'go', call: true } : first);
            }
        }
        expect(game.isOver()).toBe(true);
        expect(game.winners.length).toBeGreaterThan(0);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが見え、相手の手札・山の中身・シードは入らない', () => {
        const game = makeGame(4);
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players[1]).not.toHaveProperty('hand');
        expect(view.stockCount).toBe(20);
        const text = JSON.stringify(view);
        expect(text).not.toMatch(/seed/i);
        expect(createGameView(game, null).hand).toEqual([]);
        view.events.forEach(event => expect(event).not.toHaveProperty('hands'));
    });
});

describe('記録からの再現', () => {
    it('同じ記録から同じゲームになる（特別な出来事・ゴーを含む）', () => {
        let specials = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(players(true), { seed, rounds: 3, threshold: 3 });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) runCpuStep(game, cpuActors(game)[0], PROFILES[seed % 2 ? 'strong' : 'normal']);
            expect(game.isOver()).toBe(true);
            specials += game.events.filter(e => e.type === 'special').length;
            const saved = game.persist();
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
        expect(specials).toBeGreaterThan(0);
    });
    it('通らない操作は断り、状態を変えない', () => {
        const game = makeGame(2);
        const before = snapshot(game);
        const other = 1 - game.turn;
        expect(game.applyCommand(other, { type: 'play', card: game.players[other].hand[0] })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'go', call: true })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', card: 99 })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});
