import { describe, it, expect } from 'vitest';
import Game, { ANIMALS, TRACK, moveAnimal, ranking, emptyTrack } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { legalCommands } from '../public/js/cpu-player.js';
import { players, makeGame, setTrack, snapshot } from './helpers.js';
import { newsOf } from '../public/js/art.js';

const act = (game, command) => expect(game.applyCommand(game.turn, command), game.lastError).toBe(true);

describe('準備', () => {
    it('人数は2〜6人。5頭は1〜3マスから走り始め、コインは3枚', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(7))).toThrow();
        const game = makeGame(4, 9);
        expect(game.track.flat()).toHaveLength(ANIMALS.length);
        expect(game.track.slice(1, 4).flat()).toHaveLength(ANIMALS.length);
        expect(game.players.every(p => p.coins === 3)).toBe(true);
        expect(snapshot(game)).toBe(snapshot(makeGame(4, 9)));
    });
});

describe('動き', () => {
    it('下の頭が動くと上も運ばれ、来たほうが上に乗る', () => {
        const track = emptyTrack();
        track[3] = [0, 1, 2];
        track[5] = [3];
        const move = moveAnimal(track, {}, 1, 2);
        expect(move.moved).toEqual([1, 2]);
        expect(track[3]).toEqual([0]);
        expect(track[5]).toEqual([3, 1, 2]);
        expect(ranking(track)).toEqual([2, 1, 3, 0]);
    });

    it('+1 の板はもう1マス進んで上に、−1 の板は戻って下にもぐる', () => {
        const track = emptyTrack();
        track[3] = [0];
        track[4] = [1];
        moveAnimal(track, { 5: { owner: 0, side: 1 } }, 1, 1);
        expect(track[6]).toEqual([1]);
        moveAnimal(track, { 5: { owner: 0, side: -1 } }, 0, 2);
        expect(track[4]).toEqual([0]);
        track[2] = [2];
        track[1] = [3];
        moveAnimal(track, { 2: { owner: 0, side: -1 } }, 3, 1);
        expect(track[1]).toEqual([3]);
    });
});

describe('手番と精算', () => {
    it('ダイスを引くと1コイン。5頭とも走ると区間の精算で、札は1位が数、2位が1、ほかは−1', () => {
        const game = makeGame(2, 3);
        setTrack(game, { 1: [0], 2: [1], 3: [2], 4: [3], 14: [4] });
        const first = game.turn;
        act(game, { type: 'bet', animal: 4 });
        act(game, { type: 'bet', animal: 0 });
        game.rolled = [0, 1, 2, 3].map(animal => ({ animal, value: 1 }));
        game.track[14] = [];
        game.track[8] = [4];
        act(game, { type: 'roll' });
        expect(game.leg).toBe(2);
        expect(game.rolled).toEqual([]);
        expect(game.players[first].coins).toBe(3 + 5 + 1);
        expect(game.players[1 - first].coins).toBe(3 - 1);
        expect(game.history[0].players[first].tiles[0].gain).toBe(5);
        expect(game.players.every(p => p.tiles.length === 0)).toBe(true);
    });

    it('板は空いたマスに1人1枚。板の隣と1マス目には置けない', () => {
        const game = makeGame(3, 2);
        setTrack(game, { 3: [0, 1, 2, 3, 4] });
        expect(game.applyCommand(game.turn, { type: 'trap', space: 1, side: 1 })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'trap', space: 3, side: 1 })).toBe(false);
        const owner = game.turn;
        act(game, { type: 'trap', space: 8, side: 1 });
        expect(game.trapSpaces(game.turn)).not.toContain(9);
        expect(game.trapSpaces(owner)).toContain(9);
    });

    it('ゴールしたら終わり。最後の賭けは置いた順に 8・5、外すと−1', () => {
        const game = makeGame(3, 4);
        setTrack(game, { 1: [0], 2: [1], 3: [2], 4: [3], [TRACK]: [4] });
        game.turn = 0;
        act(game, { type: 'final', animal: 4, kind: 'win' });
        act(game, { type: 'final', animal: 4, kind: 'win' });
        act(game, { type: 'final', animal: 3, kind: 'win' });
        game.rolled = [0, 1, 2, 3].map(animal => ({ animal, value: 1 }));
        act(game, { type: 'roll' });
        expect(game.isOver()).toBe(true);
        expect(game.finalResults.bets.map(b => b.gain)).toEqual([8, 5, -1]);
        expect(game.players.map(p => p.coins)).toEqual([3 + 1 + 8, 8, 2]);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(false);
    });
});

describe('記録と再現', () => {
    it.each([2, 4, 6])('%i人のでたらめな試合が最後まで進み、記録から同じ状態を再現できる', (n) => {
        for (let seed = 1; seed <= 10; seed++) {
            const game = new Game(players(n), { seed });
            let x = seed * 7919 + 1;
            for (let i = 0; i < 3000 && !game.isOver(); i++) {
                x = (x * 1103515245 + 12345) % 2147483648;
                const list = legalCommands(createGameView(game, game.turn));
                act(game, (x >> 8) % 2 ? list[0] : list[(x >> 16) % list.length]);
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });
});

describe('ビュー', () => {
    it('ほかの人の最後の賭けの頭は入れない。乱数の状態も入れない', () => {
        const a = makeGame(3, 5);
        const b = makeGame(3, 5);
        const first = a.turn;
        a.applyCommand(first, { type: 'final', animal: 0, kind: 'win' });
        b.applyCommand(first, { type: 'final', animal: 3, kind: 'win' });
        const other = (first + 1) % 3;
        expect(JSON.stringify(createGameView(a, other))).toBe(JSON.stringify(createGameView(b, other)));
        expect(createGameView(a, first).myFinals).toEqual([{ animal: 0, kind: 'win' }]);
        expect(JSON.stringify(createGameView(a, other))).not.toContain('seed');
    });
});

describe('知らせ', () => {
    const players = [{ name: 'あなた' }, { name: 'CPU1' }];
    it('ほかの人の最後の賭けと、踏まれた板を知らせる（頭は伏せる）', () => {
        expect(newsOf({ type: 'final', seat: 1, kind: 'lose' }, 0, players)).toBe('CPU1が全体の最下位に賭けました');
        expect(newsOf({ type: 'final', seat: 0, kind: 'win' }, 0, players)).toBeNull();
        expect(newsOf({ type: 'roll', animal: 0, trap: { owner: 1, side: -1 } }, 0, players)).toBe('うさぎがCPU1の板（−1）を踏みました');
        expect(newsOf({ type: 'roll', animal: 0, trap: null }, 0, players)).toBeNull();
    });
});
