import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicCommand, candidates, sampleHidden, beats } from '../public/js/cpu-search.js';
import { createRandom } from '../public/js/random.js';
import { players, setup, act, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('2人とも CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 4; seed++) {
                const game = playOut(new Game(players(true), { seed, target: 3 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('相手の手札と山札の中身で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        const me = a.turn;
        const opp = 1 - me;
        // 相手の手札と、山札の中身（表向きの切り札以外の6枚）を入れ替える。自分の手札と表向きの切り札は同じ
        const swapped = b.stock.slice(0, 6);
        b.stock.splice(0, 6, ...b.players[opp].hand);
        b.players[opp].hand = swapped;
        expect(b.players[opp].hand).not.toEqual(a.players[opp].hand);
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, me, profile)).toEqual(chooseCpuCommand(b, me, profile));
    });

    it('同じ状態なら同じ手を返す（乱数はシードから作る）', () => {
        const game = new Game(players(true), { seed: 11 });
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(game, game.turn, profile)).toEqual(chooseCpuCommand(game, game.turn, profile));
    });

    it('切り札の9を持っていて山札が3枚以上なら、交換する（ふつう・つよい）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['9H', 'AS', 'KD', '9C', 'JC', 'QD'], ['AD', 'TD', 'JD', 'KC', 'QC', 'AC']], stock: ['TS', 'QS', 'JS', 'KS', '9S', 'AH'], turn: 0 });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'swap' });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'swap' });
    });

    it('マリッジを宣言できるなら、切り札のスートを優先して宣言する（ふつう）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['KH', 'QH', 'KS', 'QS', '9C', 'JC'], ['AD', 'TD', 'JD', 'KC', 'QC', 'AC']], stock: ['TS', 'QD'], turn: 0, tricks: [1, 0], points: [10, 0] });
        expect(basicCommand(viewOf(game, 0))).toEqual({ type: 'play', card: 'KH', marry: true });
    });

    it('点が66に近ければ山札を閉じる（ふつう）。点が少なければ閉じない', () => {
        const hands = [['AH', 'TH', 'AS', 'TS', 'KH', 'AD'], ['9D', 'JD', 'KC', 'QC', '9C', 'JC']];
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands, stock: ['TD', 'QD', 'AC', 'QH'], turn: 0, tricks: [3, 1], points: [40, 5] });
        expect(basicCommand(viewOf(game, 0))).toEqual({ type: 'close' });
        game.players[0].points = 10;
        expect(basicCommand(viewOf(game, 0)).type).toBe('play');
    });

    it('受ける側：点の高い札は勝てる札で取る。取るほどの点がなければ、一番いらない札を出す（山札があるあいだ）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['AS', '9C'], ['TS', 'KS', '9D', 'JD', 'QC', 'KC']], stock: ['TD', 'QD', 'AC', 'QH'], turn: 0 });
        act(game, 'AS');
        const view = viewOf(game, 1);
        expect(view.legal.length).toBe(6);
        // 勝てる札はない（A は取れない）。点の低い札を出す
        expect(basicCommand(view)).toEqual({ type: 'play', card: '9D' });
        const g2 = new Game(players(true), { seed: 1 });
        setup(g2, { trump: 'H', hands: [['TS', '9C'], ['AS', 'KS', '9D', 'JD', 'QC', 'KC']], stock: ['TD', 'QD', 'AC', 'QH'], turn: 0 });
        act(g2, 'TS');
        expect(basicCommand(viewOf(g2, 1))).toEqual({ type: 'play', card: 'AS' });
    });

    it('閉じたあと：勝てる札があれば勝てる札を出す（決まり）。確実に取れる札から先に出す', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['AS', 'KC', '9C'], ['AC', 'TC', '9S']], stock: [], turn: 0 });
        game.played = ['TS', 'QS', 'JS', 'KS', 'AD', 'TD', 'KD', 'QD', 'JD', '9D', 'AH', 'TH', 'KH', 'QH', 'JH', '9H', 'JC', 'QC'];
        const lead = basicCommand(viewOf(game, 0));
        expect(lead.card).toBe('AS');
        act(game, 'AS');
        // 席1は、スペードの9しかない。ついていくしかない
        expect(viewOf(game, 1).legal).toEqual(['9S']);
    });

    it('見えていない札の配り直し：自分の手札・出た札・表向きの札は使わず、枚数が合う。相手のマリッジの札は相手の手に入れる', () => {
        const game = new Game(players(true), { seed: 5 });
        const me = game.turn;
        setup(game, { trump: 'H', hands: [['AS', 'KD', '9C', 'JC', 'QD', 'TD'], ['KS', 'QS', 'AD', 'TC', 'JD', '9D']], stock: ['TS', 'QC', 'JS', 'KC', '9S', 'AH'], turn: 0, tricks: [1, 1] });
        game.melds = [{ seat: 1, suit: 'S', points: 20 }];
        const view = viewOf(game, 0);
        const { hands, stock } = sampleHidden(view, createRandom(3));
        expect(hands[0]).toEqual(game.players[0].hand);
        expect(hands[1].length).toBe(6);
        expect(stock.length).toBe(6);
        expect(stock.at(-1)).toBe('AH');
        expect(hands[1]).toContain('KS');
        expect(hands[1]).toContain('QS');
        const all = [...hands[0], ...hands[1], ...stock, ...game.played];
        expect(new Set(all).size).toBe(all.length);
        expect(me).toBeDefined();
    });

    it('候補の手：交換・閉じる・マリッジの宣言あり／なし・各札', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['9H', 'KS', 'QS'], ['AD', 'TD', 'JD']], stock: ['TS', 'QC', 'AH'], turn: 0, tricks: [1, 0] });
        const list = candidates(viewOf(game, 0));
        expect(list).toContainEqual({ type: 'swap' });
        expect(list).toContainEqual({ type: 'close' });
        expect(list).toContainEqual({ type: 'play', card: 'KS', marry: true });
        expect(list).toContainEqual({ type: 'play', card: 'KS' });
        expect(list.length).toBe(2 + 3 + 2);
        expect(beats('AS', 'KS', 'H')).toBe(true);
        expect(beats('9H', 'AS', 'H')).toBe(true);
        expect(beats('AD', 'KS', 'H')).toBe(false);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 40, profiles: ['strong', 'normal'] });
        expect(s.finished).toBe(40);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.6);
        const a = runMatches({ games: 60, profiles: ['normal', 'easy'] });
        expect(a.finished).toBe(60);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 100, profiles: ['easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
