// 終局の画面の検査（scripts/end-check.mjs）の判定。ここは入力から答えを返すだけの関数だけを置く（テストは scripts/end-check.test.mjs）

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
 * 返り値は { cut, human }（human は players の並びの番号）。作れなければ { reason }
 */
export function chooseCut(commands, players) {
    if (!Array.isArray(players) || players.length < 2) return { reason: '席が1つで、CPU に任せる相手がいない' };
    if (commands.length === 0) return { reason: '操作の記録がない' };
    const last = players.map((player, index) => commands.map(seatOf).lastIndexOf(seatKey(player, index)));
    const usable = (index) => last[index] >= 0 && last[index] < commands.length - 1;
    const original = players.findIndex((p) => !p.isCPU);
    if (original >= 0 && usable(original) && commands.length - 1 - last[original] <= MAX_TAIL) return { cut: last[original] + 1, human: original };
    const best = players.map((_, index) => index).filter(usable).sort((a, b) => last[b] - last[a])[0];
    if (best === undefined) return { reason: '残りを CPU だけで打てる切り方がない' };
    return { cut: last[best] + 1, human: best };
}

// 画面の「続きから」で開く保存。saved は開始の直後の保存（席の設定などはそのまま）
export function buildSave(saved, commands, { cut, human }, level) {
    const data = withLevel(saved, level);
    data.commands = commands.slice(0, cut);
    data.players = data.players.map((p, index) => ({ ...p, isCPU: index !== human }));
    return data;
}

// 対局の進行役を持たないゲーム（1人用のパズルなど）の理由
export const staticSkipReason = ({ hasController, hasStart }) => {
    if (!hasController) return '1人用（対局の進行役と CPU がなく、終局まで自動で進められない）';
    if (!hasStart) return '開始のボタンがない（layoutCheck.start が null）';
    return null;
};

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
    if (skipped.length > 0) {
        const reasons = new Map();
        for (const r of skipped) reasons.set(r.reason, [...(reasons.get(r.reason) ?? []), r.game]);
        lines.push('', '### 対象外', '', '| 理由 | 数 | ゲーム |', '|---|---:|---|');
        for (const [reason, games] of [...reasons].sort((a, b) => b[1].length - a[1].length)) lines.push(`| ${cell(reason)} | ${games.length} | ${games.join(' ')} |`);
    }
    return lines.join('\n');
}
