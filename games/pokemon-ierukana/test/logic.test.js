import { describe, it, expect } from 'vitest';
import { POKEDEX } from '../public/js/pokedex.js';
import { buildNameIndex, normalizeName } from '../public/js/normalize.js';
import { GENS, GEN_INFO, TYPE_COLORS } from '../public/js/gen-info.js';
import { applyCommand, createGame, genProgress, historyOf, isComplete, judge, mergeAnswers, pokemonOf, progress, replay, targetsOf } from '../public/js/logic.js';
import { parseOldData, serializeAnswers } from '../public/js/old-data.js';

const answer = (state, no, ts = 1000 + no) => applyCommand(state, { type: 'answer', no, ts }).state;

describe('図鑑のデータ', () => {
    it('1025 匹で、図鑑番号が 1 から並ぶ', () => {
        expect(POKEDEX).toHaveLength(1025);
        POKEDEX.forEach((p, i) => expect(p.no).toBe(i + 1));
    });

    it('世代の数と、世代ごとの情報・タイプの色がそろっている', () => {
        const gens = new Set(POKEDEX.map(p => p.gen));
        expect([...gens].sort((a, b) => a - b)).toEqual(GENS);
        GENS.forEach(gen => expect(GEN_INFO[gen].region).toBeTruthy());
        POKEDEX.forEach(p => {
            expect(p.types.length).toBeGreaterThan(0);
            p.types.forEach(type => expect(TYPE_COLORS[type], `${p.name} の ${type}`).toBeTruthy());
        });
    });

    it('名前が正規化すると重ならない', () => {
        expect(buildNameIndex(POKEDEX).size).toBeGreaterThanOrEqual(1025);
    });
});

describe('名前の正規化', () => {
    it('ひらがなとカタカナを同じにする', () => {
        expect(normalizeName('ぴかちゅう')).toBe(normalizeName('ピカチュウ'));
    });

    it('全角・半角・空白・中黒・ハイフンの違いを吸収する', () => {
        expect(normalizeName('ぽりごんｚ')).toBe('ポリゴンZ');
        expect(normalizeName(' ピカ チュウ ')).toBe('ピカチュウ');
        expect(normalizeName('タイプ：ヌル')).toBe('タイプヌル');
        expect(normalizeName('カプ・コケコ')).toBe('カプコケコ');
        expect(normalizeName('ニドラン♂')).toBe('ニドランオス');
        expect(normalizeName('ラ-ッキー')).toBe('ラーッキー');
    });

    it('空の入力は空になる', () => {
        expect(normalizeName('')).toBe('');
        expect(normalizeName(null)).toBe('');
        expect(normalizeName('  ')).toBe('');
    });
});

describe('判定', () => {
    const state = createGame({ mode: 'gen', gen: 1, startedAt: 0 });

    it('名前から図鑑番号を見つける（ひらがなでもよい）', () => {
        expect(judge(state, 'ひとかげ')).toEqual({ kind: 'ok', no: 4 });
        expect(judge(state, 'ポリゴンツー')).toEqual({ kind: 'out', no: 233, gen: 2 });
    });

    it('別名で見つける', () => {
        expect(judge(createGame({ mode: 'all' }), 'にどらんおす')).toEqual({ kind: 'ok', no: 32 });
        expect(judge(createGame({ mode: 'all' }), 'ニドランメス')).toEqual({ kind: 'ok', no: 29 });
    });

    it('見つからない・空・範囲の外・回答済みを分ける', () => {
        expect(judge(state, 'ぽけもん').kind).toBe('unknown');
        expect(judge(state, '  ').kind).toBe('empty');
        expect(judge(state, 'チコリータ')).toEqual({ kind: 'out', no: 152, gen: 2 });
        expect(judge(answer(state, 25), 'ピカチュウ')).toEqual({ kind: 'dup', no: 25 });
    });

    it('全世代では、どの世代の名前も ok', () => {
        expect(judge(createGame({ mode: 'all' }), 'チコリータ')).toEqual({ kind: 'ok', no: 152 });
    });
});

