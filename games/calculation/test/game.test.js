import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, moveError, legalCommands, tapCommand, undo, replay, needRank, sequenceRank, currentCard, topCard,
    autoCompleteCommands, canAutoComplete, cloneGame, mixSeed, seedFromText, rankOf, suitOf, baseCard
} from '../public/js/game.js';
import { makeGame, values } from './helpers.js';

describe('配る', () => {
    it('土台の4枚（A・2・3・4）を組札に置き、残りの48枚が山札になる', () => {
        const game = createGame({ seed: 1 });
        expect(game.foundations.map(pile => values(pile))).toEqual([[1], [2], [3], [4]]);
        expect(game.foundations.map(pile => suitOf(pile[0]))).toEqual([0, 1, 2, 3]);
        expect(game.stock).toHaveLength(48);
        const all = [...game.stock, ...game.foundations.flat()];
        expect(new Set(all).size).toBe(52);
        expect(game.waste).toEqual([[], [], [], []]);
        expect(game.won).toBe(false);
    });

    it('同じシードは同じ配置、違うシードは違う配置', () => {
        expect(createGame({ seed: 5 })).toEqual(createGame({ seed: 5 }));
        expect(createGame({ seed: 5 }).stock).not.toEqual(createGame({ seed: 6 }).stock);
        expect(mixSeed(1, 0)).not.toBe(mixSeed(1, 1));
        expect(seedFromText('a')).toBe(seedFromText('a'));
    });
});

