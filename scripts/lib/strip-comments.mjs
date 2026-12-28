// 公開する写し（_site/）の JS と CSS から、コメントと字下げを落とす（最初に読む量を減らす。元のファイルは変えない）
// - 構文を読む esbuild の空白の詰めだけを使う。名前の短縮と式の書き換えはしない。esbuild がなければ、何もせず元のまま公開する
// - 出典・ライセンス・著作権を書いたコメントは、先頭にまとめて残す
// - sw.js と js/sw-core.js は変えない（最初の表示に関わらず、中身を変えると全部の Service Worker が入れ直しになるため）
// - 読み取りで注意や誤りが出たファイル、小さくならないファイルは、元のまま
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const KEEP_AS_IS = /(^|\/)(sw\.js|js\/sw-core\.js)$/;
const NOTICE = /出典|出所|提供元|データ：|著作|ライセンス|©|copyright|license|\bCC[- ]?BY\b|\bOFL\b/i;
// 行の頭から始まるコメント（ブロックと、続いた // の行）
const COMMENTS = /^[ \t]*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\n[ \t]*\/\/[^\n]*)*)/gm;

// 残すコメント。/*! と @license・@preserve は esbuild が残すので、ここでは拾わない
export const noticesOf = (source) => [...new Set((source.match(COMMENTS) ?? [])
    .map((comment) => comment.trim())
    .filter((comment) => NOTICE.test(comment) && !/^\/[*/]!|@license|@preserve/.test(comment))
    .map((comment) => comment.replace(/^\/\*+|\*\/$/g, '').replace(/^[ \t]*(\/\/|\*(?!\/))[ \t]?/gm, '').replace(/\*\//g, '* /').trim()))];

// 1つのファイルの中身を詰める。詰められないときは null
export const stripSource = async (esbuild, source, loader) => {
    let result;
    try {
        result = await esbuild.transform(source, { loader, minifyWhitespace: true, charset: 'utf8', legalComments: 'inline', logLevel: 'silent' });
    } catch {
        return null;
    }
    if (result.warnings.length > 0) return null;
    const notices = noticesOf(source);
    const code = (notices.length > 0 ? `/*!\n${notices.join('\n')}\n*/\n` : '') + result.code;
    return Buffer.byteLength(code) < Buffer.byteLength(source) ? code : null;
};

export const loadEsbuild = async () => {
    try {
        const esbuild = await import('esbuild');
        await esbuild.transform('');
        return esbuild;
    } catch {
        return null;
    }
};

const filesOf = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    (entry.isDirectory() ? filesOf(join(dir, entry.name)) : [join(dir, entry.name)]));

// dirs の下の JS・CSS を書き換えて、数を返す。esbuild がなければ null
export const stripDirs = async (dirs) => {
    const esbuild = await loadEsbuild();
    if (!esbuild) return null;
    const done = new Map(); // 写しは中身が同じなので、1回だけ詰める
    const count = { stripped: 0, kept: 0, saved: 0 };
    for (const dir of dirs) {
        await Promise.all(filesOf(dir).map(async (file) => {
            const loader = /\.m?js$/.test(file) ? 'js' : file.endsWith('.css') ? 'css' : null;
            if (!loader || KEEP_AS_IS.test(relative(dir, file).split(sep).join('/'))) return;
            const source = readFileSync(file, 'utf8');
            const key = `${loader}\n${source}`;
            if (!done.has(key)) done.set(key, stripSource(esbuild, source, loader));
            const code = await done.get(key);
            if (code === null) { count.kept += 1; return; }
            writeFileSync(file, code);
            count.stripped += 1;
            count.saved += Buffer.byteLength(source) - Buffer.byteLength(code);
        }));
    }
    return count;
};
