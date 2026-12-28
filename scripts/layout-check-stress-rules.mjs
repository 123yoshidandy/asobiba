// 画面の検査の任意の指定（--turn・--text・--zoom）の、ブラウザを使わない部分：問題の洗い出し・元の画面との差・重さ・結果の表
// - 同じ画面を「元」と「変えたあと」で測り、増えた問題だけを出す（元からある崩れは、ふだんの layout-check が見る）
// - テストは layout-check-stress.test.mjs
import { overlaps } from './layout-check-rules.mjs';
import { overlapPairs } from './play-shots-rules.mjs';

export const WEIGHT_LABELS = { 3: '重', 2: '中', 1: '軽', 0: '参考' };
const BOARD_CHANGE = 0.1;   // 戻したあとの盤の大きさが、この割合より変われば拾う
const BOARD_SMALL = 120;    // 盤の短いほうの辺が、これより小さくなれば拾う（px）

export const variantLabel = ({ id, factor }) => (id === 'turn' ? '向きを変える' : id === 'text' ? `字だけ ${factor} 倍` : `画面の拡大 ${factor} 倍`);

// 数（時計・点数・寸法）が変わっても同じ問題とみなす
const plain = (text) => String(text).replace(/\d+(\.\d+)?/g, '#');
const problem = (weight, key, text) => ({ weight, key: plain(key), text });

// 1画面の問題の一覧。issues は evaluateTitle・evaluatePlay の結果、page は measureStress の結果
export function screenProblems(issues, page) {
    const found = [];
    for (const item of issues.filter((x) => x.level === 'fail')) {
        const heavy = ['load', 'start-failed', 'offscreen', 'covered', 'missing', 'console-error'].includes(item.kind) || item.message.includes('開始のボタン');
        found.push(problem(heavy ? 3 : 2, `${item.kind}:${item.message}`, item.message));
    }
    if (!page) return found;
    for (const c of page.controls) {
        if (!c.reachable) found.push(problem(3, `out:${c.label}`, `${c.label}が画面の外で届かない`));
        else if (c.covered) found.push(problem(3, `covered:${c.label}`, `${c.label}が ${c.covered} に覆われて押せない`));
    }
    const controls = page.controls;
    for (let a = 0; a < controls.length; a++) {
        for (let b = a + 1; b < controls.length; b++) {
            const p = controls[a];
            const q = controls[b];
            // shownRect は欄に切り取られたあとの箱（null は今は見えていない）
            const [r, s] = [p, q].map((c) => (c.shownRect === undefined ? c.rect : c.shownRect));
            if (p.related.includes(b) || !p.top || !q.top || !r || !s || !overlaps(r, s)) continue;
            found.push(problem(2, `overlap:${p.label}/${q.label}`, `${p.label}と${q.label}が重なる`));
        }
    }
    for (const t of page.clipped) found.push(problem(1, `clip:${t.label}`, `${t.label}の字が${t.ellipsis ? '省略される' : '切れる'}「${t.text}」`));
    for (const t of page.spilled) found.push(problem(1, `spill:${t.label}`, `${t.label}の字が枠からはみ出す「${t.text}」`));
    for (const { a, b } of overlapPairs(page.rects)) {
        const p = page.rects[a];
        const q = page.rects[b];
        if (p.shown && q.shown) found.push(problem(1, `text:${p.label}/${q.label}`, `字が重なる「${p.text}」と「${q.text}」`));
    }
    return found;
}

// 元（base）より増えた問題だけにする。同じ名前の要素が複数あるものは、数が増えた分を出す
export function newProblems(after, base) {
    const count = new Map();
    for (const p of base) count.set(p.key, (count.get(p.key) ?? 0) + 1);
    const found = new Map();
    for (const p of after) {
        const left = count.get(p.key) ?? 0;
        if (left > 0) count.set(p.key, left - 1);
        else if (!found.has(p.key)) found.set(p.key, p);
    }
    return [...found.values()];
}

