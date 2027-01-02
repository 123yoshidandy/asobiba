import { describe, it, expect, vi } from 'vitest';
import { advise, advisePair, adviceKey, candidates, createAdviceSlot, runSliced, trial, HINT_SEEDS, TEMPLATES } from '../public/js/cpu-suggest.js';
import { normalizeTactic, emptyTactic, MAX_RULES } from '../public/js/rules.js';
import { ARMS } from '../public/js/arms.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { CHALLENGES, violations } from '../public/js/challenges.js';
import { STAGES } from '../public/js/stages.js';

// 対戦に使ったシードを覚える
const { used } = vi.hoisted(() => ({ used: new Set() }));
vi.mock('../public/js/battle.js', async (importOriginal) => {
    const original = await importOriginal();
    return { ...original, runBattle: (options) => { used.add(options.seed); return original.runBattle(options); } };
});

const line = (when, act, wait = 0) => ({ on: true, when, act, wait });
const save = { k: 'save' };
const spawn = (unit, at = 'random') => ({ k: 'spawn', unit, at });
const always = { k: 'always' };
const tactic = (rules) => normalizeTactic({ ...emptyTactic('ためし'), rules });
const idle = tactic([line([always], save)]);
const finish = (steps) => {
    let next = steps.next();
    while (!next.done) next = steps.next();
    return next.value;
};

const mixed = tactic([
    line([{ k: 'money', op: 'lt', n: 4000 }], save),
    line([{ k: 'threat', cls: 'air', dist: 50, unless: [] }], spawn('missile', 'target')),
    line([always], spawn('tank'))
]);

describe('ヒントの候補', () => {
    const list = candidates(mixed);
    const of = (kind) => list.filter((c) => c.kind === kind);

    it('雛形はどれも正しい行で、20 前後ある', () => {
        expect(TEMPLATES.length).toBeGreaterThanOrEqual(18);
        for (const t of TEMPLATES) expect(() => tactic([t])).not.toThrow();
    });

    it('行を足す', () => {
        expect(of('add').length).toBeGreaterThan(0);
        for (const c of of('add')) expect(c.tactic.rules).toHaveLength(4);
        expect(of('add')[0].text).toBe('1行目に行を足す');
    });

    it('行の順番を1つ動かす・先頭へ', () => {
        const texts = of('move').map((c) => c.text);
        expect(texts).toContain('1行目を1つ下へ');
        expect(texts).toContain('3行目をいちばん上へ');
    });

    it('行を消す', () => {
        expect(of('del').map((c) => c.text)).toContain('2行目を消す');
        for (const c of of('del')) expect(c.tactic.rules).toHaveLength(2);
    });

    it('条件の数字と休みを、隣の値にする', () => {
        const texts = of('num').map((c) => c.text);
        expect(texts).toContain('1行目の「お金が4000未満」を「お金が5000未満」に');
        expect(texts).toContain('2行目の休みを「なし」から「0.5秒」に');
    });

    it('出撃させる兵器の動きを1つ変える', () => {
        expect(of('arm').map((c) => c.text)).toContain('戦車の進む先を「中央」に');
        expect([...new Set(of('arm').map((c) => c.arm))]).toEqual(['tank', 'missile']);
    });

    it('出す兵種と高さを、1か所変える', () => {
        const units = of('unit').map((c) => c.text);
        expect(units).toContain('2行目の対空ミサイルを戦車に変える');
        expect(of('at').map((c) => c.text)).toContain('3行目の出す高さを「ランダム」から「上」に変える');
        // 「脅威」のない行に、「対象の高さ」は勧めない
        expect(of('at').some((c) => c.line === 2 && c.tactic.rules[2].act.at === 'target')).toBe(false);
    });

    it('編成の中の兵種と、行が使う編成を変える', () => {
        const formed = normalizeTactic({
            ...emptyTactic('編成'),
            rules: [line([always], { k: 'formation', i: 0 })],
            formations: [[{ type: 'tank', y: 40 }, { type: 'tank', y: 60 }], [{ type: 'infantry', y: 50 }]]
        });
        const forms = candidates(formed).filter((c) => c.kind === 'form');
        expect(forms.map((c) => c.text)).toContain('1行目の編成Aを編成Bに変える');
        const swapped = forms.find((c) => c.text === '編成Aの戦車（2体）を歩兵に変える');
        expect(swapped.tactic.formations[0].map((e) => e.type)).toEqual(['infantry', 'infantry']);
        expect(swapped.tactic.rules).toEqual(formed.rules);
    });

    it('一度も動かなかった行は、安くする直しだけにする', () => {
        const idleLines = candidates(mixed, null, [1, 0, 1]).filter((c) => c.kind === 'unit' && c.line === 1);
        expect(idleLines.every((c) => ARMS[c.tactic.rules[1].act.unit].cost < ARMS.missile.cost)).toBe(true);
        expect(candidates(mixed, null, [1, 0, 1]).some((c) => c.kind === 'at' && c.line === 1)).toBe(false);
    });

    it('行が上限なら、足す候補を出さない。強化は変えない', () => {
        const full = tactic(Array.from({ length: MAX_RULES }, () => line([always], spawn('tank'))));
        expect(candidates(full).some((c) => c.kind === 'add')).toBe(false);
        const boosted = normalizeTactic({ ...mixed, boost: { tank: { life: 3 } } });
        for (const c of candidates(boosted)) expect(c.tactic.boost).toEqual(boosted.boost);
    });
});

