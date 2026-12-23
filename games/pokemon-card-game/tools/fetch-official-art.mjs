/**
 * 公式サイト（pokemon-card.com）のカード検索の結果から、「うちのカード ID → 公式の画像の相対パス」の対応表を作る
 * 画像そのものは取らない。取るのは検索の結果（名前・画像のパス・カード ID）の一覧だけ
 *
 *   node tools/fetch-official-art.mjs            # 一覧を取り（保存ずみのページは取らない）、対応表を作る
 *   node tools/fetch-official-art.mjs --offline  # 取らずに、保存ずみの一覧から対応表だけ作る
 *
 * 公式サイトへの配慮：同時に1件、1件ごとに 600ms 以上待つ、結果は tools/data/official-art/ に保存して再実行では取り直さない、
 * User-Agent でこのサイトを名乗る。エクストラの範囲（レギュレーション BW）を新しい順に取り、うちのセットが続かなくなったところで止める
 *
 * 突き合わせ：公式のパック（画像のパスの 1 つ目のフォルダ）がうちのセット ID と同じで、名前が同じカードを、
 * セット内の並び（うちはカード番号順、公式はカード ID 順）の同名の何番目か、で対応づける。数が合わなければ最初の1枚にする
 * 再録を1種類にまとめたカードは、どの版でも一致すればよい。ただし絵は「標準のレアリティの版」を選ぶ（#180）：
 * 版ごとの rarity（TCGdex）を RARITY_RANK で並べ、一番ふつうの版（C → U → R → RR …）から試す。同じ順位なら、うちの ID の版・新しい版の順
 * 対象はポケモン・トレーナーズ・特殊エネルギー（#179）。基本エネルギーはタイプの記号のまま
 */

import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG } from '../public/js/cards/catalog.js';
import { rarityRank, UNKNOWN_RANK } from './official-art-rank.mjs';
import { STANDARD_MARKS, EXTRA_MARKS } from '../public/js/regulation.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SET_DIR = join(ROOT, 'tools', 'data', 'tcgdex-ja');
const CACHE_DIR = join(ROOT, 'tools', 'data', 'official-art');
const OUT = join(ROOT, 'public', 'js', 'cards', 'official-art.js');

const API = 'https://www.pokemon-card.com/card-search/resultAPI.php';
const REGULATION = 'BW'; // 公式の分け方で、エクストラ（スタンダードを含む）
const GAP_MS = 600;
const STOP_AFTER_EMPTY_PAGES = 15;
const USER_AGENT = 'asobiba-fanmade (https://github.com/123yoshidandy/asobiba; non-commercial; card list only, no images)';
const IMAGE_BASE = '/assets/images/card_images/large/';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const pageFile = n => join(CACHE_DIR, `page-${String(n).padStart(3, '0')}.json`);
const norm = s => String(s).normalize('NFKC').replace(/\s+/g, '');

async function loadOurs() {
    // 版の ID（M6-010）→ { set, name, order }（セット内で同名のカードの何番目か）
    const byPrint = new Map();
    const sets = [];
    for (const file of (await readdir(SET_DIR)).filter(f => f.endsWith('.json'))) sets.push(JSON.parse(await readFile(join(SET_DIR, file), 'utf8')));
    // TCGdex にない収録商品のカード（tools/data/official-cards.json）
    sets.push(...JSON.parse(await readFile(join(ROOT, 'tools', 'data', 'official-cards.json'), 'utf8')).sets);
    for (const set of sets) {
        const seen = new Map();
        const cards = [...set.cards].sort((a, b) => a.id.localeCompare(b.id));
        for (const card of cards) {
            const key = norm(card.name);
            const order = seen.get(key) ?? 0;
            seen.set(key, order + 1);
            byPrint.set(card.id, { set: set.id, name: key, order, rank: rarityRank(card.rarity) });
        }
    }
    return byPrint;
}

async function fetchPage(n) {
    const url = `${API}?keyword=&page=${n}&regulation_sidebar_form=${REGULATION}`;
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (!res.ok) throw new Error(`HTTP ${res.status} (page ${n})`);
    const json = await res.json();
    if (json.result !== 1) throw new Error(`API error (page ${n}): ${json.errMsg}`);
    const cards = json.cardList.map(c => ({
        id: c.cardID,
        path: c.cardThumbFile.replace(IMAGE_BASE, ''),
        name: c.cardNameAltText || c.cardNameViewText
    }));
    return { page: n, maxPage: json.maxPage, cards };
}

