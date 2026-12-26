/**
 * 端末への保存（localStorage）。保存の名前の頭は thirdforce
 * - thirdforce.rulesets：名前を付けた戦術（最大 20）
 * - thirdforce.settings：タイトル画面の選択（自分の戦術・相手）
 * - thirdforce.save：続きから（対戦中の記録と tick）
 * - thirdforce.league：総当たりの顔ぶれ
 * - thirdforce.card：通信簿の前回の成績（card.js）
 * - thirdforce.streak：連破の最高の人数と、そのときの戦術（streak.js）
 * - thirdforce.draft：編集中の戦術の下書き（前の版は thirdforce.save に入れていた。起動時に移す）
 */

import { normalizeTactic } from './rules.js';

export const KEYS = { rulesets: 'thirdforce.rulesets', settings: 'thirdforce.settings', save: 'thirdforce.save', draft: 'thirdforce.draft', league: 'thirdforce.league' };
export const MAX_SAVED = 20;

export const store = {
    load(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても遊べる */ }
    },
    // 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
    saveResume(key, value) {
        try {
            const text = JSON.stringify(value);
            try {
                localStorage.setItem(key, text);
            } catch {
                if (store.load(key)?.kind === 'edit') return; // 移せていない前の版の下書きは残す
                localStorage.removeItem(key);
                localStorage.setItem(key, text);
            }
        } catch { /* 保存できなくても遊べる */ }
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch { /* 同上 */ }
    }
};

// 前の版が thirdforce.save に入れた編集の下書きを、下書きの保存先へ移す（対戦の続きはそのまま）
export function migrateSave() {
    const old = store.load(KEYS.save);
    if (old?.kind !== 'edit') return;
    if (!store.load(KEYS.draft)) store.save(KEYS.draft, old);
    if (store.load(KEYS.draft)) store.remove(KEYS.save); // 移せなかったときは、元を残す
}

// 「続きから」で開くもの。対戦の続きを先にする。どちらもなければ null
export function loadResume() {
    migrateSave();
    return store.load(KEYS.save) ?? store.load(KEYS.draft);
}

// 保存した戦術の一覧 [{ id, tactic }]。壊れたものは読み飛ばす
export function loadRulesets() {
    const list = store.load(KEYS.rulesets);
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
        try {
            if (typeof item?.id === 'string') out.push({ id: item.id, tactic: normalizeTactic(item.tactic) });
        } catch { /* 読めない戦術は捨てる */ }
    }
    return out.slice(0, MAX_SAVED);
}

export const saveRulesets = (list) => store.save(KEYS.rulesets, list.slice(0, MAX_SAVED));

export const newId = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

// 編集の下書き。どこから直しに来たか（勝ち抜きの相手・しばり・総当たり・連破・対 CPU の強さ・挑戦状の相手）も残し、「続きから」で同じ所に戻す
export function draftRecord({ id, draft, stage = null, bind = false, league = false, card = false, streak = false, share = null, back = null, level = null, seen = false }) {
    return {
        kind: 'edit', id, draft,
        ...(stage ? { stage, ...(bind ? { bind: true } : {}) } : {}),
        ...(share ? { from: 'share', foe: share, ...(back ? { back } : {}) } : card ? { from: 'card' } : streak ? { from: 'streak' } : league ? { from: 'league' } : {}),
        ...(level ? { level } : {}),
        ...(seen ? { seen: true } : {})
    };
}

// 下書きの「どこから」。項目のない前の下書きや、いなくなった id は、戦術の一覧から来たことにする
export function draftOrigin(save, isStage, isLevel) {
    const stage = isStage(save?.stage) ? save.stage : null;
    return { stage, bind: Boolean(stage) && save.bind === true, league: !stage && save?.from === 'league', level: isLevel(save?.level) ? save.level : null, ...(save?.seen === true ? { seen: true } : {}), ...(save?.from === 'card' ? { card: true } : {}), ...(save?.from === 'streak' ? { streak: true } : {}), ...(save?.from === 'share' && typeof save.foe === 'string' ? { share: save.foe, back: save.back } : {}) };
}
