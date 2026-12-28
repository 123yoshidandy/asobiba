// 公開する写し（_site/）の index.html に、静的な import でたどれる JS の <link rel="modulepreload"> を足す
// （import を1段ずつ読むと往復が重なり、タイトルの操作が使えるようになるのが遅くなる）
// 動的な import（使うときに読むもの）と Worker は入れない
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { parseModule, scriptsOfHtml } from '../check-imports.mjs';

// 行の頭の import 文と export … from（動的な import( は当たらない）
const STATIC = /(?:^|[;}\n])[ \t]*(?:import|export)\b(?!\s*[(.])(?:[^'"();=]*?\bfrom\b)?\s*['"]([^'"\n]+)['"]/g;

// 静的な import の行き先。文字列の中の「import …」を拾わないように、字句を読む parseModule の結果と重なるものだけにする
export const staticImportsOf = (source) => {
    const known = new Set(parseModule(source).imports.map((entry) => entry.spec));
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\/|^[ \t]*\/\/.*$/gm, '');
    return [...new Set([...withoutComments.matchAll(STATIC)].map((m) => m[1]).filter((spec) => known.has(spec)))];
};

const isModuleEntry = (html, src) => new RegExp(`<script\\b(?=[^>]*\\btype="module")[^>]*\\bsrc="${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(html);

// pageDir の index.html（中身は html）で先読みする JS を、浅いものから順に、ページから見たパスで返す。入口の script は入れない
export const preloadsOf = (pageDir, html, read = (file) => readFileSync(file, 'utf8')) => {
    const entries = scriptsOfHtml(html).filter(({ src }) => src && !/^[a-z]+:|^\/\//i.test(src) && isModuleEntry(html, src))
        .map(({ src }) => resolve(pageDir, src.split(/[?#]/)[0]));
    const found = new Set(entries.filter((file) => existsSync(file)));
    for (const file of found) {
        for (const spec of staticImportsOf(read(file))) {
            if (!/^\.\.?\//.test(spec) || /[?#]/.test(spec)) continue;
            const target = resolve(dirname(file), spec);
            if (existsSync(target)) found.add(target);
        }
    }
    return [...found].filter((file) => !entries.includes(file)).map((file) => relative(pageDir, file).split(sep).join('/'));
};

// </head> の直前（スタイルシートと字体のあと。最初の表示に要るものを先に読ませる）に足す
export const addModulePreloads = (html, hrefs) => {
    const at = html.indexOf('</head>');
    const added = hrefs.filter((href) => !html.includes(`href="${href}"`));
    if (at < 0 || added.length === 0) return html;
    return `${html.slice(0, at)}${added.map((href) => `    <link rel="modulepreload" href="${href}">\n`).join('')}${html.slice(at)}`;
};

// 写し先の1本分を書き換えて、足した数と増えたバイト数を返す
export const preloadPage = (pageDir) => {
    const file = join(pageDir, 'index.html');
    const html = readFileSync(file, 'utf8');
    const hrefs = preloadsOf(pageDir, html);
    const next = addModulePreloads(html, hrefs);
    if (next !== html) writeFileSync(file, next);
    return { count: hrefs.length, bytes: Buffer.byteLength(next) - Buffer.byteLength(html) };
};