const packOf = path => path.split('/')[0];

async function crawl(ourSets) {
    await mkdir(CACHE_DIR, { recursive: true });
    let emptyRun = 0;
    let fetched = 0;
    for (let n = 1; ; n++) {
        let data;
        if (existsSync(pageFile(n))) {
            data = JSON.parse(await readFile(pageFile(n), 'utf8'));
        } else {
            if (fetched > 0) await sleep(GAP_MS);
            data = await fetchPage(n);
            await writeFile(pageFile(n), JSON.stringify(data));
            fetched++;
        }
        const known = data.cards.some(c => ourSets.has(packOf(c.path)));
        emptyRun = known ? 0 : emptyRun + 1;
        if (emptyRun >= STOP_AFTER_EMPTY_PAGES || n >= data.maxPage) break;
    }
    console.log(`公式の一覧を取った: ${fetched} ページ`);
}

async function loadOfficial() {
    const files = (await readdir(CACHE_DIR)).filter(f => /^page-\d+\.json$/.test(f)).sort();
    const byPackName = new Map(); // `${パック}\n${名前}` → カードID順の [{ id, path }]
    for (const file of files) {
        const data = JSON.parse(await readFile(join(CACHE_DIR, file), 'utf8'));
        for (const c of data.cards) {
            const key = `${packOf(c.path)}\n${norm(c.name)}`;
            if (!byPackName.has(key)) byPackName.set(key, []);
            byPackName.get(key).push({ id: Number(c.id), path: c.path });
        }
    }
    for (const list of byPackName.values()) list.sort((a, b) => a.id - b.id);
    return byPackName;
}

function matchAll(ours, official) {
    const table = {};
    const stats = {};
    const bump = (group, ok) => {
        stats[group] ??= { total: 0, hit: 0 };
        stats[group].total++;
        if (ok) stats[group].hit++;
    };
    for (const card of CATALOG) {
        if (card.kind === 'energy' && card.basic) continue; // 基本エネルギーはタイプの記号のまま
        const group = STANDARD_MARKS.includes(card.regulation) ? 'standard' : EXTRA_MARKS.includes(card.regulation) ? 'extra' : 'other';
        const prints = [card.id, ...(card.prints ?? []).filter(p => p !== card.id)]
            .map((print, index) => ({ print, index, rank: ours.get(print)?.rank ?? UNKNOWN_RANK }))
            .sort((a, b) => a.rank - b.rank || a.index - b.index)
            .map(x => x.print);
        let found = null;
        for (const print of prints) {
            const o = ours.get(print);
            if (!o) continue;
            const list = official.get(`${o.set}\n${o.name}`);
            if (list?.length) {
                found = (list[o.order] ?? list[0]).path;
                break;
            }
        }
        if (found) table[card.id] = found;
        bump(group, !!found);
        bump(`${group}:${card.regulation}`, !!found);
    }
    return { table, stats };
}

function render(table) {
    const ids = Object.keys(table);
    const lines = ids.map(id => `    ${JSON.stringify(id)}: ${JSON.stringify(table[id])}`);
    return `// tools/fetch-official-art.mjs が作るファイル。手で直さない
// カードの絵は、公式サイト（pokemon-card.com）の画像へのリンクで表示する。画像そのものはこのリポジトリに置かない
// カード ID → 画像の相対パス（頭に OFFICIAL_ART_BASE を付ける）

export const OFFICIAL_ART_BASE = 'https://www.pokemon-card.com${IMAGE_BASE}';

export const OFFICIAL_ART = {
${lines.join(',\n')}
};
`;
}

const offline = process.argv.includes('--offline');
const ours = await loadOurs();
const ourSets = new Set([...ours.values()].map(o => o.set));
if (!offline) await crawl(ourSets);
const official = await loadOfficial();
const { table, stats } = matchAll(ours, official);
await writeFile(OUT, render(table));
for (const [group, s] of Object.entries(stats).sort()) {
    console.log(`${group.padEnd(12)} ${s.hit}/${s.total} (${((100 * s.hit) / s.total).toFixed(1)}%)`);
}
console.log(`対応表: ${Object.keys(table).length} 枚 → ${OUT}`);
