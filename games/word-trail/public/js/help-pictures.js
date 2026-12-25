/**
 * 遊び方の図：小さな盤と、つないだ道（docs/help-pictures.md）
 */

const pic = (cells, path, caption) => {
    const at = (i) => [(i % 3) * 20 + 10, Math.floor(i / 3) * 20 + 10];
    const tiles = [...cells].map((ch, i) => {
        const [x, y] = at(i);
        return `<rect class="pic-tile${path.includes(i) ? ' on' : ''}" x="${x - 9}" y="${y - 9}" width="18" height="18" rx="3"/><text class="pic-char" x="${x}" y="${y}">${ch}</text>`;
    }).join('');
    return `<figure class="pic"><svg viewBox="0 0 60 60" role="img" aria-label="${caption}">${tiles}<polyline class="pic-line" points="${path.map(i => at(i).join(',')).join(' ')}"/></svg><figcaption>${caption}</figcaption></figure>`;
};

const SCENES = {
    path: () => pic('すぬへもいむかさか', [0, 4, 6], 'ななめにもつなげる：すいか'),
    marks: () => pic('いちぬへむこもさあ', [0, 1, 5], '濁点は取ってつなぐ：いちご')
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
