import { readFileSync } from 'fs';
import { join } from 'path';
import { db } from '../src/config/database';
import { logger } from '../src/config/logger';

async function runMigrations() {
  const sql = readFileSync(join(__dirname, '001_initial_schema.sql'), 'utf8');
  await db.query(sql);
  logger.info('✅ Migrations executadas com sucesso');
  await db.end();
}

runMigrations().catch((err) => {
  console.error('Erro na migration:', err);
  process.exit(1);
});