describe('組札の並び', () => {
    const seq = (i) => Array.from({ length: 13 }, (_, n) => sequenceRank(i, n) + 1);

    it('1ずつ・2ずつ・3ずつ・4ずつ増え、13 を超えたら 13 を引く', () => {
        expect(seq(0)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
        expect(seq(1)).toEqual([2, 4, 6, 8, 10, 12, 1, 3, 5, 7, 9, 11, 13]);
        expect(seq(2)).toEqual([3, 6, 9, 12, 2, 5, 8, 11, 1, 4, 7, 10, 13]);
        expect(seq(3)).toEqual([4, 8, 12, 3, 7, 11, 2, 6, 10, 1, 5, 9, 13]);
    });

    it('どの組札も13枚で、K で終わる。4つ合わせて、各ランクがちょうど4回出る', () => {
        const counts = new Array(14).fill(0);
        for (let i = 0; i < 4; i++) {
            expect(new Set(seq(i)).size).toBe(13);
            expect(seq(i).at(-1)).toBe(13);
            seq(i).forEach(v => counts[v]++);
        }
        expect(counts.slice(1)).toEqual(new Array(13).fill(4));
    });

    it('needRank は、置いた枚数から次のランクを返す（13枚そろえば null）', () => {
        expect(needRank(0, 1)).toBe(1);
        expect(needRank(1, 6)).toBe(0); // 2ずつ：Q の次は A
        expect(needRank(3, 13)).toBeNull();
        expect(baseCard(2)).toBe(2 + 26);
    });
});

describe('操作', () => {
    it('今の札は、次に要るランクの組札に置ける。違えば置けない', () => {
        const game = makeGame({ stock: [9, 2] }); // 今の札は 2。1つ目の組札（A のあと）が待つ
        expect(moveError(game, { from: 's', to: 'f0' })).toBeNull();
        expect(moveError(game, { from: 's', to: 'f1' })).not.toBeNull();
        expect(moveError(game, { from: 's', to: 'f' })).toBeNull();
        const result = applyCommand(game, { type: 'move', from: 's', to: 'f' });
        expect(result.ok).toBe(true);
        expect(values(game.foundations[0])).toEqual([1, 2]);
        expect(game.commands).toEqual([{ type: 'move', from: 's', to: 'f0' }]);
        expect(currentCard(game)).toBeDefined();
    });

    it('同じランクを待つ組札が2つあれば、番号の小さいほうへ置く（f の指定）', () => {
        const game = makeGame({ stock: [4], found: [3, 1, 1, 1] }); // f0 は 4 を待ち、f1 も 4 を待つ
        expect(values([topCard(game, 's')])).toEqual([4]);
        applyCommand(game, { type: 'move', from: 's', to: 'f' });
        expect(game.foundations[0]).toHaveLength(4);
        expect(game.foundations[1]).toHaveLength(1); // 番号の大きいほうは、そのまま待つ
    });

    it('組札に置けない今の札は、どの控えにも置ける。控えは何枚でも重ねられる', () => {
        const game = makeGame({ stock: [11, 12, 13, 7, 8, 9] });
        for (let n = 0; n < 6; n++) expect(applyCommand(game, { type: 'move', from: 's', to: 'w2' }).ok).toBe(true);
        expect(values(game.waste[2])).toEqual([9, 8, 7, 13, 12, 11]);
        expect(game.stock).toHaveLength(0);
    });

    it('控えの札は、組札にだけ動かせる（控えどうしは動かせない）。一番上の札だけ動かせる', () => {
        const game = makeGame({ waste: [[7, 2], [5]] });
        expect(moveError(game, { from: 'w0', to: 'w1' })).not.toBeNull();
        expect(moveError(game, { from: 'w0', to: 'f0' })).toBeNull();
        expect(moveError(game, { from: 'w1', to: 'f0' })).not.toBeNull();
        applyCommand(game, { type: 'move', from: 'w0', to: 'f0' });
        expect(values(game.waste[0])).toEqual([7]);
        expect(moveError(game, { from: 'w3', to: 'f0' })).not.toBeNull(); // 空の控え
    });

    it('正しくない操作は、局面を変えずに断る', () => {
        const game = makeGame({ stock: [9] });
        const before = JSON.stringify(game);
        for (const command of [{ type: 'draw' }, { type: 'move', from: 'f0', to: 'w0' }, { type: 'move', from: 's', to: 'x' }, { type: 'move', from: 's', to: 'f3' }, null]) {
            expect(applyCommand(game, command).ok).toBe(false);
        }
        expect(JSON.stringify(game)).toBe(before);
    });

    it('52枚すべてを積むと上がり', () => {
        const game = makeGame({ waste: [[13]], found: [12, 13, 13, 13] }); // f0 は 13 を待つ。残りは控えの K だけ
        const result = applyCommand(game, { type: 'move', from: 'w0', to: 'f0' });
        expect(result.events.map(event => event.type)).toEqual(['move', 'win']);
        expect(game.won).toBe(true);
        expect(moveError(game, { from: 'w0', to: 'f0' })).not.toBeNull();
        expect(legalCommands(game)).toEqual([]);
    });
});

describe('元に戻す・できる操作・押したとき', () => {
    it('元に戻すと、最後の操作を除いた局面になる。何手でも戻せる', () => {
        let game = createGame({ seed: 3 });
        const start = cloneGame(game);
        for (let n = 0; n < 12; n++) applyCommand(game, legalCommands(game).at(-1));
        expect(game.commands).toHaveLength(12);
        const before = cloneGame(game);
        game = undo(game);
        expect(game.commands).toHaveLength(11);
        expect(game).toEqual(replay({ seed: 3, commands: before.commands.slice(0, 11) }));
        for (let n = 0; n < 11; n++) game = undo(game);
        expect(game).toEqual(start);
        expect(undo(game)).toBeNull();
    });

    it('legalCommands は、すべて applyCommand が通す', () => {
        const game = createGame({ seed: 8 });
        for (let n = 0; n < 30 && !game.won; n++) {
            const commands = legalCommands(game);
            expect(commands.length).toBeGreaterThan(0);
            for (const command of commands) expect(moveError(game, command)).toBeNull();
            applyCommand(game, commands[n % commands.length]);
        }
    });

    it('tapCommand は、組札に置けるときだけ操作を返す', () => {
        const game = makeGame({ stock: [9, 2], waste: [[5]] });
        expect(tapCommand(game, 's')).toEqual({ type: 'move', from: 's', to: 'f' });
        expect(tapCommand(game, 'w0')).toBeNull();
        expect(tapCommand(game, 'w1')).toBeNull();
    });
});

describe('自動で上がる', () => {
    it('山札がなく、控えの一番上を順に積むだけで上がれるときだけ出る', () => {
        // f0 は Q・K を待つ。控えが [Q, K]（K が上）だと K が先に出てしまい、積めない
        const stuck = makeGame({ waste: [[12, 13]], found: [11, 13, 13, 13] });
        expect(canAutoComplete(stuck)).toBe(false);
        const ok = makeGame({ waste: [[13, 12]], found: [11, 13, 13, 13] });
        expect(canAutoComplete(ok)).toBe(true);
    });

    it('操作の列は、ルールに通して上がりまで届く', () => {
        const game = makeGame({ waste: [[13, 12]], found: [11, 13, 13, 13] });
        const commands = autoCompleteCommands(game);
        expect(commands).toEqual([{ type: 'move', from: 'w0', to: 'f0' }, { type: 'move', from: 'w0', to: 'f0' }]);
        const before = JSON.stringify(game);
        autoCompleteCommands(game);
        expect(JSON.stringify(game)).toBe(before);
        for (const command of commands) expect(applyCommand(game, command).ok).toBe(true);
        expect(game.won).toBe(true);
    });

    it('山札が残っていれば出ない', () => {
        expect(autoCompleteCommands(makeGame({ stock: [13], waste: [[12]], found: [11, 13, 13, 13] }))).toEqual([]);
    });
});

describe('ランクと札', () => {
    it('札の番号とランク・スート', () => {
        expect(rankOf(25)).toBe(12);
        expect(suitOf(25)).toBe(1);
    });
});
