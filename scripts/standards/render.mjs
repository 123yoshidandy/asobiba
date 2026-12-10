// 達成状況の表（markdown）の出力
import { ITEMS, LEVELS, OK, NG, NA } from './rules.mjs';

// ---- 達成状況の表（_site/standards-status.md）の組み立て

const gapsOf = (evaluation, level) => ITEMS.filter((item) => item.level === level && evaluation.results[item.id] === NG).map((item) => item.id);
const countOf = (evaluations, id, value) => evaluations.filter((e) => e.results[id] === value).length;

export const renderStatus = (evaluations) => {
    const total = evaluations.length;
    const lines = [];
    const push = (...rows) => lines.push(...rows);
    const fullRequired = evaluations.filter((e) => gapsOf(e, '必須').length === 0 && e.errors.length === 0).length;

    push(
        '# 標準の達成状況',
        '',
        '`node scripts/standards.mjs` で作る表です（手で直さない）。項目の定義・判定の方法・宣言の書き方は docs/standards.md にあります。',
        '',
        `- ✓：満たしている／✗：満たしていない／n/a：当てはまらない（ゲームの package.json の宣言か、判定の条件で決まる）`,
        '- 判定はファイルの文字列を見るだけなので、誤ることがあります。誤りに気づいたら、判定（scripts/standards.mjs）か宣言を直します',
        '',
        '## 要約',
        '',
        `- ゲーム：${total} 本、項目：${ITEMS.length}（${LEVELS.map((level) => `${level} ${ITEMS.filter((i) => i.level === level).length}`).join('・')}）`,
        `- 必須をすべて満たすゲーム：${fullRequired} 本`,
        `- 必須の ✗：${evaluations.reduce((n, e) => n + gapsOf(e, '必須').length, 0)} 件／推奨の ✗：${evaluations.reduce((n, e) => n + gapsOf(e, '推奨').length, 0)} 件／ゲームによるの ✗：${evaluations.reduce((n, e) => n + gapsOf(e, 'ゲームによる').length, 0)} 件`
    );
    const declarationErrors = evaluations.flatMap((e) => e.errors.map((error) => `${e.game}: ${error}`));
    if (declarationErrors.length > 0) push(`- 宣言の誤り：${declarationErrors.length} 件（下の「宣言」の節）`);

    push('', '## 項目ごと', '', '段階の順、同じ段階では ✗ の多い順。✗ が半分を超える項目は、✗ でないゲームを書きます。', '',
        '| # | id | 項目 | 段階 | ✓ | ✗ | n/a | ✗ のゲーム |', '|--:|---|---|---|--:|--:|--:|---|');
    const numbered = ITEMS.map((item, index) => ({ item, number: index + 1 }));
    const ordered = [...numbered].sort((a, b) => LEVELS.indexOf(a.item.level) - LEVELS.indexOf(b.item.level)
        || countOf(evaluations, b.item.id, NG) - countOf(evaluations, a.item.id, NG) || a.number - b.number);
    for (const { item, number } of ordered) {
        const failing = evaluations.filter((e) => e.results[item.id] === NG).map((e) => e.game);
        const others = evaluations.filter((e) => e.results[item.id] !== NG).map((e) => e.game);
        const list = failing.length === 0 ? '—'
            : failing.length > total / 2 ? `次の ${others.length} 本以外すべて：${others.join(', ') || '—'}`
                : failing.join(', ');
        push(`| ${number} | ${item.id} | ${item.name} | ${item.level} | ${countOf(evaluations, item.id, OK)} | ${failing.length} | ${countOf(evaluations, item.id, NA)} | ${list} |`);
    }

    push('', '## ゲームごと', '', '必須の ✗ の多い順。✗ がないゲームは載せません。', '',
        '| ゲーム | 必須の ✗ | 推奨の ✗ | ゲームによるの ✗ |', '|---|---|---|---|');
    const ranked = evaluations
        .map((e) => ({ game: e.game, gaps: LEVELS.map((level) => gapsOf(e, level)) }))
        .filter(({ gaps }) => gaps.some((g) => g.length > 0))
        .sort((a, b) => b.gaps[0].length - a.gaps[0].length || b.gaps[1].length - a.gaps[1].length
            || (a.game < b.game ? -1 : 1));
    for (const { game, gaps } of ranked) {
        push(`| ${game} | ${gaps.map((g) => (g.length ? `${g.length}：${g.join('・')}` : '—')).join(' | ')} |`);
    }

    push('', '## 宣言', '', '各ゲームの package.json の `standards` に書いた、当てはまらない項目と理由。「判定」は、宣言がなかったときの判定です（✓ なら宣言はいらないかもしれない）。', '');
    const declared = evaluations.flatMap((e) => Object.entries(e.skip).map(([id, reason]) => ({ game: e.game, id, reason, detected: e.detected[id] })));
    if (declared.length === 0) push('（宣言はない）');
    else {
        push('| ゲーム | id | 理由 | 判定 |', '|---|---|---|:-:|');
        for (const d of declared) push(`| ${d.game} | ${d.id} | ${d.reason} | ${d.detected} |`);
    }
    const anyOrientation = evaluations.filter((e) => e.orientation === 'any').map((e) => e.game);
    if (anyOrientation.length > 0) push('', `縦横どちらでも遊べる（standards.orientation: "any"）：${anyOrientation.join(', ')}`);
    if (declarationErrors.length > 0) push('', '宣言の誤り：', '', ...declarationErrors.map((error) => `- ${error}`));

    push('', '## 全体の表', '', '列の番号は「項目ごと」の # と同じ。', '',
        `| ゲーム | ${numbered.map(({ number }) => number).join(' | ')} |`,
        `|---|${numbered.map(() => ':-:').join('|')}|`);
    for (const e of evaluations) push(`| ${e.game} | ${ITEMS.map((item) => e.results[item.id]).join(' | ')} |`);
    push('');
    return lines.join('\n');
};
