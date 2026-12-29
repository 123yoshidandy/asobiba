import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, chooseCpuCommand, buildModel, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, startPlay, setup, snapshot } from './helpers.js';

// 席 0 が手番の局面のビューを作る（grids の表の位置は ups）
const viewFor = ({ grids, ups, step = 'draw', top = '9D', held = null, heldFrom = null, count = grids.length }) => {
    const game = new Game(players(count), { seed: 1, rounds: 3 });
    const filled = Array.from({ length: count }, (_, i) => grids[i] ?? ['3S', '3H', '3C', '3D', '4S', '4H']);
    setup(game, { grids: filled, ups: ups ?? [], discards: [top], drawPile: ['5S', '6S', '7S'], turn: 0, step });
    if (held) { game.held = held; game.heldFrom = heldFrom; }
    return createGameView(game, 0, { events: false });
};

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（2人で対戦して、勝ちの割合で比べる）', () => {
        const games = 400;
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games: 12, profiles: ['strong', 'normal'] }); // 試し打ちは重いので少なめ
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.6);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.8);
    });
});

describe('見積もり（つよい）', () => {
    it('見えていない札は、見えている札・捨て札・手に持つ札を除いた分', () => {
        const view = viewFor({ grids: [['KS', 'KH', '7D', '7C', '2S', 'AD']], ups: [[0, 1, 2, 3]], top: '9D', count: 2 });
        const model = buildModel(view);
        // 席0の表4枚と捨て札1枚が見えている（席1の6枚は伏せている）
        expect(model.total).toBe(52 - 4 - 1);
        expect(model.counts.K).toBe(2);
        expect(model.counts['9']).toBe(3);
    });

    it('同じ列がそろえば0点・片方だけ見えていれば、そろう見込みの分だけ下がる', () => {
        const view = viewFor({ grids: [['KS', 'KH', '7D', 'KD', '2S', 'AD']], ups: [[0, 3]], count: 2 });
        const model = buildModel(view);
        expect(model.column('KS', 'KD')).toBe(0);
        expect(model.column('7S', '7H')).toBe(0);
        expect(model.column('QS', null)).toBeLessThan(10 + 6.5); // 同じ数字が出れば0点になる分、平均より低い
        expect(model.column(null, null)).toBeGreaterThan(0);
        expect(model.ev(['KS', 'KH', '7D', 'KD', null, null])).toBeCloseTo(model.column('KS', 'KD') + model.column('KH', null) + model.column('7D', null), 9);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        startPlay(game);
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
    });

    it('ほかの伏せた札・山札の並び・引いた札でない所が違っても、つよいの手は変わらない', () => {
        const game = new Game(players(3, true), { seed: 8, rounds: 3 });
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const seat = game.turn;
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const spots = game.players.flatMap(p => game.downPositions(p.id).map(pos => [p, pos]));
            const kept = spots.map(([p, pos]) => p.grid[pos]);
            const pile = [...game.drawPile];
            const pool = [...pile, ...kept].reverse();
            spots.forEach(([p, pos]) => { p.grid[pos] = pool.pop(); });
            game.drawPile = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            spots.forEach(([p, pos], k) => { p.grid[pos] = kept[k]; });
            game.drawPile = pile;
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('どの強さでも、通る手だけを選ぶ', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= (level === 'strong' ? 2 : 12); seed++) {
                const game = new Game(players(3, true), { seed, rounds: 3 });
                for (let i = 0; i < 2000 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    const command = chooseCpuCommand(game, seat, PROFILES[level]);
                    expect(game.applyCommand(seat, command), `${level} シード ${seed}：${game.lastError}`).toBe(true);
                }
                expect(game.isOver()).toBe(true);
            }
        });
    });

    it('最初に表にする札は、まだ表のない列から選ぶ', () => {
        const view = viewFor({ grids: [['KS', null, null, null, null, null]], ups: [[0]], step: 'setup', count: 2 });
        for (let seed = 1; seed <= 20; seed++) {
            ['normal', 'strong'].forEach(level => {
                const command = decide(view, createRandom(seed), PROFILES[level]);
                expect(command.type).toBe('reveal');
                expect([1, 2, 4, 5]).toContain(command.pos);
            });
        }
    });

    it('同じ数字を手に入れたら、表の同じ数字の列のもう一方に置いて、列をそろえる', () => {
        const view = viewFor({ grids: [['7S', 'KH', 'QC', '4D', '3H', '8C']], ups: [[0, 1, 2]], step: 'place', held: '7D', heldFrom: 'deck', count: 2 });
        ['normal', 'strong'].forEach(level => {
            expect(decide(view, createRandom(1), PROFILES[level])).toEqual({ type: 'swap', pos: 3 });
        });
    });

    it('捨て札に K（0点）があれば取る。高い札なら山札を引く', () => {
        const low = viewFor({ grids: [['QS', 'JH', 'TC', null, null, null]], ups: [[0, 1, 2]], top: 'KD', count: 2 });
        const high = viewFor({ grids: [['KS', 'AH', '2C', null, null, null]], ups: [[0, 1, 2]], top: 'QD', count: 2 });
        ['normal', 'strong'].forEach(level => {
            expect(decide(low, createRandom(1), PROFILES[level])).toEqual({ type: 'take' });
            expect(decide(high, createRandom(1), PROFILES[level])).toEqual({ type: 'draw' });
        });
    });

    it('高い札を引いたら、捨てて伏せた札をめくる（入れ替えて悪くしない）', () => {
        const view = viewFor({ grids: [['2S', 'AH', '3C', null, null, null]], ups: [[0, 1, 2]], step: 'place', held: 'QD', heldFrom: 'deck', count: 2 });
        ['normal', 'strong'].forEach(level => {
            const command = decide(view, createRandom(1), PROFILES[level]);
            expect(command.type).toBe('discard');
            expect([3, 4, 5]).toContain(command.pos);
        });
    });

    it('捨て札から取った札は、必ず入れ替える。捨てる手は選ばない', () => {
        const view = viewFor({ grids: [['2S', 'AH', '3C', null, null, null]], ups: [[0, 1, 2]], step: 'place', held: 'QD', heldFrom: 'discard', count: 2 });
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= 10; seed++) expect(decide(view, createRandom(seed), PROFILES[level]).type).toBe('swap');
        });
    });

    it('つよい：6枚を表にして終わらせる手が、ほかの人より悪くなりそうなら選ばない', () => {
        // 席0は位置5だけ伏せていて、見えている点は高い。席1は低い点で、ほぼ表。山札から K を引いたが、終わらせると負けやすい
        const grids = [['QS', 'JH', 'TC', 'QD', 'JD', '4C'], ['KS', 'KH', '2C', 'AD', '3S', '3H']];
        const ending = viewFor({ grids, ups: [[0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5]], step: 'place', held: 'KC', heldFrom: 'deck', count: 2 });
        const command = decide(ending, createRandom(1), PROFILES.strong);
        // 位置5と入れ替えて終わらせずに、高い札（位置0〜4）と入れ替えて点を下げる
        expect(command.type).toBe('swap');
        expect(command.pos).not.toBe(5);
    });

    it('CPU の1手は、記録の再現を変えない（ゲームの乱数を使わない）', () => {
        const game = new Game(players(3, true), { seed: 5, rounds: 3 });
        for (let i = 0; i < 60 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0]);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('決めた手が通らないときも、必ず通る手を打って進める', () => {
        const game = new Game(players(2, true), { seed: 2, rounds: 3 });
        const before = game.commands.length;
        expect(runCpuStep(game, game.turn, { kind: 'unknown' })).toBe(true);
        expect(game.commands.length).toBe(before + 1);
    });
});

describe('ヒント', () => {
    it('強さの設定に左右されず、同じ決め方で選ぶ。自分の番でなければ null', () => {
        const hard = new Game(players(3), { seed: 4, cpuLevel: 'strong' });
        const easy = new Game(players(3), { seed: 4, cpuLevel: 'easy' });
        expect(suggest(hard, hard.turn)).toEqual(suggest(easy, easy.turn));
        expect(suggest(hard, (hard.turn + 1) % 3)).toBe(null);
    });
});
