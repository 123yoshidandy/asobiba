import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicPlay, basicLead } from '../public/js/cpu-search.js';
import { players, setup, playCards, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 4; seed++) {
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
        expect(a.turn).toBe(0);
        // 席1と席2の手札を入れ替える（席0の手札と、表向きの札を持つ親の席3はそのまま）。席0から見えるものは変わらない
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('基本の出し方：味方が勝っていれば低い札、勝てるなら一番低い勝ち札、勝てなければ一番低い札', () => {
        const trump = 'H';
        const trick = (...cards) => cards.map((card, i) => ({ seat: i, card }));
        // 席2が出す。味方（席0）が勝っている
        expect(basicPlay({ legal: ['KS', '9S'], trick: trick('AS', 'TS'), trump, seat: 2 })).toBe('9S');
        // 席1が出す。相手の席0が AS を出している。勝てる札はないので一番低い札
        expect(basicPlay({ legal: ['KS', '9S'], trick: trick('AS'), trump, seat: 1 })).toBe('9S');
        // 相手が Q を出している。勝てる A と K のうち、一番低い勝ち札
        expect(basicPlay({ legal: ['AS', 'KS', '9S'], trick: trick('QS'), trump, seat: 1 })).toBe('KS');
        // ついていけなければ、切り札で取る
        expect(basicPlay({ legal: ['9H', 'TD'], trick: trick('AS'), trump, seat: 1 })).toBe('9H');
        // 取れないなら、切り札は温存して低い札を捨てる
        expect(basicPlay({ legal: ['2H', '3D'], trick: trick('AS', '9H'), trump, seat: 1 })).toBe('3D');
    });

    it('基本の出し方：始めるときは、エース（切り札以外）から。なければ長いスートの低い札', () => {
        expect(basicLead(['AS', 'KS', '9D', '2H'], 'H')).toBe('AS');
        expect(basicLead(['KS', '9S', '5S', 'TD', '2H'], 'H')).toBe('5S');
        expect(basicLead(['AH', 'KH', 'QH', 'JH', 'TH', '2S'], 'H')).toBe('AH');
        expect(basicLead(['3H', '2H'], 'H')).toBe('2H');
    });

    it('つよいは、確実に取れる札で取る', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { trump: 'H', hands: [['9S', 'KC'], ['AS', 'TH'], ['9C', 'TD'], ['AH', 'QS']], turn: 0 });
        playCards(game, ['9S']);
        // 席1：スペードの A で取れる。切り札は温存する
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toEqual({ type: 'play', card: 'AS' });
    });

    it('見える札だけで決める：ビューには、ほかの人の手札も伏せた札もない', () => {
        const game = new Game(players(true), { seed: 3 });
        const view = createGameView(game, 1, { events: false });
        expect(view.hand.length).toBe(13);
        expect(view.hand).toEqual(game.players[1].hand);
        const others = game.players.filter(p => p.id !== 1).flatMap(p => p.hand).filter(c => c !== game.trumpCard);
        others.forEach(c => expect(JSON.stringify(view).includes(`"${c}"`)).toBe(false));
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
        const a = runMatches({ games: 60, profiles: ['normal', 'easy', 'normal', 'easy'] });
        expect(a.finished).toBe(60);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 100, profiles: ['easy', 'random', 'easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
