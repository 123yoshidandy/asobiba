import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideBid, handValue, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicPlay } from '../public/js/cpu-search.js';
import { players, setup, playCards, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5;
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 4; seed++) {
                const game = playOut(new Game(players(true), { seed, target: 301 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        // 席1・2の手札の中身を入れ替える（席0の手札はそのまま）
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        [a, b].forEach(g => { g.applyCommand(1, { type: 'pass' }); g.applyCommand(2, { type: 'pass' }); g.applyCommand(3, { type: 'pass' }); });
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('強い手札（J・9・A の切り札）なら、ふつうもつよいも取る。弱い手札ならパス', () => {
        const game = new Game(players(true), { seed: 1 });
        game.dealer = 0;
        game.turn = 1;
        game.upcard = 'AH';
        game.players[1].hand = ['JH', '9H', 'KH', 'AS', 'TS'];
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.strong).type).toBe('take');
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.normal).type).toBe('take');
        game.players[1].hand = ['7C', '8D', '9S', 'QC', '7D'];
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.strong).type).toBe('pass');
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.normal).type).toBe('pass');
    });

    it('切り札が強いほど、手札の強さの点数が高い。K と Q の両方はさらに高い', () => {
        expect(handValue(['JH', '9H', 'AH', 'KH', 'AS'], 'H')).toBeGreaterThan(handValue(['7H', '8D', '9C', 'QC', 'KD'], 'H'));
        expect(handValue(['KH', 'QH', '7C'], 'H')).toBeGreaterThan(handValue(['KH', 'QS', '7C'], 'H'));
    });

    it('基本の出し方：味方が取りそうなら点の高い札を乗せ、相手が取りそうなら勝てる一番弱い札、勝てなければ点の低い札', () => {
        const trump = 'H';
        const t = (...cards) => cards.map((card, i) => ({ seat: i, card }));
        // 席2が出す。味方（席0）が AS で取っていて、最後でなくても強いので、点の高い札（TS）を乗せる
        expect(basicPlay({ legal: ['TS', '9S', '7S'], trick: t('AS', 'KS'), trump, seat: 2, taker: 0 })).toBe('TS');
        // 席1が出す。相手の席0が AS。勝てる札はないので、点の低い札
        expect(basicPlay({ legal: ['KS', '9S'], trick: t('AS'), trump, seat: 1, taker: 0 })).toBe('9S');
        // 相手が QS を出している。勝てる A と K のうち、一番弱い勝ち札
        expect(basicPlay({ legal: ['AS', 'KS', '9S'], trick: t('QS'), trump, seat: 1, taker: 0 })).toBe('KS');
        // ついていけなければ、切り札で取る
        expect(basicPlay({ legal: ['9H'], trick: t('AS'), trump, seat: 1, taker: 0 })).toBe('9H');
    });

    it('基本の出し方：始めるときは、テイカーの組なら強い切り札（J）から。そうでなければエース', () => {
        expect(basicPlay({ legal: ['JH', 'KH', 'AS', '9D'], trick: [], trump: 'H', seat: 0, taker: 0 })).toBe('JH');
        expect(basicPlay({ legal: ['9H', 'AS', '9D'], trick: [], trump: 'H', seat: 0, taker: 1 })).toBe('AS');
        expect(basicPlay({ legal: ['9H', 'TD', 'KC'], trick: [], trump: 'H', seat: 1, taker: 0 })).toBe('KC');
    });

    it('つよいは、出す札を選ぶ。出せる札の中から選ぶ', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', taker: 1, turn: 0, hands: [['9S', 'KC'], ['JD', 'TH'], ['9C', 'TD'], ['AH', 'QS']] });
        playCards(game, ['9S']);
        const command = chooseCpuCommand(game, 1, PROFILES.strong);
        expect(command.type).toBe('play');
        expect(game.legalFor(1)).toContain(command.card);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 40, profiles: ['strong', 'normal', 'strong', 'normal'] });
        expect(s.finished).toBe(40);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.55);
        const a = runMatches({ games: 80, profiles: ['normal', 'easy', 'normal', 'easy'] });
        expect(a.finished).toBe(80);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 120, profiles: ['easy', 'random', 'easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
