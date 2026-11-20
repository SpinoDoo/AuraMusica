const fs = require('fs');
const path = require('path');
const { openDatabase, databasePath } = require('../backend/db');

const keep = Math.max(1, Number(process.env.BACKUP_KEEP) || 14);
const outDir = path.resolve(process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups'));
const source = databasePath();

(async () => {
    fs.mkdirSync(outDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(outDir, `${path.basename(source, '.db')}-${stamp}.db`);

    const db = openDatabase();
    try {
        await db.backup(target);
    } finally {
        db.close();
    }

    const backups = fs.readdirSync(outDir)
        .filter(name => name.endsWith('.db'))
        .map(name => ({ name, time: fs.statSync(path.join(outDir, name)).mtimeMs }))
        .sort((a, b) => b.time - a.time);

    for (const old of backups.slice(keep)) {
        fs.rmSync(path.join(outDir, old.name), { force: true });
    }

    console.log(`Backup written: ${target}`);
    console.log(`Kept ${Math.min(backups.length, keep)} of ${backups.length} backup(s) in ${outDir}`);
})().catch(error => {
    console.error('Backup failed:', error.message);
    process.exitCode = 1;
});
