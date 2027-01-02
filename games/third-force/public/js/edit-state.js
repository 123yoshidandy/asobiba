/**
 * エディタで「開いたときから変えていないか」の判定（DOM は使わない）
 * 変えていなければ、出るときに保存しない（組み込みを開いて出るだけで写しが増えないように）
 * ref は、開いた元の戦術（自分の戦術の id か、組み込みの 'b:…'、最少の行数の記録の 'r:…'、共有された戦術で一覧にないものの SHARED_REF）。分からなければ null で、今までどおり保存する
 */

import { normalizeTactic, emptyTactic } from './rules.js';

// 共有された戦術の「中を見る」で開いた、どの一覧にもない元
export const SHARED_REF = 's:';

// 写しの名前。長い名前は元のほうを詰め、元と同じ名前にならないようにする（名前は16文字まで）
export const copyName = (name) => `${name.slice(0, 13)}の写し`;

// 元が一覧にないので、戦う前には保存が要る（記録と、共有された戦術）
export const needsSaveToFight = (ref) => /^[rs]:/.test(ref ?? '');

// 中身も名前も同じか。形がおかしければ、違う扱い
export function sameTactic(a, b) {
    try {
        return JSON.stringify(normalizeTactic(a)) === JSON.stringify(normalizeTactic(b));
    } catch {
        return false;
    }
}

// 同じ戦術の持ち主。rulesets は [{ id, tactic }]、builtins も同じ形（id は 'b:…'）。prefer（今の選び）を先に見る
export function findRef(tactic, rulesets, builtins, prefer = null) {
    const list = [...rulesets, ...builtins];
    const hit = list.find((e) => e.id === prefer && sameTactic(e.tactic, tactic)) ?? list.find((e) => sameTactic(e.tactic, tactic));
    return hit?.id ?? null;
}

// 「続きから」で開いた下書きの元。保存してある戦術と同じか、組み込み・記録の写しのままのときだけ分かる
export function resumedRef(draft, id, rulesets, builtins) {
    const own = rulesets.find((r) => r.id === id);
    if (own) return sameTactic(own.tactic, draft) ? own.id : null;
    return builtins.find((b) => sameTactic({ ...b.tactic, name: copyName(b.tactic.name) }, draft))?.id ?? null;
}

// 閉じる前の下書きのうち、別の戦術を開く前に一覧へ残すもの { id（書き換える自分の戦術。新しく足すなら null）, tactic }
// 残さなくてよい（一覧・組み込み・記録と同じ、その写しのまま、直し始めた中身のまま、見ただけの共有、新しい戦術のまま）・読めないときは null
// 下書きに直し始めた中身（base）があれば、それも返す
export function pendingDraft(save, rulesets, builtins) {
    if (save?.kind !== 'edit' || save.seen === true) return null;
    let tactic;
    try {
        tactic = normalizeTactic(save.draft);
    } catch {
        return null;
    }
    const id = rulesets.some((r) => r.id === save.id) ? save.id : null;
    if (findRef(tactic, rulesets, builtins) || (!id && resumedRef(tactic, null, rulesets, builtins)) || sameTactic(tactic, emptyTactic()) || (save.base && sameTactic(tactic, save.base))) return null;
    return { id, tactic, ...(id && save.base ? { base: save.base } : {}) };
}

// 保存せずに出てよいか。editing は { ref, opened }
export function isUntouched(editing, draft, rulesets) {
    const ref = editing?.ref;
    if (!ref || !(/^[brs]:/.test(ref) || rulesets.some((r) => r.id === ref))) return false;
    return sameTactic(editing.opened, draft);
}
