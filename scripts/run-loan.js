// Runs the tests of one or more loan groups: npm run loan -- <group[,group]|all> [tag] [playwright options]
//   npm run loan -- moih smoke
//   npm run loan -- moih,osm apply
//   npm run loan -- all confirm-debit -- --workers=1
// Groups run one after another (SIT slows down when several run at once). Exit code 1 if any fails.
const { spawnSync } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(root, '.env'), quiet: true });

const known = Object.keys(process.env)
  .filter((name) => name.startsWith('BASE_URL_') && process.env[name])
  .map((name) => name.slice('BASE_URL_'.length).toLowerCase());
const [groupArg, ...rest] = process.argv.slice(2);
if (!groupArg || groupArg.startsWith('-')) {
  console.error(`วิธีใช้: npm run loan -- <กลุ่ม|all> [tag] [ตัวเลือกของ playwright]\nกลุ่ม: ${known.join(', ')}`);
  process.exit(1);
}
const groups = groupArg === 'all' ? known : groupArg.split(',').map((g) => g.trim().toLowerCase());
// Checked before the first group runs, so a typo in the second is not found an hour later.
const unknown = groups.filter((g) => !known.includes(g));
if (unknown.length) {
  console.error(`ไม่รู้จักกลุ่ม: ${unknown.join(', ')} (กลุ่มที่ใช้ได้: ${known.join(', ')})`);
  process.exit(1);
}
const tag = rest[0] && !rest[0].startsWith('-') ? rest.shift().replace(/^@/, '') : undefined;
const options = rest.filter((arg) => arg !== '--');

let failed = false;
for (const group of groups) {
  console.log(`\n=== ${group}${tag ? ` @${tag}` : ''} ===`);
  // The whole tag: "@apply" must not also match a longer one that starts the same.
  const args = ['test', ...(tag ? ['--grep', `@${tag}(?![\\w-])`] : []), ...options];
  const run = spawnSync(process.execPath, [require.resolve('@playwright/test/cli'), ...args], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, LOAN_GROUP: group },
  });
  if (run.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
