// 参加者の名前を、エスケープせずに HTML の文字列へ入れている行を探す（標準の escape-names）
// 行ごとの簡単な判定なので、すべては見つけない。誤って知らせないことを優先して、次の形だけを見る
// - 参加者の名前：players[…].name・players.find(…).name・player.name と、players を扱う行の x.name
// - その名前を、タグのある行の ${…} か + の連結へ、そのまま入れている
// - 名前を入れた変数・アロー関数（30行以内）を経由して、タグのある行の ${…} へ入れている
import { stripComments } from './lexer.mjs';

const REACH = 30; // 変数を追う行数（同じ名前を作り直したら、そこで終わる）
const PARTICIPANT = /(?:\bplayers(?:\??\.\w+)*(?:\?\.)?\[[^\]]*\]|\bplayers\??\.find\(.*?\)\)?|\bplayer)\??\.name\b(?!\s*(?:[=!]==?|\??\.))/;
const ANY_NAME = /\b\w+\??\.name\b(?!\s*(?:[=!]==?|\??\.))/;
const ESCAPED = /\b(?:esc\w*|h)\s*\(/;
const HTML = /<\/?[a-z][\w-]*(?=[\s>/]|$)/;

const rawName = (text, line) => PARTICIPANT.test(text) || (/\bplayers\b/.test(line) && ANY_NAME.test(text));

// 行の ${…} の中身（中の入れ子のテンプレートは除く。入れ子の ${…} は、それぞれ別に返す）
const interpolations = (line) => {
    const found = [];
    for (let start = line.indexOf('${'); start >= 0; start = line.indexOf('${', start + 2)) {
        let depth = 1;
        let end = start + 2;
        for (; end < line.length && depth > 0; end++) {
            if (line[end] === '{') depth++;
            else if (line[end] === '}') depth--;
        }
        found.push(line.slice(start + 2, depth === 0 ? end - 1 : end).replace(/`[^`]*`/g, "''"));
    }
    return found;
};

// 見つけた行の番号（1から）の配列
export function unescapedNameLines(source) {
    const lines = stripComments(source).split('\n');
    const tainted = new Map(); // 変数の名前 → { line, call }
    const found = [];
    lines.forEach((line, index) => {
        const uses = (expression) => [...tainted].some(([name, at]) => index - at.line <= REACH
            && (at.call ? new RegExp(`(?<![.\\w])${name}\\(`).test(expression) : expression.trim() === name));
        const expressions = interpolations(line).filter((expression) => !ESCAPED.test(expression));
        const declared = line.match(/\b(?:const|let)\s+(\w+)\s*=\s*(.*)$/);
        const isHtml = HTML.test(line);
        const direct = expressions.some((expression) => rawName(expression, line) || uses(expression));
        const joined = isHtml && !ESCAPED.test(line) && /['"`]\s*\+\s*[\w.[\]?]*\.name\b|\.name\s*\+\s*['"`]/.test(line) && rawName(line, line);
        if (isHtml && (direct || joined)) found.push(index + 1);
        if (!declared) return;
        const [, name, value] = declared;
        tainted.delete(name);
        if (isHtml || ESCAPED.test(value)) return;
        const holdsName = rawName(value, line) || expressions.some(uses);
        if (holdsName) tainted.set(name, { line: index, call: /^(?:\([^)]*\)|\w+)\s*=>/.test(value) });
    });
    return found;
}
