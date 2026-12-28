// 終局の画面の検査（scripts/end-check.mjs）の判定。ここは入力から答えを返すだけの関数だけを置く（テストは scripts/end-check.test.mjs）

import { evaluateTitle, verticalOverflow } from './layout-check-rules.mjs';

// 開始の直後の localStorage の中から、「続きから」の保存（commands の配列を持つもの）を選ぶ。entries は [キー, 文字列] の並び
export function findSave(entries) {
    for (const [key, raw] of entries) {
        if (key.endsWith('.broken')) continue;
        let data;
        try {
            data = JSON.parse(raw);
        } catch {
            continue;
        }
        if (data && typeof data === 'object' && Array.isArray(data.commands)) return { key, data };
    }
    return null;
}

export const seatOf = (command) => command?.playerId ?? command?.seat ?? command?.player ?? null;

// 保存の players の、seat の番号（commands の playerId は、id か並びの番号）
const seatKey = (player, index) => player?.id ?? index;

const LEVEL_NAMES = ['easy', 'normal', 'strong'];
const relevel = (value, level) => (LEVEL_NAMES.includes(value) ? level : value);

// CPU の強さを揃える（手元と画面で同じ手を打たせる。やさしいは速い）
export function withLevel(saved, level) {
    const data = structuredClone(saved);
    if ('level' in data) data.level = relevel(data.level, level);
    if (data.options && 'level' in data.options) data.options.level = relevel(data.options.level, level);
    if (Array.isArray(data.players)) data.players = data.players.map((p) => (p && 'cpuLevel' in p ? { ...p, cpuLevel: relevel(p.cpuLevel, level) } : p));
    return data;
}

// これより長い残りは、画面で CPU が打ち終わるのに時間がかかるので、人の席を替えて短くする
export const MAX_TAIL = 30;

/**
 * 画面で開く保存を作るための、切る場所と人の席を決める。
 * 人の席の最後の操作の直後で切ると、残りは CPU の操作だけになり、「続きから」で開くだけで終局まで進む。
 * もとの人の席が最後の手を打った（残りがない）か、残りが長いときは、人の席を、最後の手の人のほかで、いちばん遅くまで打った席に替える。
 * shortest：残りがいちばん短くなる席にする（画面の CPU が手元と違う手を打って、人の番で止まったあとの切り直しに使う）。
 * 返り値は { cut, human }（human は players の並びの番号）。作れなければ { reason }
 */
export function chooseCut(commands, players, { shortest = false } = {}) {
    if (!Array.isArray(players) || players.length < 2) return { reason: '席が1つで、CPU に任せる相手がいない' };
    if (commands.length === 0) return { reason: '操作の記録がない' };
    const last = players.map((player, index) => commands.map(seatOf).lastIndexOf(seatKey(player, index)));
    const usable = (index) => last[index] >= 0 && last[index] < commands.length - 1;
    const original = players.findIndex((p) => !p.isCPU);
    if (!shortest && original >= 0 && usable(original) && commands.length - 1 - last[original] <= MAX_TAIL) return { cut: last[original] + 1, human: original };
    const best = players.map((_, index) => index).filter(usable).sort((a, b) => last[b] - last[a])[0];
    if (best === undefined) return { reason: '残りを CPU だけで打てる切り方がない' };
    return { cut: last[best] + 1, human: best };
}

// 進行役が、画面の自分を席0に固定しているゲーム。人の席をほかへ替えても、画面は席0の名前を自分として出す
export const FIXED_SEAT = ['pokemon-battle', 'pokemon-card-game'];

// 画面の「続きから」で開く保存。saved は開始の直後の保存（席の設定などはそのまま）
export function buildSave(saved, commands, { cut, human }, level, game = '') {
    const data = withLevel(saved, level);
    data.commands = commands.slice(0, cut);
    // 人の席を替えたら、名前も入れ替える（「あなた」の席に CPU の名前が残ると、画像を見る人が取り違える）。
    // 画面の自分が席0に固定のゲームは、入れ替えると自分の側が「CPU」になるので、そのままにする
    const original = data.players.findIndex((p) => !p.isCPU);
    const nameFrom = (index) => (original < 0 || FIXED_SEAT.includes(game) ? index : index === human ? original : index === original ? human : index);
    data.players = data.players.map((p, index, all) => ({ ...p, ...('name' in p ? { name: all[nameFrom(index)].name } : {}), isCPU: index !== human }));
    // 協力ゲームの「全員を操作」のままだと、CPU の席も人の操作を待ち、画面が進まない
    if (data.mode === 'all') data.mode = 'team';
    return data;
}

/**
 * 1人用のパズル（packages/puzzle-kit）の、終わりの1手前の保存。setup は開始の直後の保存のもの、inputs は解き終わるまでの入力の並び。
 * 返り値は { data（画面の「続きから」で開く保存）, input（画面で最後に入れる入力） }。入力がなければ { reason }
 */
export function buildSoloSave(setup, inputs) {
    if (inputs.length === 0) return { reason: '解き終わるまでの入力がない' };
    const commands = inputs.slice(0, -1).map((input, t) => ({ type: 'input', t, input }));
    return { data: { setup, commands, t: commands.length }, input: inputs.at(-1) };
}

// 画面に、終わりの近くまで進める口（window.__app の debugSolve(leave)・debugFill(leave)。leave は残す手数）を持つか。source は js の中身
export const hasFinishHook = (source) => /\bui\.debug(?:Solve|Fill)\s*=/.test(source);

