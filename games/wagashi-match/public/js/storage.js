/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   wagashi-match.save      ふつうのゲームの途中経過（シード・モード・操作の列・経過時間）
 *   wagashi-match.daily     今日の問題の進み具合（daily.js）
 *   wagashi-match.stats     記録（stats.js）
 *   wagashi-match.settings  モード
 *   wagashi-match.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'wagashi-match.';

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
