/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   golf-solitaire.save      ふつうのゲームの途中経過（シード・操作の列・経過時間）
 *   golf-solitaire.daily     今日の問題の進み具合（daily.js）
 *   golf-solitaire.stats     記録（stats.js）
 *   golf-solitaire.settings  「解ける配置だけ」
 *   golf-solitaire.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'golf-solitaire.';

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
