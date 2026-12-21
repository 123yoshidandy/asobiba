/**
 * 「いちげき」「れんげき」「フュージョン」のポケモンを見分ける印を、Limitless TCG の日本のカードの検索（is:single-strike・is:rapid-strike・is:fusion-strike）から取り、
 * public/js/cards/strike-tags.js（版の番号の一覧）を作る。TCGdex のデータにはこの印がない
 *
 *   node tools/fetch-strike-tags.mjs
 *
 * 版の番号は TCGdex と同じ形（'S8b-092'）にそろえる。card-data.js が、カードの prints と突き合わせて card.strike（'single'・'rapid'・'fusion'）をつける
 * 1件ごとに少し待つ（検索は3回だけ）
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'js', 'cards', 'strike-tags.js');
const LABELS = { single: 'single-strike', rapid: 'rapid-strike', fusion: 'fusion-strike' };

const toPrintId = (set, number) => `${set === 'SVP' ? 'SV-P' : set}-${number.padStart(3, '0')}`;

async function fetchPrints(label) {
    const url = `https://limitlesstcg.com/cards?q=${encodeURIComponent(`is:${label} lang:jp`)}&show=all`;
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!response.ok) throw new Error(`${label}: ${response.status}`);
    const html = await response.text();
    const prints = [...html.matchAll(/href="\/cards\/jp\/([^/"]+)\/([^/"]+)"/g)].map(match => toPrintId(match[1], match[2]));
    return [...new Set(prints)].sort();
}

const result = {};
for (const [key, label] of Object.entries(LABELS)) {
    result[key] = await fetchPrints(label);
    console.log(`${label}：${result[key].length} 版`);
    await new Promise(resolve => setTimeout(resolve, 1000));
}

const lines = [
    '// tools/fetch-strike-tags.mjs が作るファイル。手で直さない',
    '// 「いちげき」「れんげき」「フュージョン」のカードの版の番号（Limitless TCG の検索 is:single-strike・is:rapid-strike・is:fusion-strike。TCGdex のデータにない印）',
    '',
    'export const STRIKE_PRINTS = {',
    ...Object.entries(result).map(([key, prints]) => `    ${key}: ${JSON.stringify(prints)},`),
    '};',
    ''
];
writeFileSync(OUT, lines.join('\n'));
console.log(`${OUT} を書き出しました`);
