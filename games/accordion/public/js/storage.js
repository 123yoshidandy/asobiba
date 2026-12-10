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
