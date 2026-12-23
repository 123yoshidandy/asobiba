// 1本・全部のゲームを判定し、必須の欠けを数える
import { ITEMS, NG, NA } from './rules.mjs';
import { gameContext, listGames } from './scan.mjs';

// 1本のゲームを判定する。results は宣言を反映した値、detected は宣言を除いた判定そのもの
export const evaluateGame = (gamesDir, game, meta) => {
    const c = gameContext(gamesDir, game, meta);
    const results = {};
    const detected = {};
    const details = {}; // ✗ の場所（detail を持つ項目だけ）
    for (const item of ITEMS) {
        let value;
        try {
            value = item.check(c);
        } catch {
            value = NG;
        }
        detected[item.id] = value;
        if (value === NG && item.detail) details[item.id] = item.detail(c);
        if (item.id in c.declarations.skip || (item.requires && results[item.requires] === NA)) results[item.id] = NA;
        else results[item.id] = value;
    }
    const { skip, orientation, errors } = c.declarations;
    return { game, results, detected, details, skip, orientation, errors };
};

// metas（ゲーム名 → gameMetadata の結果の Map）を渡すと、それを使う
export const evaluateGames = (gamesDir, games = listGames(gamesDir), metas = null) => games.map((game) => evaluateGame(gamesDir, game, metas?.get(game)));

// 必須の項目が欠けている点と、宣言の誤りを、1行ずつの文で返す（空なら問題なし）
export const requiredProblems = (evaluations) => evaluations.flatMap(({ game, results, details, errors }) => [
    ...errors.map((error) => `${game}: ${error}`),
    ...ITEMS.filter((item) => item.level === '必須' && results[item.id] === NG)
        .map((item) => `${game}: 必須の「${item.name}」（${item.id}）を満たしていない${details?.[item.id] ? `：${details[item.id]}` : ''}`)
]);

export const checkRequired = (gamesDir, games, metas) => requiredProblems(evaluateGames(gamesDir, games, metas));
