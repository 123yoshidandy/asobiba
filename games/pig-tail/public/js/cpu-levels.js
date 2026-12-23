// packages/cpu-level 1.1.0 からコピーしたファイル。ここでは直さず、packages/cpu-level で直してから同期する
/**
 * CPU の強さの id と、古い id の読み替え（normalizeLevel）。
 * 強さは easy / normal / strong の3つ。保存・部屋の設定・画面の選択から読んだ値は、normalizeLevel を通して3つのどれかにそろえる。
 * 知らない値（未定義・null・数値・別の型を含む）は normal。ゲームごとの違い（旧い id の読み替え表・3つ以外の id）は、createNormalizeLevel に渡す。
 */

export const CPU_LEVELS = ['easy', 'normal', 'strong'];

// 画面に出す強さの名前
export const CPU_LEVEL_LABELS = Object.freeze({ easy: 'やさしい', normal: 'ふつう', strong: 'つよい' });

/**
 * オンラインのロビー（NetplayLobby の settings）に並べる「CPU の強さ」の欄
 *   key      部屋の設定の名前（サーバーの levelSettings の key と同じにする）
 *   label    欄の見出し
 *   labels   強さの id → 画面の名前（ゲーム固有の強さの名前を使うとき）
 *   extraIds 3つのほかに並べる id（labels に名前を書く）
 */
export function cpuLevelSetting({ key = 'level', label = 'CPU の強さ', labels = CPU_LEVEL_LABELS, extraIds = [] } = {}) {
    return { key, label, options: [...CPU_LEVELS, ...extraIds].map((value) => ({ value, label: labels[value] ?? CPU_LEVEL_LABELS[value] })) };
}

// 多くのゲームが使う、旧い id の読み替え表（hard・expert・master → strong、practice・novice・見習い → easy）
export const STANDARD_ALIASES = Object.freeze({
    hard: 'strong',
    expert: 'strong',
    master: 'strong',
    practice: 'easy',
    novice: 'easy',
    '見習い': 'easy'
});

/**
 * normalizeLevel(id) を作る。
 *   aliases   旧い id → 今の id の表（既定は STANDARD_ALIASES）。今の id（CPU_LEVELS と extraIds）に読み替えるものだけを書く
 *   extraIds  3つのほかに、そのまま通す id（ゲーム固有の強さ。例: 'greedy'）
 * 読み替えの順は、今の id → 読み替え表 → normal。Object.prototype の名前（toString など）も normal になる。
 */
export function createNormalizeLevel({ aliases = STANDARD_ALIASES, extraIds = [] } = {}) {
    const known = new Set([...CPU_LEVELS, ...extraIds]);
    const table = new Map(Object.entries(aliases));
    for (const [from, to] of table) {
        if (!known.has(to)) throw new Error(`読み替え先が知らない id です: ${from} -> ${to}`);
    }
    return function normalizeLevel(id) {
        if (known.has(id)) return id;
        return table.get(id) ?? 'normal';
    };
}

// CPU の手番が進まないまま、この回数続いたら、次を予約しない
export const STALL_LIMIT = 3;
export const STALL_MESSAGE = 'CPU が進めなくなりました。「ホームに戻る」を押して、始め直してください';

/**
 * CPU が同じ局面で進まないのを数える。局面は「game の物」と「記録の長さ」で見分けるので、
 * 人が操作した・待った・新しいゲームや「続きから」で始め直したときは、ひとりでに数え直す。
 *   record(game, before)  CPU に1手打たせたあとに呼ぶ（before は打たせる前の game.commands.length）。
 *                         進まないのが limit 回目になった、その1回だけ true（知らせを出す）
 *   stopped(game)         次の手を予約してはいけないなら true
 */
export function createStallGuard(limit = STALL_LIMIT) {
    let last = null;
    let at = -1;
    let count = 0;
    return {
        record(game, before) {
            const length = game.commands.length;
            if (length !== before) {
                count = 0;
                return false;
            }
            count = last === game && at === length ? count + 1 : 1;
            last = game;
            at = length;
            return count === limit;
        },
        stopped(game) {
            return count >= limit && last === game && at === game.commands.length;
        }
    };
}
