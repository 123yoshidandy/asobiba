/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   accordion.save      途中経過（ディール番号・成績の id・操作の列・経過時間・ヒントの回数）
 *   accordion.stats     記録（stats.js）
 *   accordion.settings  「解ける配置だけ」と「動かせる札を光らせる」
 *   accordion.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'accordion.';

export function load(name) {
    try {
        const text = localStorage.getItem(PREFIX + name);
        return text ? JSON.parse(text) : null;
    } catch {
        return null;
    }
}

export function save(name, value) {
    try {
        if (value === null || value === undefined) localStorage.removeItem(PREFIX + name);
        else localStorage.setItem(PREFIX + name, JSON.stringify(value));
    } catch {
        // 保存できなくても遊べる
    }
}

// 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
export function saveResume(name, value) {
    if (value === null || value === undefined) return save(name, null);
    try {
        const text = JSON.stringify(value);
        try {
            localStorage.setItem(PREFIX + name, text);
        } catch {
            localStorage.removeItem(PREFIX + name);
            localStorage.setItem(PREFIX + name, text);
        }
    } catch {
        // 保存できなくても遊べる
    }
}