// 盤の問題。before は元の画面の盤、after は変えたあと（back なら、戻したあと）。盤は { width, height, cut } か null
export function boardProblems(before, after, viewport, { back = false } = {}) {
    if (!before) return [];
    const size = (b) => `${Math.round(b.width)}×${Math.round(b.height)}`;
    if (!after || after.width < 1 || after.height < 1) return [problem(3, 'board:gone', `盤が消える（元は ${size(before)}）`)];
    const found = [];
    if (after.cut && !before.cut) found.push(problem(2, 'board:cut', `盤が左右にはみ出して見えない（${size(after)}）`));
    if (back) {
        const changed = ['width', 'height'].some((k) => Math.abs(after[k] - before[k]) > before[k] * BOARD_CHANGE);
        if (changed) found.push(problem(2, 'board:changed', `戻すと盤の大きさが元と違う（${size(before)} → ${size(after)}）`));
    } else {
        if (Math.min(after.width, after.height) < BOARD_SMALL && Math.min(before.width, before.height) >= BOARD_SMALL) found.push(problem(2, 'board:small', `盤が小さくなりすぎる（${size(after)}）`));
        if (after.height > viewport.height + 1 && before.height <= viewport.height) found.push(problem(1, 'board:tall', `盤が画面の高さに収まらない（${size(after)}）`));
    }
    return found;
}

// ゲームごとにまとめ、重い順に並べる。results は { game, variant, note, error, scenes: [{ scene, problems, shot }] }
export function rankGames(results) {
    const games = new Map();
    for (const r of results) {
        if (!games.has(r.game)) games.set(r.game, { game: r.game, items: [], shots: [], notes: new Set() });
        const entry = games.get(r.game);
        if (r.note) entry.notes.add(r.note);
        if (r.error) entry.items.push({ weight: 3, text: `${r.variant}：測れない（${r.error}）` });
        for (const scene of r.scenes) {
            entry.items.push(...scene.problems.map((p) => ({ weight: p.weight, text: `${r.variant}・${scene.scene}：${p.text}` })));
            if (scene.shot && scene.problems.some((p) => p.weight > 0)) entry.shots.push(scene.shot);
        }
    }
    const count = (entry, weight) => entry.items.filter((p) => p.weight === weight).length;
    return [...games.values()].map((entry) => {
        entry.items.sort((a, b) => b.weight - a.weight);
        return { ...entry, notes: [...entry.notes], weight: entry.items[0]?.weight ?? -1, counts: [3, 2, 1, 0].map((w) => count(entry, w)) };
    }).sort((a, b) => b.weight - a.weight || b.counts[0] - a.counts[0] || b.counts[1] - a.counts[1] || b.counts[2] - a.counts[2] || (a.game < b.game ? -1 : 1));
}

const SHOWN = 3;    // 1行に書く問題の数
const cell = (text) => String(text).replace(/\|/g, '／').replace(/\s+/g, ' ');

export function formatStress(results) {
    const games = rankGames(results);
    const of = (weight) => games.filter((g) => g.weight === weight);
    const lines = ['# 画面の検査（任意の指定）の結果', '',
        `${games.length} 本：重 ${of(3).length}・中 ${of(2).length}・軽 ${of(1).length}・参考のみ ${of(0).length}・増えた問題なし ${of(-1).length}`,
        '', '元の画面より増えた問題だけを数える。重＝押せない・開始や盤が見えない・エラー、中＝はみ出し・重なり・盤の大きさ、軽＝字の切れ・字の重なり、参考＝そのゲームが固定していない側の向き。画像は組ごとの成果物にある。', ''];
    const bad = games.filter((g) => g.weight > 0);
    if (bad.length > 0) {
        lines.push('| 重さ | ゲーム | 重/中/軽 | 内容（重い順） | 画像 |', '|---|---|---|---|---|');
        for (const g of bad) {
            const items = g.items.filter((p) => p.weight > 0);
            const text = `${items.slice(0, SHOWN).map((p) => p.text).join('、')}${items.length > SHOWN ? ` ほか${items.length - SHOWN}件` : ''}`;
            lines.push(`| ${WEIGHT_LABELS[g.weight]} | ${g.game} | ${g.counts.slice(0, 3).join('/')} | ${cell(text)} | ${g.shots.slice(0, 2).join(' ') || '-'} |`);
        }
        lines.push('');
    }
    const only = of(0);
    if (only.length > 0) lines.push(`参考のみ（${only.length} 本）：${only.map((g) => g.game).join(' ')}`, '');
    const noted = new Map();
    for (const g of games) for (const note of g.notes) noted.set(note, [...(noted.get(note) ?? []), g.game]);
    for (const [note, list] of noted) lines.push(`- ${note}（${list.length} 本）：${list.join(' ')}`);
    return lines.join('\n');
}
