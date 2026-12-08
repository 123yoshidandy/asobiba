#!/usr/bin/env node
// 旧版「ポケモンいえるかな」（Google スプレッドシート版）のデータを、新しい games/pokemon-ierukana の取り込みの形に直す
//
// 使い方（web-games の直下で）:
//   node scripts/convert-old-ierukana.mjs <旧データの JSON> [出力のファイル]
//     旧データ … 旧版の GET ?room=<部屋> の返事（{ ok, room, answers: [{ no, player, ts }] }）を保存したもの
//     出力     … 省くと標準出力。ゲームの「旧データを取り込む」（タイトル画面）に、ファイルか貼り付けで渡す
//   終了コード 0：変換できた / 1：読めなかった
// 旧データには回答者の名前が入っている。リポジトリには入れない（保存先に気をつける）
import { readFileSync, writeFileSync } from 'node:fs';
import { parseOldData, serializeAnswers } from '../games/pokemon-ierukana/public/js/old-data.js';

const [input, output] = process.argv.slice(2);
if (!input) {
    console.error('使い方: node scripts/convert-old-ierukana.mjs <旧データの JSON> [出力のファイル]');
    process.exit(1);
}
try {
    const { answers, invalid, duplicate } = parseOldData(readFileSync(input, 'utf8'));
    const text = serializeAnswers(answers);
    if (output) writeFileSync(output, text);
    else process.stdout.write(`${text}\n`);
    console.error(`${answers.length} 件に直しました（形が正しくない ${invalid} 件・重複 ${duplicate} 件は除きました）`);
} catch (error) {
    console.error(`読めませんでした：${error.message}`);
    process.exit(1);
}
