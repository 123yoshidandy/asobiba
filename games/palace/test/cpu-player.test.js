import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, decide, legalPlays, chooseCpuCommand, chanceCanPlay, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { unseenCards } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, snapshot } from './helpers.js';

const viewFor = (hands, pile, { seat = 0, ups = [], downs = [], known = null } = {}) => {
    const game = makeGame(1, hands.length);
    setup(game, { hands, ups, downs, pile, turn: seat });
    if (known) game.known = known;
    return createGameView(game, seat, { events: false });
};

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（2人で対戦して、勝ちの割合で比べる）', () => {
        const games = 1000;
        const rate = (r) => r.wins[0] / r.finished;
        const strongVsNormal = runMatches({ games: 8, profiles: ['strong', 'normal'] }); // 試し打ちは重いので少なめ
        const normalVsEasy = runMatches({ games, profiles: ['normal', 'easy'] });
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
        expect(rate(strongVsNormal)).toBeGreaterThan(0.7);
        expect(rate(normalVsEasy)).toBeGreaterThan(0.6);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.actors()[0], PROFILES.strong);
        const b = chooseCpuCommand(game, game.actors()[0], PROFILES.strong);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
    });

    it('どの強さでも、通る手だけを選び、最後まで進む（入れ替え・出す・取る・下の札）', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (let seed = 1; seed <= (level === 'strong' ? 3 : 12); seed++) {
                const game = new Game(players(2 + (seed % 3), true), { seed });
                for (let i = 0; i < 4000 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    expect(runCpuStep(game, seat, PROFILES[level]), `${level} 席${seat}: ${game.lastError}`).toBe(true);
                }
                expect(game.isOver(), `${level} シード${seed}`).toBe(true);
            }
        });
    });

    it('出せる手は、数字ごとに1枚から持っている分まで。弱い数字の順', () => {
        const view = viewFor([['4S', '4H', '9C', 'AD', '2S'], ['5C']], ['7S']);
        expect(legalPlays(view).map(p => p.cards.join(''))).toEqual(['2S', '9C', 'AD']);
        const view2 = viewFor([['9S', '9H', 'JC'], ['5C']], ['7D']);
        expect(legalPlays(view2).map(p => p.cards.join('+'))).toEqual(['9S', '9S+9H', 'JC']);
    });

    it('出せる札がなければ取り、下の札だけなら下の札を選ぶ', () => {
        const random = createRandom(1);
        expect(decide(viewFor([['4S', '5H'], ['5C']], ['KS']), random)).toEqual({ type: 'take' });
        const down = decide(viewFor([[], ['5C']], ['KS'], { downs: [['3C', '4C', '5D']] }), random);
        expect(down.type).toBe('blind');
        expect([0, 1, 2]).toContain(down.index);
    });

    it('ふつうとつよいは、特別な札を温存して、弱い札から出す', () => {
        const view = viewFor([['4S', '2H', 'TD', 'KC'], ['5C']], ['3S']);
        ['normal', 'strong'].forEach(level => {
            const command = decide(view, createRandom(5), { ...PROFILES[level] });
            // ふつうは一定の割合で別の数字を出すので、乱数を固定して確かめる
            expect(command.type).toBe('play');
        });
        expect(decide(view, () => 0.1, PROFILES.normal)).toEqual({ type: 'play', cards: ['4S'] });
        expect(decide(view, () => 0.5, PROFILES.hint)).toEqual({ type: 'play', cards: ['4S'] });
    });

    it('つよいは、出して上がれるなら必ず出す', () => {
        const view = viewFor([['AS', 'AH'], ['5C']], ['3S'], { downs: [[]] });
        const game = makeGame(1, 2);
        setup(game, { hands: [['AS', 'AH'], ['5C']], downs: [[], ['4X']], pile: ['3S'], turn: 0 });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'play', cards: ['AS', 'AH'] });
        expect(view.you).toBe(0);
    });

    it('入れ替えでは、強い札を上の札にして、並びがよくなったら終える。ヒントは入れ替え中にも出る', () => {
        const game = makeGame(1, 2);
        game.players[0].hand = ['3S', '4S', 'AS'];
        game.players[0].up = ['5H', 'KH', '6H'];
        const command = suggest(game, 0);
        expect(command).toEqual({ type: 'swap', hand: 'AS', up: '5H' });
        expect(game.applyCommand(0, command)).toBe(true);
        expect(suggest(game, 0)).toEqual({ type: 'ready' });
    });
});

describe('つよいの試し打ち', () => {
    it('ほかの人の手札・下の札・山札の並びで、手が変わらない', () => {
        const game = new Game(players(3, true), { seed: 8 });
        for (let i = 0; i < 24 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const others = game.players.filter(p => p.id !== seat);
            // 全員が知っている札はそのままにして、ほかの札を入れ替える
            const hidden = (p) => p.hand.filter(c => !game.known[p.id].includes(c));
            const kept = others.map(p => ({ hand: [...p.hand], down: [...p.down] }));
            const pile = [...game.drawPile];
            const pool = [...pile, ...others.flatMap(p => [...hidden(p), ...p.down])].reverse();
            others.forEach(p => {
                const n = hidden(p).length;
                p.hand = [...p.hand.filter(c => game.known[p.id].includes(c)), ...pool.splice(0, n)];
                p.down = pool.splice(0, p.down.length);
            });
            game.drawPile = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            others.forEach((p, k) => { p.hand = kept[k].hand; p.down = kept[k].down; });
            game.drawPile = pile;
            runCpuStep(game, seat, PROFILES.strong);
        }
    });
});

describe('次の人が出せる確率', () => {
    it('取って持っていると分かる札で出せるなら 1、手札がなく上の札だけなら、その札で決まる', () => {
        const strongUp = viewFor([['4S'], [], ['3D']], ['KS'], { ups: [[], ['AS'], ['4H']] });
        expect(chanceCanPlay(strongUp, 1, 'K')).toBe(1);
        const weakUp = viewFor([['4S'], [], ['3D']], ['KS'], { ups: [[], ['5S'], ['4H']] });
        expect(chanceCanPlay(weakUp, 1, 'K')).toBe(0);
        expect(chanceCanPlay(weakUp, 1, '2')).toBe(1);
        const taken = viewFor([['4S'], ['5C'], ['3D']], ['KS'], { known: [[], ['AC'], []] });
        expect(chanceCanPlay(taken, 1, 'K')).toBe(1);
        const unknown = viewFor([['4S'], ['5C'], ['3D']], ['KS']);
        expect(chanceCanPlay(unknown, 1, 'K')).toBeGreaterThan(0);
        expect(chanceCanPlay(unknown, 1, 'K')).toBeLessThan(1);
    });

    it('見えていない札は、自分の札・上の札・場・焼却した札・取った札を除く', () => {
        const view = viewFor([['4S'], ['5C']], ['KS'], { ups: [['AS'], ['QH']], known: [[], ['9D']] });
        const unseen = unseenCards(view);
        ['4S', 'AS', 'QH', 'KS', '9D'].forEach(card => expect(unseen).not.toContain(card));
        expect(unseen).toContain('3C');
    });
});
