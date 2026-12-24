// 画面の検査（scripts/layout-check.mjs --measure）で、押す場所の大きさと、文字と背景の濃さの差を測る
// - 測って表にするだけで、失敗には数えない（盤のマスや、わざと薄くした文字があり、機械だけでは決められないため）
// - measurePage はブラウザの中で動く（文字列にして送るので、外の変数は使わない）。表は measureTable が作る

export const SMALL_TAP = 32; // 押す場所の、短いほうの辺がこれ未満のものを表に出す（px）
export const LOW_CONTRAST = 3; // 文字と背景の濃さの差が、これ未満のものを表に出す（WCAG の大きい文字の最小。小さい文字は 4.5）

// 相対輝度と、濃さの差（1〜21）。色は [r, g, b]（0〜255）
export const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
};

// ブラウザの中：{ taps: [{ label, width, height }], texts: [{ label, text, size, color, back, approx }] }
export function measurePage(smallTap) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const cache = new Map();
    // CSS の色 → [r, g, b, a]（a は 0〜1）
    const parse = (color) => {
        if (!cache.has(color)) {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = 'rgba(0,0,0,0)';
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            cache.set(color, [r, g, b, a / 255]);
        }
        return cache.get(color);
    };
    const over = (top, bottom) => {
        const a = top[3] + bottom[3] * (1 - top[3]);
        if (a === 0) return [0, 0, 0, 0];
        return [...[0, 1, 2].map((i) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a), a];
    };
    // グラデーションは、出てくる色の平均で代える（おおよそ）。重ねてあるものは1枚ずつ平均し、下から重ねる
    // 平均は濃さで重みを付ける（透き通った色を同じ重みで混ぜると、暗い背景を明るいと読み違える）
    const layers = (image) => {
        const list = [''];
        let depth = 0;
        for (const ch of image) {
            if (ch === '(') depth++;
            if (ch === ')') depth--;
            if (ch === ',' && depth === 0) list.push('');
            else list[list.length - 1] += ch;
        }
        return list;
    };
    const mean = (layer) => {
        const colors = (layer.match(/(?:rgba?|color|oklab|oklch|hsla?)\([^()]*\)/g) ?? []).map(parse);
        const alpha = colors.reduce((sum, c) => sum + c[3], 0);
        if (alpha === 0) return [0, 0, 0, 0];
        return [...[0, 1, 2].map((i) => colors.reduce((sum, c) => sum + c[i] * c[3], 0) / alpha), alpha / colors.length];
    };
    const gradient = (image) => layers(image).reverse().reduce((below, layer) => over(mean(layer), below), [0, 0, 0, 0]);
    const label = (el) => {
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('') : '';
        return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : cls}`;
    };
    const shown = (el) => {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
        const hit = document.elementFromPoint(x, y);
        return !hit || el.contains(hit) || hit.contains(el) ? r : null;
    };

    // 押す場所：同じ親に9つ以上並ぶもの（盤のマス・手札など）は、ゲームの作りで決まるので除く
    const pressable = 'button:not(:disabled), a[href], [role="button"], summary, select, input:not([type="hidden"])';
    const taps = [];
    for (const el of document.querySelectorAll(pressable)) {
        const r = shown(el);
        if (!r || Math.min(r.width, r.height) >= smallTap || el.closest('label')) continue;
        if ([...el.parentElement.children].filter((other) => other.matches(pressable)).length >= 9) continue;
        taps.push({ label: label(el), width: Math.round(r.width), height: Math.round(r.height) });
    }

    // 文字：自分が直に文字を持つ要素だけ。押せないボタンと、読み上げない飾りは除く
    const texts = [];
    for (const el of document.body.querySelectorAll('*')) {
        if (el.closest('svg, [aria-hidden="true"], :disabled, [aria-disabled="true"], script, style')) continue;
        const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data.trim()).join('');
        if (!text || !shown(el)) continue;
        const style = getComputedStyle(el);
        if (style.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || style.backgroundClip === 'text') continue;
        let back = [0, 0, 0, 0];
        let approx = false;
        let unknown = false;
        let opacity = 1;
        for (let n = el; n; n = n.parentElement) {
            const s = getComputedStyle(n);
            if (back[3] < 0.995) {
                if (s.backgroundImage !== 'none') {
                    const image = s.backgroundImage.includes('url(') ? null : gradient(s.backgroundImage);
                    if (image) { back = over(back, image); approx = true; } else unknown = true;
                }
                back = over(back, parse(s.backgroundColor));
            }
            opacity *= Number(s.opacity);
        }
        if (unknown) continue;
        back = over(back, [255, 255, 255, 1]);
        const color = [...parse(style.color)];
        color[3] *= opacity;
        texts.push({ label: label(el), text: text.slice(0, 16), size: Math.round(parseFloat(style.fontSize) * 10) / 10, color: over(color, back).slice(0, 3), back: back.slice(0, 3), approx });
    }
    return { taps, texts };
}

// 集めた結果（results.json の results）から、表に出す行を作る。同じゲーム・同じ要素は、いちばん悪い1つにまとめる
export function measureRows(results) {
    const taps = new Map();
    const texts = new Map();
    const keep = (map, key, row, better) => { if (!map.has(key) || better(row, map.get(key))) map.set(key, row); };
    for (const { game, measures } of results) {
        for (const [phase, page] of Object.entries(measures ?? {})) {
            for (const tap of page.taps) {
                if (Math.min(tap.width, tap.height) < SMALL_TAP) keep(taps, `${game}|${tap.label}`, { game, phase, ...tap }, (a, b) => Math.min(a.width, a.height) < Math.min(b.width, b.height));
            }
            for (const item of page.texts) {
                const ratio = contrast(item.color, item.back);
                if (ratio < LOW_CONTRAST) keep(texts, `${game}|${item.label}`, { game, phase, label: item.label, text: item.text, size: item.size, approx: item.approx, ratio: Math.round(ratio * 100) / 100 }, (a, b) => a.ratio < b.ratio);
            }
        }
    }
    return {
        taps: [...taps.values()].sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height)),
        texts: [...texts.values()].sort((a, b) => a.ratio - b.ratio)
    };
}

export function measureTable(results) {
    const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll('\n', ' ');
    const { taps, texts } = measureRows(results);
    return [
        `# 測った結果（失敗には数えない）`, '',
        `## 小さい押す場所（短い辺が ${SMALL_TAP}px 未満）：${taps.length} 件`, '',
        '| ゲーム | 画面 | 要素 | 大きさ |', '|---|---|---|---|',
        ...taps.map((r) => `| ${r.game} | ${r.phase} | ${cell(r.label)} | ${r.width}×${r.height} |`), '',
        `## 薄い文字（背景との差が ${LOW_CONTRAST} 未満。≈ はグラデーションの上のおおよその値）：${texts.length} 件`, '',
        '| ゲーム | 画面 | 要素 | 文字 | 大きさ | 差 |', '|---|---|---|---|--:|--:|',
        ...texts.map((r) => `| ${r.game} | ${r.phase} | ${cell(r.label)} | ${cell(r.text)} | ${r.size} | ${r.approx ? '≈' : ''}${r.ratio} |`)
    ].join('\n');
}
