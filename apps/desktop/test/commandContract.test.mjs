import { expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bridge = await readFile(path.join(appRoot, 'src/services/tauriBridge.ts'), 'utf8');
const commands = await readFile(path.join(appRoot, 'src-tauri/src/lib.rs'), 'utf8');

it('registers every library bridge command in the Tauri application', () => {
  for (const command of [
    'list_games',
    'initialize_library',
    'refresh_library',
    'get_game_sessions',
    'launch_game_by_id',
    'set_game_favorite',
    'migrate_legacy_favorites',
    'import_manual_game',
    'choose_game_executable',
  ]) {
    expect(bridge).toMatch(new RegExp(`[\\'"]${command}[\\'"]`));
    expect(commands).toContain(`games::${command}`);
  }
});
