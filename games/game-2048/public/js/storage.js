/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   game-2048.save      ふつうのゲームの途中経過（シード・難しさ・操作の列・ヒントの数）
 *   game-2048.stats     記録（stats.js）
 *   game-2048.settings  選んでいる難しさ
 *   game-2048.sound     音の ON/OFF（music.js）
 */

const PREFIX = 'game-2048.';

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
