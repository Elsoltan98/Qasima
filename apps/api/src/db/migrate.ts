import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'node:path';
import pg from 'pg';

/** Applies SQL migrations from ./drizzle. Used by `npm run db:migrate`, the e2e tests and the Docker entrypoint. */
export async function runMigrations(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: join(import.meta.dirname, '../../drizzle') });
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === import.meta.filename) {
  await runMigrations(process.env.DATABASE_URL!);
  console.log('Migrations applied');
}
