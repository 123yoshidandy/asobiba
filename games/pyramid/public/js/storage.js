/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   pyramid.save      ふつうのゲームの途中経過（シード・めくり直しの回数・操作の列・経過時間）
 *   pyramid.daily     今日の問題の進み具合（daily.js）
 *   pyramid.stats     記録（stats.js）
 *   pyramid.settings  めくり直しの回数と「解ける配置だけ」
 *   pyramid.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'pyramid.';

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
