/**
 * カードの絵（カードショップのサイトの画像を読むだけ。画像は置かず、sw.js でもしまわない）
 * 番号と画像の対応と取得先は、ここだけに書く。読めた札だけ絵に切り替え、読めない札は文字の札のまま
 */

// 取得先。空にすると、どの画像も読まず、全部の札が文字の札に戻る（出典と止め方は README.md）
export const ART_BASE = 'https://card.yuyu-tei.jp/ua';
const FOLDERS = { small: '100_140', large: 'front' };

// カード番号の前の部分ごとの、弾の名前と、番号の末尾→画像の番号
const SETS = {
    'UA03ST/HTR-1-': {
        set: 'htr1',
        files: {
            '070': 10089, '072': 10092, '075': 10098, '079': 10105, '083': 10110, '085': 10113, '090': 10119, '097': 10132, '099': 10135,
            101: 10138, 102: 10140, 103: 10141, 104: 10142, 105: 10143, 106: 10145, 107: 10146, 108: 10147, 109: 10148
        }
    },
    'UA01ST/CGH-1-': {
        set: 'cgh1',
        files: {
            '001': 10002, '002': 10004, '005': 10009, '008': 10015, '011': 10019, '015': 10024, '029': 10043, '030': 10046, '033': 10052,
            101: 10138, 102: 10139, 103: 10141, 104: 10142, 105: 10143, 106: 10144, 107: 10146, 108: 10147, 109: 10148
        }
    }
};

// 画像の URL。対応がない札と、取得先が空のときは ''
export function artUrl(id, size = 'small', base = ART_BASE) {
    const [prefix, found] = Object.entries(SETS).find(([key]) => String(id).startsWith(key)) ?? [];
    const file = found?.files[String(id).slice(prefix.length)];
    return base && file ? `${base}/${FOLDERS[size]}/${found.set}/${file}.jpg` : '';
}

// URL → { image, ok, waiters }。読んだ画像を持っておくと、描き直しのたびに取り直さない
const loaded = new Map();

/** ids の札の画像を読む。読めるたびに onLoad(id) を呼ぶ。読めなかった画像は忘れて、次に呼ばれたら読み直す */
export function loadArt(ids, { size = 'small', base = ART_BASE, ImageClass = globalThis.Image, onLoad } = {}) {
    if (!ImageClass) return;
    for (const id of new Set(ids)) {
        const url = artUrl(id, size, base);
        if (!url) continue;
        let entry = loaded.get(url);
        if (entry?.ok) continue;
        if (entry) {
            if (onLoad) entry.waiters.push(() => onLoad(id));
            continue;
        }
        entry = { image: new ImageClass(), ok: false, waiters: onLoad ? [() => onLoad(id)] : [] };
        loaded.set(url, entry);
        entry.image.onload = () => {
            entry.ok = true;
            entry.waiters.splice(0).forEach((done) => done());
        };
        entry.image.onerror = () => loaded.delete(url);
        entry.image.src = url;
    }
}

// 読めた画像の URL（まだなら ''）。大きい絵がまだのときは、小さい絵を返す
export function readyArt(id, size = 'small') {
    const url = artUrl(id, size);
    if (loaded.get(url)?.ok) return url;
    return size === 'large' ? readyArt(id) : '';
}

const img = (url, cls) => `<img class="${cls}" src="${url}" alt="" decoding="sync" draggable="false">`;

// 場と手札の札の中の絵（読めていなければ ''）
export function artHtml(id) {
    const url = readyArt(id);
    return url ? `<span class="k-pic" aria-hidden="true">${img(url, 'k-art')}</span>` : '';
}

/** 大きく見せる所。element に大きい絵（まだなら小さい絵、どちらもなければ fallback）を出し、大きい絵が読めたら差し替える */
export function showLarge(element, id, label, fallback) {
    const paint = () => {
        const url = readyArt(id, 'large');
        element.innerHTML = url ? `<span class="art-large" role="img" aria-label="${label}">${img(url, '')}</span>` : fallback;
    };
    element.dataset.art = id;
    paint();
    loadArt([id], { size: 'large', onLoad: () => { if (element.dataset.art === id) paint(); } });
}