describe('操作の適用', () => {
    it('答えると、答えた順に増える。元の状態は変わらない', () => {
        const state = createGame({ mode: 'gen', gen: 1, startedAt: 0 });
        const next = answer(answer(state, 25), 4);
        expect(next.answers.map(a => a.no)).toEqual([25, 4]);
        expect(state.answers).toHaveLength(0);
        expect(progress(next)).toEqual({ done: 2, total: 151 });
    });

    it('範囲の外・回答済み・図鑑にない番号・知らない操作は受け付けない', () => {
        const state = answer(createGame({ mode: 'gen', gen: 1, startedAt: 0 }), 25);
        for (const command of [{ type: 'answer', no: 152, ts: 1 }, { type: 'answer', no: 25, ts: 1 }, { type: 'answer', no: 9999, ts: 1 }, { type: 'x' }]) {
            const result = applyCommand(state, command);
            expect(result.ok).toBe(false);
            expect(result.state).toBe(state);
        }
    });

    it('世代モードは 1 世代ぶん、全世代は 1025 匹がそろうとコンプ', () => {
        let gen = createGame({ mode: 'gen', gen: 6, startedAt: 0 });
        expect(targetsOf(gen)).toHaveLength(72);
        targetsOf(gen).forEach(p => { gen = answer(gen, p.no); });
        expect(isComplete(gen)).toBe(true);

        let all = createGame({ mode: 'all', startedAt: 0 });
        POKEDEX.forEach(p => { all = answer(all, p.no); });
        expect(all.answers).toHaveLength(1025);
        expect(isComplete(all)).toBe(true);
    });

    it('世代ごとの進み具合と、新しい順の履歴', () => {
        let state = createGame({ mode: 'all', startedAt: 0 });
        [1, 2, 152].forEach((no, i) => { state = answer(state, no, 100 + i); });
        expect(genProgress(state).get(1)).toEqual({ done: 2, total: 151 });
        expect(genProgress(state).get(2)).toEqual({ done: 1, total: 100 });
        expect(historyOf(state).map(a => a.no)).toEqual([152, 2, 1]);
        expect(historyOf(state, 2)).toHaveLength(2);
        expect(pokemonOf(152).name).toBe('チコリータ');
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面を作り直せる', () => {
        const config = { mode: 'gen', gen: 1, startedAt: 12345 };
        const commands = [4, 5, 6, 25, 7].map((no, i) => ({ type: 'answer', no, ts: 2000 + i }));
        let live = createGame(config);
        commands.forEach(command => { live = applyCommand(live, command).state; });
        expect(replay(config, commands)).toEqual(live);
    });

    it('オンラインでは、答えた人の席（by）も記録に残る', () => {
        const state = applyCommand(createGame({ mode: 'gen', gen: 1, startedAt: 0 }), { type: 'answer', no: 25, ts: 5, by: 1 }).state;
        expect(state.answers).toEqual([{ no: 25, ts: 5, by: 1 }]);
    });

    it('受け付けない操作が混ざっていても、記録から同じ局面になる', () => {
        const config = { mode: 'gen', gen: 2, startedAt: 1 };
        const commands = [{ type: 'answer', no: 1, ts: 1 }, { type: 'answer', no: 152, ts: 2 }, { type: 'answer', no: 152, ts: 3 }];
        expect(replay(config, commands).answers).toEqual([{ no: 152, ts: 2 }]);
    });

    it('保存の形（JSON）にしても同じ', () => {
        const config = { mode: 'all', startedAt: 7 };
        const commands = [{ type: 'answer', no: 1, ts: 5 }, { type: 'answer', no: 300, ts: 6 }];
        const saved = JSON.parse(JSON.stringify({ ...config, commands }));
        expect(replay(saved, saved.commands)).toEqual(replay(config, commands));
    });
});

describe('旧データの取り込み', () => {
    const old = {
        ok: true,
        room: '0000',
        answers: [
            { no: 25, player: 'あお', ts: '2026-08-30T00:00:00.000Z' },
            { no: 1, player: 'みどり', ts: '2026-08-29T00:00:00.000Z' },
            { no: 25, player: 'みどり', ts: '2026-08-31T00:00:00.000Z' },
            { no: 9999, player: 'あお', ts: '2026-08-29T00:00:00.000Z' },
            { no: 152, player: 'あお', ts: 'bad' }
        ]
    };

    it('旧データを、時刻の順の新しい形に直し、重複は先に答えたほうを残す', () => {
        const { answers, invalid, duplicate } = parseOldData(old);
        expect(answers.map(a => [a.no, a.player])).toEqual([[1, 'みどり'], [25, 'あお']]);
        expect(typeof answers[0].ts).toBe('number');
        expect([invalid, duplicate]).toEqual([2, 1]);
    });

    it('文字列の JSON も、answers の配列だけも、書き出した形も読める', () => {
        const { answers } = parseOldData(JSON.stringify(old));
        expect(parseOldData(old.answers).answers).toEqual(answers);
        expect(parseOldData(serializeAnswers(answers)).answers).toEqual(answers);
        expect(() => parseOldData('{"x":1}')).toThrow();
        expect(() => parseOldData('not json')).toThrow();
    });

    it('図鑑に合流させる：先着勝ちで、すでに答えた番号と範囲の外は無視する', () => {
        const base = answer(createGame({ mode: 'gen', gen: 1, startedAt: 0 }), 1);
        const incoming = [{ no: 1, player: 'みどり', ts: 1 }, { no: 25, player: 'あお', ts: 2 }, { no: 152, player: 'あお', ts: 3 }];
        const merged = mergeAnswers(base, incoming);
        expect([merged.added, merged.already, merged.outOfRange]).toEqual([1, 1, 1]);
        expect(merged.state.answers).toEqual([{ no: 1, ts: 1001 }, { no: 25, ts: 2, player: 'あお' }]);
    });

    it('合流の記録から、同じ局面を作り直せる', () => {
        const config = { mode: 'all', startedAt: 5 };
        const { answers } = parseOldData(old);
        const merged = mergeAnswers(createGame(config), answers);
        expect(replay(config, merged.commands)).toEqual(merged.state);
    });
});
