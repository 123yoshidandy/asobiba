import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActor, chooseCommand, chooseCpuCommand, suggest, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `CPU${i}`, isCPU: true }));

describe('CPU', () => {
    it('CPU だけのゲームは、2〜4人のどれでも最後まで進む', () => {
        for (let seed = 1; seed <= 15; seed++) {
            const game = new Game(cpus(2 + (seed % 3)), { seed });
            for (let i = 0; i < 20000 && game.phase !== 'end'; i++) runCpuStep(game);
            expect(game.phase).toBe('end');
            expect(game.points(game.result.winnerId)).toBeGreaterThanOrEqual(10);
        }
    });

    it('人間の番では動かず、人間が持ちかけた交渉には CPU が答える', () => {
        const game = new Game([{ name: '人', isCPU: false }, { name: 'CPU', isCPU: true }], { seed: 2 });
        game.players.forEach(p => { p.isCPU = true; });
        while (game.phase === 'setup') runCpuStep(game);
        game.players[0].isCPU = false;
        while (game.currentPlayerIndex !== 0) runCpuStep(game);
        expect(cpuActor(game)).toBeNull();

        game.applyCommand(0, { type: 'roll' });
        game.pending = null;
        game.players[0].hand = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 3 };
        game.players[1].hand = { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 };
        game.applyCommand(0, { type: 'offerTrade', give: { ore: 3 }, get: { wood: 1 } });
        expect(cpuActor(game)).toBe(1);
        // 得な交渉なので受け、その場で交換が成立する
        runCpuStep(game);
        expect(game.trade).toBeNull();
        expect(game.players[0].hand.wood).toBe(1);
        expect(cpuActor(game)).toBeNull();
    });

    it('渡す枚数より少ない交渉は受けない。同じ相手からは、1手番に1回まで受ける', () => {
        const game = new Game([{ name: '人', isCPU: true }, { name: 'CPU', isCPU: true }], { seed: 2 });
        while (game.phase === 'setup') runCpuStep(game);
        const seat = game.currentPlayerIndex;
        const other = 1 - seat;
        game.applyCommand(seat, { type: 'roll' });
        game.pending = null;
        const cards = (some) => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, ...some });
        const answer = (give, get) => {
            expect(game.applyCommand(seat, { type: 'offerTrade', give, get }), game.lastError).toBe(true);
            return chooseCommand(game, other).accept;
        };
        // 余っている資源でも、3枚出して1枚もらう交換はしない
        game.players[seat].hand = cards({ brick: 1, ore: 6 });
        game.players[other].hand = cards({ sheep: 3, wood: 2 });
        expect(answer({ brick: 1 }, { sheep: 3 })).toBe(false);
        // 3枚もらえるなら受ける。同じ手番の2回目は受けない
        expect(answer({ ore: 3 }, { wood: 1 })).toBe(true);
        game.applyCommand(other, { type: 'respondTrade', id: game.trade.id, accept: true });
        expect(game.trade).toBeNull();
        expect(answer({ ore: 3 }, { wood: 1 })).toBe(false);
    });

    it('独占は、ほかの人が持っている資源に使う。だれもほとんど持っていないうちは持っておく', () => {
        const game = new Game(cpus(2), { seed: 2 });
        while (game.phase === 'setup') runCpuStep(game);
        const seat = game.currentPlayerIndex;
        game.applyCommand(seat, { type: 'roll' });
        game.pending = null;
        const cards = (some) => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, ...some });
        game.players[seat].hand = cards();
        game.players[seat].devCards = [{ type: 'monopoly', turn: 0 }];
        game.bank = { wood: 19, brick: 19, sheep: 19, wheat: 19, ore: 19 };
        expect(chooseCommand(game, seat).type).toBe('endTurn');
        game.bank.sheep = 14;
        expect(chooseCommand(game, seat)).toEqual({ type: 'playDev', card: 'monopoly', resource: 'sheep' });
    });

    it('7の捨て札は、次に建てたいものの材料を残して、余っている資源から捨てる', () => {
        const game = new Game(cpus(2), { seed: 2 });
        while (game.phase === 'setup') runCpuStep(game);
        const seat = game.currentPlayerIndex;
        game.players[seat].pieces = { road: 0, settlement: 0, city: 1 };
        game.players[seat].hand = { wood: 4, brick: 0, sheep: 0, wheat: 2, ore: 3 };
        game.pending = { type: 'discard', remaining: { [seat]: 4 } };
        expect(chooseCommand(game, seat).cards).toEqual({ wood: 4, brick: 0, sheep: 0, wheat: 0, ore: 0 });
    });

    it('1枚だけ足りないときは1枚対1枚を持ちかけ、人の返事を待つ。同じ手番には持ちかけ直さない', () => {
        const game = new Game([{ name: 'CPU', isCPU: true }, { name: '人', isCPU: true }], { seed: 2 });
        while (game.phase === 'setup') runCpuStep(game);
        const seat = game.currentPlayerIndex;
        const other = 1 - seat;
        game.players[other].isCPU = false;
        game.applyCommand(seat, { type: 'roll' });
        game.pending = null;
        // 都市だけを目指せるようにして、鉄を1枚足りなくする
        game.players[seat].pieces = { road: 0, settlement: 0, city: 1 };
        game.players[seat].hand = { wood: 2, brick: 0, sheep: 0, wheat: 2, ore: 2 };
        game.bank.ore = 16;
        const command = chooseCpuCommand(game, seat, 'strong');
        expect(command).toEqual({
            type: 'offerTrade',
            give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
            get: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 }
        });
        expect(suggest(game, seat).command.type).not.toBe('offerTrade');
        runCpuStep(game, seat, 'strong');
        expect(cpuActor(game)).toBeNull();
        game.applyCommand(other, { type: 'respondTrade', id: game.trade.id, accept: false });
        expect(cpuActor(game)).toBe(seat);
        expect(chooseCpuCommand(game, seat, 'strong').type).not.toBe('offerTrade');
    });

    it('交渉には人間が先に答え、CPU は人間がみな答えてから答える', () => {
        const game = new Game([{ name: '人A', isCPU: false }, { name: '人B', isCPU: false }, { name: 'CPU', isCPU: true }], { seed: 2 });
        game.players.forEach(p => { p.isCPU = true; });
        while (game.phase === 'setup') runCpuStep(game);
        game.players[0].isCPU = false;
        game.players[1].isCPU = false;
        while (game.currentPlayerIndex !== 0) {
            if (cpuActor(game) === null) game.applyCommand(game.currentPlayerIndex, game.rolled ? { type: 'endTurn' } : { type: 'roll' });
            else runCpuStep(game);
            game.pending = null;
        }
        if (!game.rolled) game.applyCommand(0, { type: 'roll' });
        game.pending = null;
        game.players[0].hand = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 3 };
        game.players[2].hand = { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 };
        game.applyCommand(0, { type: 'offerTrade', give: { ore: 3 }, get: { wood: 1 } });
        expect(cpuActor(game)).toBeNull();
        // 人間が受ければ、CPU より先に交換が決まる
        game.players[1].hand = { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 };
        game.applyCommand(1, { type: 'respondTrade', id: game.trade.id, accept: false });
        expect(cpuActor(game)).toBe(2);
    });

    it('実際に打つ CPU は見落とすが、同じ手番の中では考えが変わらない。アシストのおすすめは見落とさない', () => {
        let differs = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(cpus(4), { seed });
            // 初期配置の1つ目：見落としのない手は、一番良い場所
            const sharp = chooseCommand(game, game.currentPlayerIndex);
            const casual = chooseCpuCommand(game, game.currentPlayerIndex);
            expect(chooseCpuCommand(game, game.currentPlayerIndex)).toEqual(casual);
            expect(suggest(game, game.currentPlayerIndex).command).toEqual(sharp);
            if (casual.at !== sharp.at) differs++;
        }
        expect(differs).toBeGreaterThan(0);
        expect(differs).toBeLessThan(20);
    });

    it('盗賊は、点の高い人ばかりを狙わない', () => {
        const targets = new Map();
        for (let seed = 1; seed <= 40; seed++) {
            const game = new Game(cpus(3), { seed });
            while (game.phase === 'setup') runCpuStep(game);
            game.players.forEach(p => { p.hand = { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 1 }; });
            // 1番を大きく先行させ、0番が騎士で盗賊を動かす
            game.longestRoad = 1;
            game.largestArmy = 1;
            game.currentPlayerIndex = 0;
            game.pending = { type: 'robber' };
            [['casual', chooseCpuCommand], ['sharp', chooseCommand]].forEach(([kind, choose]) => {
                const { victim } = choose(game, 0);
                if (victim !== null) targets.set(`${kind}${victim}`, (targets.get(`${kind}${victim}`) ?? 0) + 1);
            });
        }
        // 見落としのない手（アシスト）は先行する1番を狙うが、実際に打つ CPU は2番も同じくらい狙う
        expect(targets.get('sharp1')).toBeGreaterThan(targets.get('sharp2') ?? 0);
        expect(targets.get('casual2')).toBeGreaterThan(targets.get('casual1') / 2);
    });

    it('部屋を出た人の手番は、代わりに CPU が打つ', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }], { seed: 4 });
        expect(cpuActor(game)).toBeNull();
        game.applyCommand(game.currentPlayerIndex, { type: 'proxy' });
        expect(cpuActor(game)).toBe(game.currentPlayerIndex);
    });
});

