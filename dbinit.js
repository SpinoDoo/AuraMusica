const { openDatabase, migrate, databasePath } = require('./backend/db');

const db = openDatabase();
migrate(db);
console.log(`Database ready: ${databasePath()}`);
db.close();
