import { describe, it, expect } from 'vitest';
import Game, { DECK, BID_VALUES, tallyWaste } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES, suggest } from '../public/js/cpu-player.js';
import { makeState, rollout, pickCard, determinize, chooseDiscard, toIdx, IDX, tableOf, legalOf } from '../public/js/cpu-search.js';
import { createRandom } from '../public/js/random.js';
import { players, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さでも決めた数のゲームまで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            const seeds = profile === PROFILES.strong ? 3 : 12;
            for (let seed = 1; seed <= seeds; seed++) {
                const game = playOut(new Game(players(true), { seed, rounds: 6 }), profile);
                expect(game.isOver()).toBe(true);
                expect(game.round).toBe(6);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('同じ状況なら、同じ手を選ぶ（乱数が決まっている）', () => {
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const a = playOut(new Game(players(true), { seed: 9, rounds: 6 }), profile);
            const b = playOut(new Game(players(true), { seed: 9, rounds: 6 }), profile);
            expect(snapshot(a)).toBe(snapshot(b));
        }
    });

    it('ほかの人の手札やスカートで、手を変えない（のぞかない）', () => {
        for (const seed of [3, 7]) {
            const a = new Game(players(true), { seed });
            const b = new Game(players(true), { seed });
            // 手番の席から見えない札（ほかの2席の手札とスカート）の中身を入れ替える（枚数は変わらない）
            const seat = a.turn;
            const [x, y] = [0, 1, 2].filter(s => s !== seat);
            [b.players[x].hand, b.players[y].hand] = [b.players[y].hand, b.players[x].hand];
            b.skat = [...a.skat].reverse();
            expect(b.players[seat].hand).toEqual(a.players[seat].hand);
            for (const profile of Object.values(PROFILES)) {
                expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
            }
        }
    });

    it('ビッドは、並びの中の値か、パス・「はい」のどれかで、手番でなければ何もしない', () => {
        const game = new Game(players(true), { seed: 5 });
        const seat = game.turn;
        for (const profile of Object.values(PROFILES)) {
            const command = chooseCpuCommand(game, seat, profile);
            expect(['bid', 'pass']).toContain(command.type);
            if (command.value !== undefined) expect(BID_VALUES).toContain(command.value);
        }
        expect(runCpuStep(game, (seat + 1) % 3, PROFILES.strong)).toBe(false);
    });

    it('強い手札（ジャック3枚とそろった切り札）は高くビッドし、弱い手札はパスする', () => {
        const game = new Game(players(true), { seed: 1 });
        const caller = game.turn;
        game.players[caller].hand = ['JC', 'JS', 'JH', 'AH', 'TH', 'KH', 'QH', 'AC', 'AS', '9H'];
        const strong = chooseCpuCommand(game, caller, PROFILES.strong);
        expect(strong.type).toBe('bid');
        expect(strong.value).toBeGreaterThanOrEqual(36);
        game.players[caller].hand = ['7C', '8C', '9S', '7D', '8D', '9D', 'QC', 'QD', 'QS', 'KH'];
        expect(chooseCpuCommand(game, caller, PROFILES.strong)).toEqual({ type: 'pass' });
    });

    it('捨てる2枚：スートが少なく守りのない札と点の高い札を捨て、A と切り札は残す', () => {
        const hand12 = ['JC', 'JS', 'AH', 'TH', 'KH', 'QH', 'AC', 'TC', '7D', 'TD', '8S', '9S'];
        const discard = chooseDiscard(hand12, 'H');
        expect(discard).toContain('TD');
        expect(discard).not.toContain('AC');
        expect(discard).not.toContain('JC');
        expect(discard).not.toContain('TC');          // A と一緒の10は守られている
        // ヌルは、危ない高い札を捨てる
        const hand12n = ['AC', '7C', '8C', 'KD', '7D', '8D', '9D', 'QS', '7S', '8S', '9H', '7H'];
        expect(chooseDiscard(hand12n, 'N')).toEqual(expect.arrayContaining(['AC', 'KD']));
    });

    it('見えない札の配り直しは、手札の枚数と空きスートに合う', () => {
        const random = createRandom(4);
        const tab = tableOf('H');
        const unseen = toIdx(DECK).slice(0, 22);   // クラブ8枚を含む
        const voids = { 1: [tab.eff[IDX.AC]] };
        for (let i = 0; i < 30; i++) {
            const deal = determinize({ unseen, slots: [{ seat: 1, count: 10 }, { seat: 2, count: 10 }], skatCount: 2, voids, tab, random });
            expect(deal.hands[1].length).toBe(10);
            expect(deal.hands[2].length).toBe(10);
            expect(deal.skat.length).toBe(2);
            expect(deal.hands[1].some(c => tab.eff[c] === voids[1][0])).toBe(false);
            expect([...deal.hands[1], ...deal.hands[2], ...deal.skat].sort((a, b) => a - b)).toEqual([...unseen].sort((a, b) => a - b));
        }
    });

    it('模擬は最後まで進み、手札の札だけを出す', () => {
        const random = createRandom(11);
        for (const g of ['H', 'G', 'N']) {
            const all = toIdx(DECK);
            for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
            const st = makeState({ game: g, declarer: 0, hands: [all.slice(0, 10), all.slice(10, 20), all.slice(20, 30)], leader: 1, skatPts: 0 });
            const nodes = rollout(st);
            expect(nodes).toBeGreaterThan(0);
            expect(st.hands.every(h => h.length === 0) || (g === 'N' && st.over)).toBe(true);
            if (g !== 'N') expect(st.declPts).toBeLessThanOrEqual(120);
        }
        const st = makeState({ game: 'H', declarer: 0, hands: [[IDX.JC, IDX['7D']], [IDX.AC], [IDX.KC]], leader: 0 });
        expect(legalOf(st, 0)).toEqual([IDX.JC, IDX['7D']]);
        expect(pickCard(st, 0, [IDX.JC, IDX['7D']])).toBeTypeOf('number');
    });

    it('ヒントは、操作する番の人にだけ出し、状態を変えない', () => {
        const game = new Game(players(false), { seed: 3 });
        const seat = game.actors()[0];
        const before = JSON.stringify(game.persist());
        const command = suggest(game, seat);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(seat, command)).toBe(true);
        expect(suggest(game, seat)).toBe(null);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうは、やさしいに大きく勝ち越す', () => {
        const s = runMatches({ games: 40, profiles: ['strong', 'normal', 'normal'] });
        expect(s.finished).toBe(40);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.4);
        const a = runMatches({ games: 60, profiles: ['normal', 'easy', 'easy'] });
        expect(a.finished).toBe(60);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.6);
    });
});