describe('CPU の強さ', () => {
    it('つよいは見落とさない手（アシストと同じ）を選び、最後まで進む', () => {
        const game = new Game(cpus(3), { seed: 7 });
        for (let i = 0; i < 3000 && game.phase !== 'end'; i++) {
            const seat = cpuActor(game);
            const command = chooseCpuCommand(game, seat, 'strong');
            // 交渉の持ちかけだけは、アシストのおすすめにはない
            if (command.type !== 'offerTrade') expect(command).toEqual(chooseCommand(game, seat));
            runCpuStep(game, seat, 'strong');
        }
        expect(game.phase).toBe('end');
    });
});

describe('CPU の強さ（やさしい・ふつう・つよい）', () => {
    it('normalizeLevel は旧い id を今の3段階に直す', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice'].map(normalizeLevel)).toEqual(['easy', 'easy']);
        expect([undefined, null, '', 'unknown', 42].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
        expect(Object.values(CPU_LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
    });

    it('やさしいは常に合法手を打ち、止まらず最後まで進む（旧 id でも動く）', () => {
        for (const level of ['easy', 'practice']) {
            const game = new Game(cpus(3), { seed: 11 });
            for (let i = 0; i < 20000 && game.phase !== 'end'; i++) expect(runCpuStep(game, cpuActor(game), level)).toBe(true);
            expect(game.phase).toBe('end');
        }
    });

    it('やさしい < ふつう < つよい（固定シードの対戦の勝率）', () => {
        const rate = (levels, seats) => {
            const r = runMatches({ games: 40, levels, seedBase: 1 });
            return seats.reduce((sum, i) => sum + r.wins[i], 0) / (r.finished * seats.length);
        };
        // 4人戦で、1席だけ違う強さ。基準は同じ強さ（0.25）
        const easy = rate(['easy', 'normal', 'normal', 'normal'], [0]);
        const strong = rate(['strong', 'normal', 'normal', 'normal'], [0]);
        expect(easy).toBeLessThan(0.15);
        expect(strong).toBeGreaterThan(easy + 0.15);
        const weakVsNormal = rate(['normal', 'easy', 'easy', 'easy'], [1, 2, 3]);
        expect(weakVsNormal).toBeLessThan(0.22);
    });
});
