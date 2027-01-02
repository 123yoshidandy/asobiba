import { describe, it, expect } from 'vitest';
import { sameTactic, findRef, resumedRef, isUntouched, needsSaveToFight, pendingDraft, SHARED_REF } from '../public/js/edit-state.js';
import { copyName } from '../public/js/edit-state.js';
import { emptyTactic } from '../public/js/rules.js';
import { BUILTIN_LIST, builtinTactic } from '../public/js/cpu-tactics.js';

const builtins = BUILTIN_LIST.map((l) => ({ id: `b:${l.id}`, tactic: builtinTactic(l.id) }));
const sample = builtinTactic('sample');
const copy = { ...sample, name: `${sample.name}の写し` };
const mine = { id: 't1', tactic: { ...sample, name: 'わたし' } };

describe('開いたときから変えていないか', () => {
    it('中身も名前も同じなら同じ。JSON を通しても同じ', () => {
        expect(sameTactic(sample, JSON.parse(JSON.stringify(sample)))).toBe(true);
        expect(sameTactic(sample, copy)).toBe(false);
        expect(sameTactic(sample, { ...sample, rules: sample.rules.slice(1) })).toBe(false);
        expect(sameTactic(sample, { rules: 'こわれ' })).toBe(false);
    });

    it('元の戦術を探す。今の選びを先に見る', () => {
        const twin = { id: 't2', tactic: mine.tactic };
        expect(findRef(mine.tactic, [mine, twin], builtins)).toBe('t1');
        expect(findRef(mine.tactic, [mine, twin], builtins, 't2')).toBe('t2');
        expect(findRef(sample, [mine], builtins)).toBe('b:sample');
        expect(findRef({ ...sample, name: 'ない' }, [mine], builtins)).toBe(null);
    });

    it('元があって変えていなければ、保存しない', () => {
        const editing = { ref: 'b:sample', opened: copy };
        expect(isUntouched(editing, structuredClone(copy), [])).toBe(true);
        expect(isUntouched(editing, { ...copy, name: 'ほか' }, [])).toBe(false);
        expect(isUntouched({ ref: 't1', opened: mine.tactic }, mine.tactic, [mine])).toBe(true);
        // 最少の行数の記録を開いただけのときも、保存しない
        expect(isUntouched({ ref: 'r:wave', opened: copy }, copy, [])).toBe(true);
    });

    it('共有された戦術の「中を見る」は、変えるまで保存せず、戦う前には保存する', () => {
        const shared = { ...sample, name: '受け取った' };
        expect(isUntouched({ ref: SHARED_REF, opened: shared }, structuredClone(shared), [mine])).toBe(true);
        expect(isUntouched({ ref: SHARED_REF, opened: shared }, { ...shared, name: '直した' }, [mine])).toBe(false);
        expect(needsSaveToFight(SHARED_REF)).toBe(true);
        expect(needsSaveToFight('r:wave')).toBe(true);
        expect(needsSaveToFight('b:sample')).toBe(false);
        expect(needsSaveToFight('t1')).toBe(false);
    });

    it('元が分からない・消えたときは、保存する', () => {
        expect(isUntouched({ ref: null, opened: sample }, sample, [mine])).toBe(false);
        expect(isUntouched({ ref: 't1', opened: mine.tactic }, mine.tactic, [])).toBe(false);
    });

    it('「続きから」の下書きは、保存してある中身か、組み込みの写しのままのときだけ元が分かる', () => {
        expect(resumedRef(mine.tactic, 't1', [mine], builtins)).toBe('t1');
        expect(resumedRef({ ...mine.tactic, name: '直した' }, 't1', [mine], builtins)).toBe(null);
        expect(resumedRef(copy, null, [mine], builtins)).toBe('b:sample');
        expect(resumedRef({ ...copy, rules: copy.rules.slice(1) }, null, [mine], builtins)).toBe(null);
    });
});

describe('閉じる前の下書きを、一覧に残すか', () => {
    const draft = (tactic, id = null, more = {}) => ({ kind: 'edit', id, draft: tactic, ...more });
    const changed = { ...sample, name: '直しかけ' };

    it('変えた書きかけは残す。元の戦術があれば、その id を返す', () => {
        expect(pendingDraft(draft(changed, 't1'), [mine], builtins)).toEqual({ id: 't1', tactic: changed });
        expect(pendingDraft(draft(changed, 'gone'), [mine], builtins)).toEqual({ id: null, tactic: changed });
        expect(pendingDraft(draft(changed), [], builtins).id).toBe(null);
    });

    it('一覧・組み込みと同じもの、写しのまま、見ただけの共有、新しい戦術のままは残さない', () => {
        expect(pendingDraft(draft(mine.tactic, 't1'), [mine], builtins)).toBe(null);
        expect(pendingDraft(draft(sample), [mine], builtins)).toBe(null);
        expect(pendingDraft(draft(copy), [mine], builtins)).toBe(null);
        expect(pendingDraft(draft(changed, null, { seen: true }), [mine], builtins)).toBe(null);
        expect(pendingDraft(draft(emptyTactic()), [mine], builtins)).toBe(null);
    });

    it('下書きがない・壊れているときは、何もしない', () => {
        expect(pendingDraft(null, [mine], builtins)).toBe(null);
        expect(pendingDraft({ kind: 'battle' }, [mine], builtins)).toBe(null);
        expect(pendingDraft(draft({ name: '壊れた', rules: 3 }), [mine], builtins)).toBe(null);
    });
});

describe('写しの名前', () => {
    it('16文字の長い名前でも、元の名前と同じにならない', () => {
        const name = 'あ'.repeat(16);
        expect(copyName(name)).toBe(`${'あ'.repeat(13)}の写し`);
        expect(copyName('攻め')).toBe('攻めの写し');
    });
});