describe('出し方の見立て', () => {
    it('上限を決めた席には、それより強い同じスートの札を配らない', () => {
        const tab = tableOf('G');
        const unseen = DECK.map((_, i) => i).slice(0, 22);
        const e = tab.eff[unseen[0]];
        const random = createRandom(1);
        for (let k = 0; k < 20; k++) {
            const { hands } = determinize({ unseen, slots: [{ seat: 1, count: 10 }, { seat: 2, count: 10 }], skatCount: 2, voids: {}, caps: { 1: { [e]: 2 } }, tab, random });
            expect(hands[1].filter(c => tab.eff[c] === e && tab.str[c] > 2)).toEqual([]);
        }
    });

    const empty = () => [0, 1, 2].map(() => ({ chances: 0, wastes: 0 }));
    // 席1・2が守り。1トリック目は宣言者（席0）が取り、2トリック目は同じスートの残りを出す
    const plays = (first) => [
        { seat: 0, card: 'AS' }, { seat: 1, card: first }, { seat: 2, card: '8S' },
        { seat: 0, card: 'TS' }, { seat: 1, card: first === 'KS' ? '7S' : 'KS' }, { seat: 2, card: '9S' }
    ];

    it('取れないトリックで強いほうを先に出すと数える。ヌルは数えない', () => {
        expect(tallyWaste(empty(), plays('KS'), 0, 'G')[1]).toEqual({ chances: 1, wastes: 1 });
        expect(tallyWaste(empty(), plays('7S'), 0, 'G')[1]).toEqual({ chances: 1, wastes: 0 });
        expect(tallyWaste(empty(), plays('KS'), 0, 'N')[1]).toEqual({ chances: 0, wastes: 0 });
    });
});
