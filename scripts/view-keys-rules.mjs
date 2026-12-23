// 画面が読むビューの項目の検査（scripts/view-keys.mjs）の、判定の部分。テストは scripts/view-keys.test.mjs

// 自分の席を表す項目。取り違えると、勝敗や手番の表示が黙って逆になるので、失敗にする
export const SELF_KEYS = ['you', 'seat', 'viewer', 'viewerSeat', 'viewerId', 'mySeat', 'youId'];

const READ = /(?<![\w$.\-/])(?:this\.)?(?:view|this\.lastView|lastView)\.([A-Za-z_]\w*)/g;

// view という名の DOM の要素の読み方
const DOM_KEYS = new Set(['dataset', 'classList', 'style', 'hidden', 'innerHTML', 'textContent']);

// コメントを空白にする（行の番号はずらさない）
const strip = (source) => source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');

/**
 * 画面の js が読む view.X の一覧 { key, line, text }。
 * 古い版に備えた読み方（view.X ?? …・view.X?.…・view.X || …）、あるかの確かめ（=== undefined）、書き込み、メソッドの呼び出しは除く
 */
export function viewReads(source) {
    const reads = [];
    strip(source).split('\n').forEach((text, index) => {
        // 同じ行で読んでいる自分の席の項目（[view.you, view.seat] のように両方を見る書き方は、片方があればよい）
        const peers = [...text.matchAll(READ)].map((m) => m[1]).filter((key) => SELF_KEYS.includes(key));
        for (const match of text.matchAll(READ)) {
            const after = text.slice(match.index + match[0].length);
            if (/^\s*(\?\?|\?\.|\|\||\(|[!=]==?\s*(undefined|null)\b|=(?!=))/.test(after)) continue;
            if (DOM_KEYS.has(match[1])) continue;
            if (/typeof\s+$/.test(text.slice(0, match.index))) continue;
            reads.push({ key: match[1], peers, line: index + 1, text: text.trim().slice(0, 120) });
        }
    });
    return reads;
}

// 画面の側でビューに足す項目（view.X = …、{ ...view, X: … }）
export function addedKeys(source) {
    const code = strip(source);
    const keys = [...code.matchAll(/(?<![\w$])[\w$]*[vV]iew\.([A-Za-z_]\w*)\s*=(?!=)/g)].map((m) => m[1]);
    for (const [, body] of code.matchAll(/\{\s*\.\.\.[\w$.]*[vV]iew\s*,([^{}]*)\}/g)) {
        keys.push(...[...body.matchAll(/(?:^|,)\s*([A-Za-z_]\w*)/g)].map((m) => m[1]));
    }
    return keys;
}

// reads（{ file, key, line, text }）のうち、ビューにも画面の足す項目にもないものを、失敗と知らせに分ける
export function judge(reads, viewKeys) {
    const missing = reads.filter((read) => !viewKeys.has(read.key));
    return {
        failures: missing.filter((read) => SELF_KEYS.includes(read.key) && !read.peers?.some((key) => viewKeys.has(key))),
        notices: missing.filter((read) => !SELF_KEYS.includes(read.key))
    };
}