describe('ヒントの勧め', () => {
    it('弱い戦術には、確かめの勝ちが増える直し方を勧める。同じ戦術と相手なら、同じ勧め', () => {
        const result = finish(advise(idle, BUILTIN.random));
        expect(result.status).toBe('found');
        const points = (t) => t.wins + t.draws / 2;
        expect(points(result.after)).toBeGreaterThan(points(result.before));
        expect(finish(advise(idle, BUILTIN.random))).toEqual(result);
    });

    it('全部勝てる戦術には、「見つからない」', () => {
        const strong = tactic([line([always], spawn('infantry'))]);
        const result = finish(advise(strong, idle));
        expect(result.status).toBe('none');
        expect(result.perfect).toBe(true); // 組の探しも勧めない
    });

    it('途中経過は、全体の数を超えない', () => {
        const steps = [...advise(mixed, BUILTIN.random)];
        expect(steps.length).toBeGreaterThan(50);
        expect(steps.at(-1).done).toBeLessThanOrEqual(steps[0].total);
    });

    it('勝ち抜きの本番の3戦のシードは使わない', () => {
        const stageSeeds = new Set(STAGES.flatMap((s) => s.seeds));
        for (const seed of [...HINT_SEEDS.search, ...HINT_SEEDS.check]) expect(stageSeeds.has(seed)).toBe(false);
        used.clear();
        finish(advise(idle, STAGES[0].tactic));
        expect(used.size).toBeGreaterThan(0);
        for (const seed of used) expect(stageSeeds.has(seed)).toBe(false);
    });

    it('しばりの条件を守る直しだけを勧め、今が破っていれば知らせる', () => {
        const condition = CHALLENGES.wave; // 歩兵を出さない
        const list = candidates(mixed, condition);
        expect(list.length).toBeGreaterThan(0);
        for (const c of list) expect(violations(condition, c.tactic)).toEqual([]);
        const weak = tactic([line([always], save)]);
        const result = finish(advise(weak, BUILTIN.random, condition));
        if (result.status === 'found') expect(violations(condition, result.change.tactic)).toEqual([]);
        expect(finish(advise(tactic([line([always], spawn('infantry'))]), BUILTIN.random, condition)).status).toBe('blocked');
    });

    it('古い勧めは入れない（2度目・戦術や相手や条件が変わったとき）', () => {
        const slot = createAdviceSlot();
        const change = { text: 'x' };
        const put = () => slot.put(change, adviceKey(mixed, BUILTIN.random));
        put();
        expect(slot.take(mixed, BUILTIN.random)).toBe(change);
        expect(slot.take(mixed, BUILTIN.random)).toBeNull();
        put();
        expect(slot.take(idle, BUILTIN.random)).toBeNull();
        put();
        expect(slot.take(mixed, BUILTIN.sample)).toBeNull();
        put();
        expect(slot.take(mixed, BUILTIN.random, CHALLENGES.wave)).toBeNull();
    });

    it('Worker がないときは小分けで進め、やめたら結果を出さない', async () => {
        const job = { cancelled: false };
        let pauses = 0;
        const result = await runSliced(advise(idle, BUILTIN.random), job, () => {}, async () => { if (++pauses === 2) job.cancelled = true; });
        expect(result).toBeNull();
        expect((await runSliced(advise(idle, BUILTIN.random), { cancelled: false })).status).toBe('found');
    });

    it('「試す」は、席を交互にして戦った勝ち負け', () => {
        const r = trial(idle, BUILTIN.random, 4);
        // 最初に負けた戦いは、そのシードと席を控える（画面で見られる）
        expect(Boolean(r.lost)).toBe(r.losses > 0);
        expect(trial(idle, BUILTIN.offense, 2).lost).toEqual({ seed: 1, side: 0 });
        expect(r.games).toBe(4);
        expect(r.wins + r.losses + r.draws).toBe(4);
    });
}, 60000); // 1回の勧めで約200戦を流すので、遅い機械でも切れないようにする

describe('2か所を組にしたヒント', () => {
    const small = { first: 4, parents: 2, budget: 8, keep: 2 };

    it('2つの直しを返し、確かめで勝ちが増える。同じ入力なら同じ勧め', () => {
        const foe = STAGES.find((s) => s.id === 'edge').tactic;
        const result = finish(advisePair(idle, foe, null, small));
        expect(result.status).toBe('found');
        expect(result.change.kind).toBe('pair');
        expect(result.change.changes).toHaveLength(2);
        expect(result.change.tactic).toEqual(result.change.changes[1].tactic);
        expect(result.after.wins).toBeGreaterThan(result.before.wins);
        expect(finish(advisePair(idle, foe, null, small))).toEqual(result);
    });

    it('片方がまったく働かない組は、働くほうの1か所だけを勧める', () => {
        // 相手が何も出さないので、組の「対空ミサイルで迎える行」は一度も働かない
        const result = finish(advisePair(idle, idle, null, small));
        expect(result.status).toBe('found');
        expect(result.change.changes).toBeUndefined();
        expect(result.change.detail).toBe('20%の確率で → 歩兵をランダムな高さに');
        expect(result.after.wins).toBe(HINT_SEEDS.check.length);
    });

    it('試す数は決めた数まで', () => {
        const steps = advisePair(idle, idle, null, small);
        let next = steps.next();
        while (!next.done) {
            expect(next.value.done).toBeLessThanOrEqual(next.value.total);
            next = steps.next();
        }
    });
});
