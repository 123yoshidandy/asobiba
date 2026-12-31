import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';
import { skullChance, successChance, chooseCpuCommand, runCpuStep, bidderDoubt, cpuActor, isCpuTurn, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));

function newGame(n = 3) {
    for (let seed = 1; ; seed++) {
        const g = new Game(cpus(n), { seed });
        if (g.start === 0) return g;
    }
}
const ante = (g, discs) => g.players.forEach((p, s) => g.applyCommand(s, { type: 'place', disc: discs?.[s] ?? 'F' }));

describe('推し量り', () => {
    it('取り除かれた札が多いほど、ドクロのある見込みは下がる（持ち札を全部伏せたとき）', () => {
        const g = newGame();
        ante(g);
        // 席1が持ち札を全部伏せた形（4枚）と、2枚取り除かれて残りの2枚を全部伏せた形を比べる
        g.players[1].stack = ['F', 'F', 'F', 'S'];
        const before = skullChance(g, 0, 1, PROFILES.normal);
        g.players[1].lost = 2;
        g.players[1].discs = { F: 2, S: 0 }; // 中身は CPU からは見えない（枚数だけ使う）
        g.players[1].stack = ['F', 'F'];
        expect(skullChance(g, 0, 1, PROFILES.normal)).toBeLessThan(before);
    });

    it('このラウンドで宣言した人は、ドクロを伏せていなさそうと見る（やさしいは見ない）', () => {
        const g = newGame();
        ante(g);
        g.applyCommand(0, { type: 'place', disc: 'F' });
        const before = skullChance(g, 2, 1, PROFILES.normal);
        g.applyCommand(1, { type: 'challenge', bid: 1 });
        expect(skullChance(g, 2, 1, PROFILES.normal)).toBeLessThan(before * 0.5);
        expect(skullChance(g, 2, 1, PROFILES.normal)).toBeCloseTo(skullChance(g, 2, 1, { ...PROFILES.normal }), 5);
    });

    it('自分の山の、めくる分にドクロがあれば、成功の見込みは 0', () => {
        const g = newGame();
        ante(g, ['S', 'F', 'F']);
        const random = createRandom(1);
        expect(successChance(g, 0, 1, PROFILES.normal, random)).toBe(0);
        expect(successChance(g, 1, 1, PROFILES.normal, random)).toBe(1);
        expect(successChance(g, 1, 3, PROFILES.normal, random)).toBeGreaterThan(0);
        expect(successChance(g, 1, 3, PROFILES.normal, random)).toBeLessThan(1);
    });

    it('ほかの人の札の中身を入れ替えても、判断は変わらない（枚数だけ使う）', () => {
        const a = newGame(4);
        ante(a, ['F', 'S', 'F', 'F']);
        const b = Game.replay(...Object.values(a.persist()));
        // 席1と席2の伏せた札・持ち札の中身を入れ替える（枚数は同じ）
        b.players[1].stack = ['F'];
        b.players[2].stack = ['S'];
        expect(chooseCpuCommand(b, a.current, PROFILES.normal)).toEqual(chooseCpuCommand(a, a.current, PROFILES.normal));
    });
});

describe('CPU の判断', () => {
    it('めくるときは、まず自分の山。それから見込みの低い山（宣言した人の山）', () => {
        const g = newGame(4);
        ante(g);
        g.applyCommand(0, { type: 'place', disc: 'F' });
        g.applyCommand(1, { type: 'challenge', bid: 2 });
        g.applyCommand(2, { type: 'raise', bid: 4 });
        g.applyCommand(3, { type: 'pass' });
        g.applyCommand(0, { type: 'pass' });
        g.applyCommand(1, { type: 'pass' });
        expect(g.phase).toBe('reveal');
        expect(chooseCpuCommand(g, 2, PROFILES.normal)).toEqual({ type: 'flip', target: 2 });
        g.applyCommand(2, { type: 'flip', target: 2 });
        // 席1は宣言したので、ドクロを伏せていなさそう
        expect(chooseCpuCommand(g, 2, PROFILES.normal)).toEqual({ type: 'flip', target: 1 });
    });

    it('自分のドクロで失敗したら、花が2枚以上なら花を手放す', () => {
        const g = newGame();
        ante(g, ['S', 'F', 'F']);
        g.applyCommand(0, { type: 'challenge', bid: 1 });
        g.applyCommand(1, { type: 'pass' });
        g.applyCommand(2, { type: 'pass' });
        g.applyCommand(0, { type: 'flip', target: 0 });
        expect(chooseCpuCommand(g, 0, PROFILES.normal)).toEqual({ type: 'lose', disc: 'F' });
        g.players[0].discs = { F: 1, S: 1 };
        expect(chooseCpuCommand(g, 0, PROFILES.normal)).toEqual({ type: 'lose', disc: 'S' });
    });

    it('手札がなければ挑戦する。宣言の数は伏せた札の合計まで', () => {
        const g = newGame();
        ante(g);
        for (let i = 0; i < 3; i++) for (let s = 0; s < 3; s++) g.applyCommand(s, { type: 'place', disc: i < 2 ? 'F' : 'S' });
        const command = chooseCpuCommand(g, 0, PROFILES.normal);
        expect(command.type).toBe('challenge');
        expect(command.bid).toBeGreaterThanOrEqual(1);
        expect(command.bid).toBeLessThanOrEqual(g.totalOnMats());
    });

    it('同じ局面なら同じ手を選び、ゲームを変えない', () => {
        const g = newGame();
        ante(g);
        const before = JSON.stringify(g.players);
        expect(chooseCpuCommand(g, 0)).toEqual(chooseCpuCommand(g, 0));
        expect(JSON.stringify(g.players)).toBe(before);
    });

    it('人だけが操作を待っているときは進めない', () => {
        const g = new Game([{ name: 'あなた' }, ...cpus(2)], { seed: 1 });
        g.players.slice(1).forEach(p => g.applyCommand(p.id, { type: 'place', disc: 'F' }));
        expect(g.actors()).toEqual([0]);
        expect(isCpuTurn(g)).toBe(false);
        expect(cpuActor(g)).toBe(null);
        expect(runCpuStep(g)).toBe(false);
    });
});

