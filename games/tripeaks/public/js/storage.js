/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   tripeaks.save      ふつうのゲームの途中経過（シード・操作の列・経過時間）
 *   tripeaks.daily     今日の問題の進み具合（daily.js）
 *   tripeaks.stats     記録（stats.js）
 *   tripeaks.settings  「解ける配置だけ」
 *   tripeaks.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'tripeaks.';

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
