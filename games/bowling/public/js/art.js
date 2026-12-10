/**
 * 絵（SVG の文字列）：タイトルの飾りと、ピン・ボールの小さな図
 * 画面の色は style.css の変数とそろえる。意味は文字で伝えるので、どれも aria-hidden
 */

const PIN_PATH = 'M0 0.039 C0.05 0.039 0.062 0.012 0.056 -0.03 C0.05 -0.07 0.03 -0.09 0.03 -0.13 C0.03 -0.17 0.052 -0.19 0.04 -0.23 C0.03 -0.26 -0.03 -0.26 -0.04 -0.23 C-0.052 -0.19 -0.03 -0.17 -0.03 -0.13 C-0.03 -0.09 -0.05 -0.07 -0.056 -0.03 C-0.062 0.012 -0.05 0.039 0 0.039 Z';

// ピン 1 本（中心 x・足元 y・高さ h）
export function pinSvg(x, y, h, { lying = false, angle = 0 } = {}) {
    const s = h / 0.3;
    const transform = lying
        ? `translate(${x} ${y - h * 0.18}) rotate(${angle + 90}) scale(${s})`
        : `translate(${x} ${y}) scale(${s})`;
    return `<g transform="${transform}"><path d="${PIN_PATH}" fill="#f8f4ea" stroke="#5a4a36" stroke-width="0.012"/>
        <rect x="-0.034" y="-0.2" width="0.068" height="0.022" fill="#d63d3d"/><rect x="-0.03" y="-0.165" width="0.06" height="0.016" fill="#d63d3d"/></g>`;
}

export function ballSvg(x, y, r) {
    return `<g><circle cx="${x}" cy="${y}" r="${r}" fill="url(#bowl-ball)"/>
        <circle cx="${x + r * 0.12}" cy="${y - r * 0.35}" r="${r * 0.11}" fill="#0a1236"/><circle cx="${x + r * 0.38}" cy="${y - r * 0.2}" r="${r * 0.11}" fill="#0a1236"/><circle cx="${x + r * 0.22}" cy="${y - r * 0.02}" r="${r * 0.11}" fill="#0a1236"/></g>`;
}

// タイトルの飾り：奥のピン 10 本（頭のピンが手前）と、手前のボール
export function titleSvg() {
    const rows = [[0], [-1, 1], [-2, 0, 2], [-3, -1, 1, 3]];
    let pins = '';
    for (let r = rows.length - 1; r >= 0; r--) {
        for (const c of rows[r]) pins += pinSvg(100 + c * 21, 100 - r * 13, 44 - r * 4);
    }
    return `<svg viewBox="0 0 200 150" width="200" height="150" aria-hidden="true" focusable="false">
        <defs><radialGradient id="bowl-ball" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="#8fb4ff"/><stop offset="0.4" stop-color="#2a5bd7"/><stop offset="1" stop-color="#10286e"/></radialGradient></defs>
        ${pins}${ballSvg(100, 128, 22)}</svg>`;
}