describe('CPU 同士', () => {
    it.each([3, 4, 5, 6])('%i人で、最後まで止まらずに進む', (n) => {
        for (let seed = 1; seed <= 5; seed++) {
            const profiles = Array.from({ length: n }, (_, i) => (['easy', 'normal', 'strong'][i % 3]));
            const game = playMatch({ profiles, seed });
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winner).toBe(game.winner);
        }
    });

    it('やさしい < ふつう < つよい：4人戦の1席あたりの勝率がこの順になる（固定シード）', () => {
        const a = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.byLevel.normal / a.seats.normal).toBeGreaterThan(a.byLevel.easy / a.seats.easy * 2);
        const b = runMatches({ games: 600, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(b.byLevel.strong / b.seats.strong).toBeGreaterThan(b.byLevel.normal / b.seats.normal * 1.5);
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ', 'random'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});

// 癖のある相手：ドクロを伏せがちで、ドクロの回も花の回と同じように競って、ほかの人に上げさせる
function trapCommand(g, seat, random) {
    const hand = g.hand(seat);
    const mine = g.players[seat].stack;
    const trap = mine.includes('S');
    const put = (skull) => ({ type: 'place', disc: (skull && hand.S) || !hand.F ? 'S' : 'F' });
    const total = g.totalOnMats();
    if (g.phase === 'ante') return put(random() < 0.65);
    if (g.phase === 'turn') {
        if (total >= g.activeSeats().length || !g.handCount(seat)) return { type: 'challenge', bid: trap ? 1 : Math.max(1, Math.min(total, mine.length + (random() < 0.5 ? 1 : 0))) };
        return put(false);
    }
    if (g.phase === 'bid') {
        const next = g.bid + 1;
        const still = g.players.filter(p => !p.out && !g.passed.includes(p.id) && p.id !== seat).length;
        const up = trap ? next <= Math.ceil(total / 2) && still >= 2 && random() < 0.6 : next <= Math.min(total, mine.length + 1);
        return up ? { type: 'raise', bid: next } : { type: 'pass' };
    }
    return null;
}

function trapWins(profile, games) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const g = new Game(cpus(6), { seed: 1000 + Math.floor(i / 6) });
        const me = i % 6;
        const randoms = g.players.map((_, k) => createRandom(g.options.seed * 31 + k));
        while (!g.isOver()) {
            const s = g.actors()[0];
            const command = s === me ? null : trapCommand(g, s, randoms[s]);
            if (!command || !g.applyCommand(s, command)) runCpuStep(g, s, s === me ? profile : PROFILES.normal);
        }
        if (g.winner === me) wins++;
    }
    return wins;
}

describe('つよいの見立て（宣言した人の山のドクロ）', () => {
    it('宣言した人の山からドクロが出ると疑いが強まる。記録から再現しても同じ値', () => {
        const g = newGame(6);
        ante(g, ['F', 'S', 'F', 'F', 'F', 'F']);
        expect(bidderDoubt(g, 2, PROFILES.strong)).toBe(0);
        g.applyCommand(0, { type: 'challenge', bid: 2 });
        g.applyCommand(1, { type: 'raise', bid: 3 });
        g.applyCommand(2, { type: 'raise', bid: 4 });
        [3, 4, 5, 0, 1].forEach(s => g.applyCommand(s, { type: 'pass' }));
        g.applyCommand(2, { type: 'flip', target: 2 });
        g.applyCommand(2, { type: 'flip', target: 1 });
        const doubt = bidderDoubt(g, 3, PROFILES.strong);
        expect(doubt).toBeGreaterThan(0);
        // 自分の山は数えない
        expect(bidderDoubt(g, 1, PROFILES.strong)).toBe(0);
        const saved = g.persist();
        expect(bidderDoubt(Game.replay(saved.players, saved.options, saved.commands), 3, PROFILES.strong)).toBe(doubt);
    });

    it('ドクロで誘う相手が5人の卓で、見立てがあるほうが勝つ（固定シード）', () => {
        const { watch, ...plain } = PROFILES.strong;
        expect(trapWins(PROFILES.strong, 600)).toBeGreaterThan(trapWins(plain, 600) * 1.3);
    });
});