// 対局の進行役を持たないゲーム（1人用のパズルなど）の理由
export const staticSkipReason = ({ hasController, hasSolo = false, hasStart }) => {
    if (!hasController && !hasSolo) return '1人用（対局の進行役と CPU がなく、終局まで自動で進められない）';
    if (!hasStart) return '開始のボタンがない（layoutCheck.start が null）';
    return null;
};

// 保存があるときのタイトルを見る大きさ：ゲームの向きのスマホと、一番小さいスマホ（Safari のバーが出た状態）
export const titleSizes = (orientation) => (orientation === 'landscape'
    ? [{ width: 844, height: 390 }, { width: 667, height: 375 }]
    : [{ width: 390, height: 664 }, { width: 375, height: 548 }]);

/**
 * 保存があるときのタイトルの判定。pairs は大きさごとの { saved, plain }（layout-check の snapshot。保存ありと、保存がないとき）。
 * 横のはみ出し、「続きから」と開始のボタンが見えて届き、覆われず重ならないこと（layout-check の evaluateTitle）。
 * 縦のスクロールは、保存がないときに出ないのに、保存があると出るものだけを数える
 */
export function judgeTitle(pairs) {
    const problems = [];
    for (const { saved, plain } of pairs) {
        const size = `${saved.viewport.width}×${saved.viewport.height}`;
        const found = evaluateTitle(saved, { roles: ['resume', 'start'] }).filter((item) => item.level === 'fail');
        problems.push(...found.map((item) => `${size} ${item.message}`));
        if (verticalOverflow(saved) && !verticalOverflow(plain)) problems.push(`${size} 保存があると縦にはみ出す（${saved.scroll.height}px）`);
    }
    return problems.length > 0 ? { status: 'fail', reason: problems.join(' / ') } : { status: 'ok', reason: '' };
}

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// 保存ありのタイトルの画像を並べた HTML。NG を先に出す。rows は { game, status, reason, src }
export function titleSheet(rows) {
    const sorted = [...rows].sort((a, b) => (b.status === 'fail') - (a.status === 'fail') || a.game.localeCompare(b.game));
    const figures = sorted.map((r) => `<figure class="${r.status}" title="${escapeHtml(r.reason)}"><img src="${escapeHtml(r.src)}" loading="lazy" alt=""><figcaption>${escapeHtml(r.game)}${r.status === 'fail' ? `：${escapeHtml(r.reason)}` : ''}</figcaption></figure>`);
    return `<!doctype html>
<html lang="ja"><meta charset="utf-8"><title>保存ありのタイトル</title>
<style>body{margin:8px;background:#888;font:12px sans-serif}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;align-items:start}figure{margin:0;padding:4px;background:#fff}figure.fail{outline:4px solid #d00}img{width:100%;display:block}figcaption{overflow-wrap:anywhere}</style>
<main>
${figures.join('\n')}
</main></html>
`;
}

// 対象外を理由ごとにまとめた表
function skipTable(rows, cell) {
    const reasons = new Map();
    for (const r of rows) reasons.set(r.reason, [...(reasons.get(r.reason) ?? []), r.game]);
    return ['| 理由 | 数 | ゲーム |', '|---|---:|---|', ...[...reasons].sort((a, b) => b[1].length - a[1].length).map(([reason, games]) => `| ${cell(reason)} | ${games.length} | ${games.join(' ')} |`)];
}

function titleSection(rows, { cell, table }) {
    const s = summarize(rows);
    const lines = ['## 保存ありのタイトル画面', '', `${s.total} 本：OK ${s.ok}・NG ${s.fail}・対象外 ${s.skip}`];
    const failed = rows.filter((r) => r.status === 'fail');
    if (failed.length > 0) lines.push('', '### NG', '', ...table(failed));
    const skipped = rows.filter((r) => r.status === 'skip');
    if (skipped.length > 0) lines.push('', '### 対象外', '', ...skipTable(skipped, cell));
    return lines;
}

// 画面で見たことから結果を決める。observed：{ over, resultShown, errors: [文] }
export function judge({ over, resultShown, errors }) {
    const problems = [...errors];
    if (over && !resultShown) problems.push('終局したのに、結果の窓も表示も見えない');
    if (problems.length > 0) return { status: 'fail', reason: problems.join(' / ') };
    if (!over) return { status: 'skip', reason: '画面で終局まで進まなかった' };
    return { status: 'ok', reason: '' };
}

export function summarize(results) {
    const count = (status) => results.filter((r) => r.status === status).length;
    return { total: results.length, ok: count('ok'), fail: count('fail'), skip: count('skip') };
}

export function formatMarkdown(results) {
    const s = summarize(results);
    const sorted = [...results].sort((a, b) => a.game.localeCompare(b.game));
    const cell = (text) => String(text).replaceAll('|', '／').replace(/\s+/g, ' ').slice(0, 200);
    const table = (rows) => ['| ゲーム | 内容 |', '|---|---|', ...rows.map((r) => `| ${r.game} | ${cell(r.reason)} |`)];
    const lines = ['## 終局の画面の検査', '', `${s.total} 本：OK ${s.ok}・NG ${s.fail}・対象外 ${s.skip}`];
    const failed = sorted.filter((r) => r.status === 'fail');
    if (failed.length > 0) lines.push('', '### NG', '', ...table(failed));
    const skipped = sorted.filter((r) => r.status === 'skip');
    if (skipped.length > 0) lines.push('', '### 対象外', '', ...skipTable(skipped, cell));
    const titles = sorted.filter((r) => r.title);
    if (titles.length > 0) lines.push('', ...titleSection(titles.map((r) => ({ game: r.game, ...r.title })), { cell, table }));
    return lines.join('\n');
}
