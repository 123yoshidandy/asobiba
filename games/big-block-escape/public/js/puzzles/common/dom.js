// packages/puzzle-kit 0.11.0 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * パズルの種類の画面（render）で使う道具
 * どれも呼んだときに DOM に触れる。モジュールを読み込むだけでは触れない（サーバーとテストが同じファイルを読むため）
 */

// 種類ごとの CSS を、最初に描くときに1回だけ <head> に入れる（種類のフォルダの外の CSS を直さなくて済むように）
export function injectStyle(id, css) {
    if (document.getElementById(`style-${id}`)) return;
    const style = document.createElement('style');
    style.id = `style-${id}`;
    style.textContent = css;
    document.head.append(style);
}

// 要素を作る。attrs の class・text・data-* などを付ける
export function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value === null || value === undefined || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children);
    return node;
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (value !== null && value !== undefined) node.setAttribute(key, value);
    }
    if (tag === 'text' && attrs.dy === undefined) centerText(node, Number(attrs['font-size']));
    return node;
}

// 数字の中心が y に来るときの、基準線から y までの距離（文字の大きさに対する割合）。端末の文字で1回だけ測る
// dominant-baseline: central は、ブラウザと文字の組で位置がずれる（数字が上や下に寄る）ので、基準線は alphabetic にして dy で寄せる
let digitCenter = null;
function digitCenterRatio() {
    if (digitCenter !== null) return digitCenter;
    digitCenter = 0.35;
    try {
        const context = document.createElement('canvas').getContext('2d');
        context.font = `800 100px ${getComputedStyle(document.body).fontFamily}`;
        const m = context.measureText('0123456789');
        const ratio = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 200;
        if (Number.isFinite(ratio) && ratio > 0.1 && ratio < 0.6) digitCenter = ratio;
    } catch { /* 測れなければ、よくある文字の値のまま */ }
    return digitCenter;
}

// dy は em ではなく座標の数値で渡す（WebKit は viewBox の中の小さな font-size の em を別の大きさで解くため）
function centerText(node, fontSize) {
    if (!Number.isFinite(fontSize)) return;
    node.style.dominantBaseline = 'alphabetic';
    node.setAttribute('dy', String(digitCenterRatio() * fontSize));
}

// 入れ物の大きさが変わるたびに呼ぶ（最初にも1回）。止める関数を返す
export function observeSize(element, callback) {
    let last = '';
    const run = () => {
        const { width, height } = element.getBoundingClientRect();
        const key = `${Math.round(width)}x${Math.round(height)}`;
        if (key === last || width === 0 || height === 0) return;
        last = key;
        callback({ width, height });
    };
    const observer = new ResizeObserver(run);
    observer.observe(element);
    run();
    return () => observer.disconnect();
}

// 指で押した位置にあるマス（盤面の矩形と、列・行の数から求める。範囲の外は -1）
export function cellAt(rect, columns, rows, x, y) {
    const c = Math.floor((x - rect.left) / (rect.width / columns));
    const r = Math.floor((y - rect.top) / (rect.height / rows));
    if (c < 0 || r < 0 || c >= columns || r >= rows) return -1;
    return r * columns + c;
}

// 指が (x0, y0) から (x1, y1) へ動いたときに通るマス [列, 行]（座標は、マスの大きさを1、左上のマスの左上を 0, 0 とする）。
// 始めのマスは含まず、終わりのマスで終わる。となり合う順に並ぶので、なぞりが角の近くを抜けて斜めのマスに届いても、
// 指の通った側のマスが間に入る（角のちょうど上を通るときは、横を先にする）
export function cellsBetween(x0, y0, x1, y1) {
    let c = Math.floor(x0);
    let r = Math.floor(y0);
    let columns = Math.abs(Math.floor(x1) - c);
    let rows = Math.abs(Math.floor(y1) - r);
    const dc = Math.sign(x1 - x0);
    const dr = Math.sign(y1 - y0);
    const cells = [];
    while (columns || rows) {
        // 次に横切る縦の線・横の線が、線分のどのあたりにあるか（小さいほうを先に越える）
        const tx = columns ? (c + (dc > 0 ? 1 : 0) - x0) / (x1 - x0) : Infinity;
        const ty = rows ? (r + (dr > 0 ? 1 : 0) - y0) / (y1 - y0) : Infinity;
        if (tx <= ty) {
            c += dc;
            columns--;
        } else {
            r += dr;
            rows--;
        }
        cells.push([c, r]);
    }
    return cells;
}
