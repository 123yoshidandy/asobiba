import { describe, it, expect } from 'vitest';
import Game, { SPIES, TEAM_SIZES, failsNeeded } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, decide, beliefs } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};

describe('決まりの表', () => {
    it('裏切り者の数と、班の人数', () => {
        expect([5, 6, 7, 8, 9, 10].map(n => SPIES[n])).toEqual([2, 2, 3, 3, 3, 4]);
        expect(TEAM_SIZES[7]).toEqual([2, 3, 3, 4, 4]);
        expect(failsNeeded(7, 3)).toBe(2);
        expect(failsNeeded(6, 3)).toBe(1);
    });
});

describe('進行', () => {
    it.each([5, 6, 7, 8, 10])('%i人の CPU だけの対局が、どの強さでも終わる', (n) => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = autoPlay(new Game(players(n), { seed: n }), level);
            expect(game.isOver()).toBe(true);
            expect(game.winners.length).toBe(game.spiesWin ? SPIES[n] : n - SPIES[n]);
        }
    });

    it('5回続けて否決されると、裏切り者の勝ち', () => {
        const game = new Game(players(5), { seed: 2 });
        for (let i = 0; i < 5; i++) {
            expect(game.applyCommand(game.leader, { type: 'team', members: [0, 1] })).toBe(true);
            game.players.forEach(p => game.applyCommand(p.id, { type: 'vote', approve: false }));
        }
        expect(game.isOver()).toBe(true);
        expect(game.spiesWin).toBe(true);
    });

    it('役目と任務の札は、終局まで本人（裏切り者どうし）にしか入らない', () => {
        const game = new Game(players(7), { seed: 3 });
        const loyal = game.spy.indexOf(false);
        const spy = game.spy.indexOf(true);
        const members = [spy, loyal];
        game.applyCommand(game.leader, { type: 'team', members });
        game.players.forEach(p => game.applyCommand(p.id, { type: 'vote', approve: true }));
        expect(game.applyCommand(loyal, { type: 'mission', success: false })).toBe(false);
        game.applyCommand(spy, { type: 'mission', success: false });
        const view = createGameView(game, loyal);
        expect(view.spies).toEqual([]);
        expect(view.cards).toEqual([]);
        expect(view.myCard).toBe(null);
        expect(createGameView(game, spy).spies).toContain(spy);
        game.applyCommand(loyal, { type: 'mission', success: true });
        const after = createGameView(game, loyal);
        expect(after.results[0]).toEqual({ team: game.team.length ? after.results[0].team : [], fails: 1, success: false });
        expect(after.cards).toEqual([]);
        expect(JSON.stringify(createGameView(game, null))).not.toContain('seed');
    });

    it('投票は、そろうまでほかの人に見えない', () => {
        const game = new Game(players(5), { seed: 4 });
        game.applyCommand(game.leader, { type: 'team', members: [0, 1] });
        game.applyCommand(0, { type: 'vote', approve: false });
        expect(createGameView(game, 1).votes).toEqual([null, null, null, null, null]);
        expect(createGameView(game, 0).votes[0]).toBe(false);
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(8), { seed: 9 }), 'strong');
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.results).toEqual(game.results);
        expect(again.winners).toEqual(game.winners);
    });
});

describe('CPU の推理', () => {
    it('味方の CPU は、役目が違っても公の情報が同じなら同じ手を選ぶ', () => {
        const game = new Game(players(7), { seed: 3 });
        game.applyCommand(game.leader, { type: 'team', members: [0, 1] });
        const me = game.spy.indexOf(false);
        const before = decide(createGameView(game, me), 'strong', createRandom(1));
        game.spy = game.spy.map((spy, i) => (i === me ? false : !spy));
        expect(decide(createGameView(game, me), 'strong', createRandom(1))).toEqual(before);
    });

    it('自分を含む組み合わせと、失敗の枚数に合わない組み合わせは数えない', () => {
        const game = new Game(players(5), { seed: 2 });
        game.results = [{ team: [1, 2], fails: 2, success: false }];
        const list = beliefs(createGameView(game, 0), 0).filter(b => b.weight > 0);
        expect(list.map(b => b.mask)).toEqual([(1 << 1) | (1 << 2)]);
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしでは、味方も裏切り者も勝つことがある', (level) => {
        const sides = new Set();
        for (let seed = 1; seed <= 60 && sides.size < 2; seed++) sides.add(autoPlay(new Game(players(7), { seed }), level).spiesWin);
        expect(sides.size).toBe(2);
    });
});
