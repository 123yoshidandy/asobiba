// games/ の下のゲーム（package.json のあるフォルダ）の一覧。名前順
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const listGames = (gamesDir) => readdirSync(gamesDir).filter((name) => existsSync(join(gamesDir, name, 'package.json'))).sort();
