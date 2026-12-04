'use strict';
/** Plan B: load a backup made by scripts/backup.js into an (empty or live) database. Existing rows are kept, missing ones are added.
 *  Usage:  DATABASE_URL=... BACKUP_KEY=... node scripts/restore.js backup-file */
const fs = require('fs'); const { createStore } = require('../app/auth/store'); const { unpack, restore } = require('./backup');
(async () => {
  const file = process.argv[2]; if (!file) throw new Error('usage: node scripts/restore.js <backup-file>');
  const store = await createStore({ databaseUrl: process.env.DATABASE_URL, sqliteFile: process.env.SQLITE_FILE });
  const n = await restore(store, unpack(fs.readFileSync(file), process.env.BACKUP_KEY || '')); console.log(`Restored ${n} rows.`); await store.close();
})().catch((e) => { console.error('Restore failed:', e.message); process.exit(1); });
