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
import { sameTactic } from './edit-state.js';

export const KEYS = { rulesets: 'thirdforce.rulesets', settings: 'thirdforce.settings', save: 'thirdforce.save', draft: 'thirdforce.draft', league: 'thirdforce.league' };
export const MAX_SAVED = 20;

export const store = {
    load(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    // 書けたら true。書けなくても例外は出さない（保存できなくても遊べる）
    save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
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

/**
 * 戦術の一覧を書く道は、ここ1か所。書く直前に保存先を読み直し、この窓がした変更だけを当てる（ほかの窓の分を消さない）
 * 返り値は { status: 'ok'（書けた）・'failed'（書けなかった。変更は list に残り、次に書くときに当て直す）・'full'（上限で足せない。何も変えない）, list, id }
 */
export function createRulesetStore() {
    let unsaved = []; // 書けなかった変更
    const read = () => unsaved.reduce((list, apply) => apply(list), loadRulesets());
    function write(apply, id) {
        const list = apply(read());
        const ok = store.save(KEYS.rulesets, list);
        unsaved = ok ? [] : [...unsaved, apply];
        return { status: ok ? 'ok' : 'failed', list, id };
    }
    const full = (id) => ({ status: 'full', list: read(), id });
    return {
        read,
        hasUnsaved: () => unsaved.length > 0,
        add(tactic, id = newId()) {
            if (read().length >= MAX_SAVED) return full(id);
            return write((list) => (list.length >= MAX_SAVED || list.some((r) => r.id === id) ? list : [...list, { id, tactic }]), id);
        },
        // id の戦術を書き換える（なければ足す）。base はこの窓が知っている書き換え前の中身。
        // ほかの窓が先に直していたら、その分は「（別）」の名前で後ろに残す（上限で残せなければ、この窓の分だけ）
        put(id, tactic, base = null) {
            const list = read();
            if (!list.some((r) => r.id === id)) return this.add(tactic, id);
            const copyId = newId();
            return write((now) => {
                const entry = now.find((r) => r.id === id);
                if (!entry) return now.length >= MAX_SAVED ? now : [...now, { id, tactic }];
                const next = now.map((r) => (r === entry ? { id, tactic } : r));
                const theirs = base && !sameTactic(entry.tactic, base) && !sameTactic(entry.tactic, tactic);
                if (!theirs || now.length >= MAX_SAVED || now.some((r) => r.id === copyId)) return next;
                return [...next, { id: copyId, tactic: { ...entry.tactic, name: `${entry.tactic.name.slice(0, 13)}（別）` } }];
            }, id);
        },
        remove: (id) => write((list) => list.filter((r) => r.id !== id), id)
    };
}

// タイトルの選択などの設定は、この窓が変えた項目だけを書く。返り値は、次に比べる控え（書けなければ前のまま）
export function saveSettingsChanges(now, before) {
    const changed = Object.fromEntries(Object.entries(now).filter(([key, value]) => before[key] !== value));
    if (Object.keys(changed).length === 0) return before;
    return store.save(KEYS.settings, { ...store.load(KEYS.settings), ...changed }) ? { ...now } : before;
}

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
