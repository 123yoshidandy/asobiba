// 対局の途中と終局の画面を撮る（scripts/play-shots.mjs）の、ブラウザを使わない部分。テストは scripts/play-shots.test.mjs
import { seatOf } from './end-check-rules.mjs';

export const RATIOS = [0.5, 0.9];

// 引数を読む。ゲーム名は games にあるものだけを受け付ける
export function parseShotArgs(argv, games) {
    const options = { games: [], out: null, site: null };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--out' || arg === '--site') {
            const value = argv[++i];
            if (value === undefined) throw new Error(`${arg} の値がありません`);
            options[arg.slice(2)] = value;
        } else if (arg.startsWith('--')) {
            throw new Error(`知らない引数です: ${arg}`);
        } else {
            const name = arg.replace(/^games\//, '').replace(/\/$/, '');
            if (!games.includes(name)) throw new Error(`ゲームがありません: ${name}`);
            if (!options.games.includes(name)) options.games.push(name);
        }
    }
    if (options.games.length === 0) throw new Error('ゲーム名を1つ以上指定してください');
    return options;
}

/**
 * 記録を ratio のあたりで切り、次が人の番になる切り方を決める。返り値は end-check-rules の buildSave に渡す { cut, human }。
 * 番の切れ目を選び、もとの人の席の番が近くにあれば、それを使う。決められなければ { reason }
 */
export function chooseStop(commands, players, ratio) {
    if (!Array.isArray(players) || players.length < 2) return { reason: '席が1つで、CPU に任せる相手がいない' };
    if (commands.length < 2) return { reason: '操作の記録が短すぎる' };
    const keys = players.map((player, index) => player?.id ?? index);
    const target = Math.min(commands.length - 1, Math.max(1, Math.round(commands.length * ratio)));
    const all = [];
    for (let cut = 1; cut < commands.length; cut++) {
        const human = keys.indexOf(seatOf(commands[cut]));
        if (human >= 0) all.push({ cut, human, start: seatOf(commands[cut - 1]) !== seatOf(commands[cut]) });
    }
    const nearest = (list) => [...list].sort((a, b) => Math.abs(a.cut - target) - Math.abs(b.cut - target))[0];
    const starts = all.filter((c) => c.start);
    const original = players.findIndex((p) => !p.isCPU);
    const window = Math.max(3, Math.round(commands.length * 0.1));
    const found = nearest(starts.filter((c) => c.human === original && Math.abs(c.cut - target) <= window)) ?? nearest(starts) ?? nearest(all);
    return found ? { cut: found.cut, human: found.human } : { reason: '操作の記録に席がない' };
}

// ページで測った値（play-shots.mjs の measureScreen）を、問題の文の並びにする
export function describeProblems({ scrollWidth, buttons, texts }, viewport) {
    const problems = [];
    if (scrollWidth > viewport.width + 1) problems.push(`横にはみ出す（幅 ${scrollWidth}px）`);
    const list = (items) => `${items.slice(0, 5).join('、')}${items.length > 5 ? ` ほか${items.length - 5}件` : ''}`;
    const side = buttons.filter((b) => b.axis === 'x').map((b) => b.label);
    const below = buttons.filter((b) => b.axis === 'y').map((b) => b.label);
    if (side.length > 0) problems.push(`ボタンが左右の外：${list(side)}`);
    if (below.length > 0) problems.push(`ボタンが上下の外：${list(below)}`);
    if (texts.length > 0) problems.push(`文字が重なる：${list(texts.map(([a, b]) => `「${a}」と「${b}」`))}`);
    return problems;
}

// 結果の表。rows は { game, scene, image, problems: [文], note }
export function formatShots(rows) {
    const cell = (text) => String(text).replaceAll('|', '／').replace(/\s+/g, ' ');
    return ['## 対局の途中と終局の画面', '', '| ゲーム | 場面 | 画像 | 問題 | 備考 |', '|---|---|---|---|---|',
        ...rows.map((r) => `| ${[r.game, r.scene, r.image || '-', r.problems?.join(' / ') || '-', r.note || '-'].map(cell).join(' | ')} |`)].join('\n');
}
