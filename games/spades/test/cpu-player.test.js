import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideBid, decidePlay, estimateTricks, nilRisk, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { players, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });
const bidView = (hand, bids = [null, null, null, null]) => {
    const game = new Game(players(true), { seed: 1 });
    game.players[0].hand = hand;
    game.players.forEach((p, i) => { p.bid = bids[i]; });
    game.turn = 0;
    return viewOf(game, 0);
};

const STRONG_HAND = ['AS', 'KS', 'QS', 'JS', 'TS', '9S', 'AH', 'KH', 'AD', 'KD', 'AC', 'KC', 'QC'];
const WEAK_HAND = ['2C', '3C', '4C', '2D', '3D', '5D', '2H', '3H', '4H', '2S', '3S', '4S', '6S'];

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さでも15シードとも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 15; seed++) {
                const game = playOut(new Game(players(true), { seed }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        b.players[2].hand = [...a.players[3].hand];
        b.players[3].hand = [...a.players[2].hand];
        // 手番（席1）の CPU が見えないはずの手札を入れ替えても、同じ手を選ぶ（ビッドの番と、出す番の両方）
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            expect(chooseCpuCommand(a, a.turn, profile)).toEqual(chooseCpuCommand(b, b.turn, profile));
        }
        while (a.phase === 'bid') {
            runCpuStep(a, a.turn);
            runCpuStep(b, b.turn);
        }
        expect(chooseCpuCommand(a, a.turn, PROFILES.strong)).toEqual(chooseCpuCommand(b, b.turn, PROFILES.strong));
    });

    it('ビッド：強い手は多く、弱い手はニル。取れる見込みの見積もりは、強い手が弱い手を上回る', () => {
        expect(estimateTricks(STRONG_HAND)).toBeGreaterThan(estimateTricks(WEAK_HAND) + 5);
        expect(nilRisk(WEAK_HAND)).toBeLessThan(nilRisk(STRONG_HAND));
        expect(decideBid(bidView(STRONG_HAND), fixed, PROFILES.strong)).toBeGreaterThanOrEqual(7);
        expect(decideBid(bidView(WEAK_HAND), fixed, PROFILES.strong)).toBe(0);
        expect(decideBid(bidView(WEAK_HAND), fixed, PROFILES.normal)).toBe(0);
        // 相方がニルなら、2人ともニルにはしない（つよい）
        expect(decideBid(bidView(WEAK_HAND, [null, null, 0, null]), fixed, PROFILES.strong)).toBeGreaterThan(0);
    });

    it('ビッドは1手ごとに0〜13の範囲で、どの強さでも通る', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = new Game(players(true), { seed });
            for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
                const command = chooseCpuCommand(game, game.turn, profile);
                expect(command.type).toBe('bid');
                expect(Number.isInteger(command.bid) && command.bid >= 0 && command.bid <= 13).toBe(true);
            }
        }
    });

    const follow = (hand, trick, { bids = [3, 3, 3, 3], tricks = [0, 0, 0, 0], seat = 0 } = {}) => {
        const game = new Game(players(true), { seed: 1 });
        const hands = [[], [], [], []];
        hands[seat] = hand;
        setup(game, { hands, turn: seat, bids, tricks, trick });
        return viewOf(game, seat);
    };

    it('ニルの本人は取られる側にまわる：取られない中で一番高い札を出し、取るしかなければ一番安く取る', () => {
        const trick = [{ seat: 1, card: '9C' }, { seat: 2, card: 'KC' }, { seat: 3, card: '4C' }];
        expect(decidePlay(follow(['QC', '2C', 'AD'], trick, { bids: [0, 3, 3, 3] }), fixed, PROFILES.strong)).toBe('QC');
        expect(decidePlay(follow(['AC', 'JC'], trick, { bids: [0, 3, 3, 3] }), fixed, PROFILES.strong)).toBe('JC'); // K より低い J なら取られない
        expect(decidePlay(follow(['AC', 'JC'], [{ seat: 1, card: '3C' }, { seat: 2, card: '5C' }, { seat: 3, card: '4C' }], { bids: [0, 3, 3, 3] }), fixed, PROFILES.normal)).toBe('JC');
    });

    it('相方がニルなら、相方の札が取りそうなときに、自分が上回って取る', () => {
        const trick = [{ seat: 1, card: '3C' }, { seat: 2, card: '9C' }, { seat: 3, card: '5C' }];
        const view = follow(['KC', 'TC', '2D'], trick, { bids: [3, 3, 0, 3] });
        expect(decidePlay(view, fixed, PROFILES.strong)).toBe('TC');
        expect(decidePlay(view, fixed, PROFILES.normal)).toBe('TC');
    });

    it('目標に足りているときは取らず、足りないときは取りにいく', () => {
        const trick = [{ seat: 3, card: 'TC' }];
        const hand = ['KC', '7C'];
        // 組の目標は 2+2、すでに4つ取っていれば、取らずに低い札
        expect(decidePlay(follow(hand, trick, { bids: [2, 3, 2, 3], tricks: [2, 0, 2, 0] }), fixed, PROFILES.normal)).toBe('7C');
        // 足りなければ、取りにいく
        expect(decidePlay(follow(hand, trick, { bids: [2, 3, 2, 3], tricks: [0, 0, 0, 0] }), fixed, PROFILES.normal)).toBe('KC');
    });

    it('相方が取りそうなトリックには、重ねない（最後の人なら必ず取れる）', () => {
        const trick = [{ seat: 1, card: '2C' }, { seat: 2, card: 'AC' }, { seat: 3, card: '4C' }];
        expect(decidePlay(follow(['KC', '3C'], trick), fixed, PROFILES.strong)).toBe('3C');
        expect(decidePlay(follow(['KC', '3C'], trick), fixed, PROFILES.normal)).toBe('3C');
    });

    it('取れる A を先に出して始める。切り札で切れる札があれば、一番安いスペードで切る', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { hands: [['AD', '3C', '5H'], [], [], []], turn: 0, trick: [] });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toBe('AD');
        const trick = [{ seat: 3, card: '9H' }];
        expect(decidePlay(follow(['2S', '8S', 'AC'], trick, { tricks: [0, 0, 0, 0] }), fixed, PROFILES.strong)).toBe('2S');
    });

    it('つよいは出た札を覚える：A が出ていれば K が取れる札になり、先に出して始める', () => {
        const game = new Game(players(true), { seed: 1 });
        const hands = [['KD', '3C', '5H'], [], [], []];
        setup(game, { hands, turn: 0, trick: [], plays: [{ seat: 1, card: 'AD' }, { seat: 2, card: '2D' }, { seat: 3, card: '3D' }, { seat: 0, card: '4D' }] });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toBe('KD');
        // ふつうは覚えないので、A でない K を取れる札とは見ない
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.normal)).not.toBe('KD');
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうは、やさしいに大きく勝ち越す（組対抗）', () => {
        const s = runMatches({ games: 200, teams: ['strong', 'normal'] });
        expect(s.finished).toBe(200);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.56);
        const a = runMatches({ games: 120, teams: ['normal', 'easy'] });
        expect(a.finished).toBe(120);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.75);
        const b = runMatches({ games: 100, teams: ['easy', 'random'] });
        expect(b.stuck).toBe(0);
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.4);
    });
});
