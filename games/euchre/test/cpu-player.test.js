import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideBid, handValue, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicPlay, basicDiscard } from '../public/js/cpu-search.js';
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
            for (let seed = 1; seed <= 6; seed++) {
                const game = playOut(new Game(players(true), { seed, target: 5 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        // 席1・2・3の手札の中身を入れ替える（席0の手札はそのまま）
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        // 宣言（席1から）：先に席1が決める。席1の手札は入れ替わっているので、席0の番まで進めて比べる
        a.applyCommand(1, { type: 'pass' });
        a.applyCommand(2, { type: 'pass' });
        a.applyCommand(3, { type: 'pass' });
        b.applyCommand(1, { type: 'pass' });
        b.applyCommand(2, { type: 'pass' });
        b.applyCommand(3, { type: 'pass' });
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('強い手札（右ジャックと左ジャックとエース）なら、ふつうもつよいもオーダーする。弱い手札ならパス', () => {
        const strong = new Game(players(true), { seed: 1 });
        const weakHand = ['9C', '9D', 'TS', 'QC', 'KD'];
        const goodHand = ['JH', 'JD', 'AH', 'KH', 'AS'];
        strong.players[1].hand = goodHand;
        strong.upcard = '9H';
        // 席1が最初に宣言する親にそろえる
        strong.dealer = 0;
        strong.turn = 1;
        expect(decideBid(viewOf(strong, 1), fixed, PROFILES.strong).type).toBe('order');
        expect(decideBid(viewOf(strong, 1), fixed, PROFILES.normal).type).toBe('order');
        strong.players[1].hand = weakHand;
        expect(decideBid(viewOf(strong, 1), fixed, PROFILES.strong).type).toBe('pass');
        expect(decideBid(viewOf(strong, 1), fixed, PROFILES.normal).type).toBe('pass');
    });

    it('取れそうな札が多いほど、手札の強さの点数が高い。左ジャックは切り札の仲間', () => {
        expect(handValue(['JH', 'JD', 'AH', 'KH', 'AS'], 'H')).toBeGreaterThan(handValue(['9H', '9D', 'TS', 'QC', 'KD'], 'H'));
        expect(handValue(['JD', '9S', '9C', 'TC', 'QC'], 'H')).toBeGreaterThan(handValue(['JC', '9S', '9C', 'TC', 'QC'], 'H'));
    });

    it('基本の出し方：味方が勝っていれば低い札、勝てるなら一番低い勝ち札、勝てなければ一番低い札', () => {
        const trump = 'H';
        const trick = (...cards) => cards.map((card, i) => ({ seat: i, card }));
        // 席2が出す。味方（席0）が勝っている
        expect(basicPlay({ legal: ['KS', '9S'], trick: trick('AS', 'TS'), trump, seat: 2, maker: 0 })).toBe('9S');
        // 席1が出す。相手の席0が AS を出している。勝てる札はないので一番低い札
        expect(basicPlay({ legal: ['KS', '9S'], trick: trick('AS'), trump, seat: 1, maker: 0 })).toBe('9S');
        // 相手が KS を出している。勝てる A と Q のうち、一番低い勝ち札
        expect(basicPlay({ legal: ['AS', 'QS', '9S'], trick: trick('QS'), trump, seat: 1, maker: 0 })).toBe('AS');
        expect(basicPlay({ legal: ['AS', 'KS', '9S'], trick: trick('QS'), trump, seat: 1, maker: 0 })).toBe('KS');
        // ついていけなければ、切り札で取る
        expect(basicPlay({ legal: ['9H', 'TD'], trick: trick('AS'), trump, seat: 1, maker: 0 })).toBe('9H');
    });

    it('基本の出し方：始めるときは、メーカーなら右ジャックから。切り札が少なければエース', () => {
        expect(basicPlay({ legal: ['JH', 'KH', 'AS', '9D'], trick: [], trump: 'H', seat: 0, maker: 0 })).toBe('JH');
        expect(basicPlay({ legal: ['9H', 'AS', '9D'], trick: [], trump: 'H', seat: 0, maker: 0 })).toBe('AS');
        expect(basicPlay({ legal: ['9H', 'TD', 'KC'], trick: [], trump: 'H', seat: 1, maker: 0 })).toBe('TD');
    });

    it('捨てる札：切り札とエースを残し、短いスートの低い札を捨てる', () => {
        expect(basicDiscard(['JH', 'AH', 'AS', 'KD', 'TC', '9D'], 'H')).toBe('TC');
    });

    it('つよいは、左ジャックを切り札として数えて、確実に取れる札を出す', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', maker: 1, hands: [['9S', 'KC'], ['JD', 'TH'], ['9C', 'TD'], ['AH', 'QS']], turn: 0 });
        playCards(game, ['9S']);
        // 席1：左ジャック（切り札）が、スペードの 9 を取る手と、切り札の10を温存する手
        const command = chooseCpuCommand(game, 1, PROFILES.strong);
        expect(command.type).toBe('play');
        expect(['JD', 'TH']).toContain(command.card);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 60, profiles: ['strong', 'normal', 'strong', 'normal'] });
        expect(s.finished).toBe(60);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.55);
        const a = runMatches({ games: 80, profiles: ['normal', 'easy', 'normal', 'easy'] });
        expect(a.finished).toBe(80);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 120, profiles: ['easy', 'random', 'easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
