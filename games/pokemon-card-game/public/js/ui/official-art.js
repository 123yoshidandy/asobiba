/**
 * 公式サイト（pokemon-card.com）のカード画像へのリンクで、ポケモン・トレーナーズ・特殊エネルギーの絵を出す（基本エネルギーはタイプの記号のまま）
 * 画像はこのリポジトリに置かない。対応表（cards/official-art.js）にあるカードだけ、公式の URL を <img> で出し、
 * 読み込みに失敗したとき（オフライン・公式の画像が移った・消えた）は、後ろに敷いた自作の図柄（motifs.js）をそのまま見せる
 */

import { OFFICIAL_ART, OFFICIAL_ART_BASE } from '../cards/official-art.js';

// 対応表にあるカードの、公式の画像の URL。なければ null
export function officialArtUrl(card, table = OFFICIAL_ART, base = OFFICIAL_ART_BASE) {
    const path = table[card.id];
    return path ? base + path : null;
}

// 絵の枠の位置はカードの種類で違うので、切り出しを分ける（style.css の .official-art-trainer / -energy）
const kindClass = card => (card.kind === 'trainer' ? ' official-art-trainer' : card.kind === 'energy' ? ' official-art-energy' : '');

const escapeAttr = text => String(text).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// 自作の図柄（fallbackHtml）の上に、公式の画像を重ねる。対応表になければ図柄だけ
// 一覧に多く並ぶので、画面に近づくまで読まない（lazy）。リファラは送らない
export function withOfficialArt(card, fallbackHtml, table = OFFICIAL_ART, base = OFFICIAL_ART_BASE) {
    const url = officialArtUrl(card, table, base);
    if (!url) return fallbackHtml;
    return `${fallbackHtml}<img class="official-art${kindClass(card)}" src="${url}" alt="${escapeAttr(card.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false">`;
}

// 読み込みに失敗した公式の画像を外して、後ろの図柄に戻す（error は泡立たないので、捕まえる側で受ける）
export function dropFailedOfficialArt(event) {
    const img = event.target;
    if (img?.tagName === 'IMG' && img.classList.contains('official-art')) img.remove();
}

if (typeof document !== 'undefined') document.addEventListener('error', dropFailedOfficialArt, true);
