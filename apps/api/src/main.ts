import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { existsSync, mkdirSync, readFileSync } from 'fs';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import type { Db } from './auth';
import { Hub } from './chat';
import { harden } from './security';

// قاعدة البيانات:
// 1) DATABASE_URL (Neon / Render / أي PostgreSQL سحابي)
// 2) POSTGRES_PASSWORD (PostgreSQL محلي عبر Docker)
// 3) بلا أي إعداد: PGlite مدمجة على القرص في .data/pg — تشغيل محلي بدون Docker
async function connect(): Promise<{ db: Db; close: () => Promise<void> }> {
  const schema = readFileSync('schema.sql', 'utf8');
  if (process.env.DATABASE_URL || process.env.POSTGRES_PASSWORD) {
    const pool = new Pool(
      process.env.DATABASE_URL
        ? { connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes('sslmode=') ? undefined : { rejectUnauthorized: false } }
        : { host: process.env.DB_HOST ?? '127.0.0.1', user: 'app', database: 'app', password: process.env.POSTGRES_PASSWORD },
    );
    await pool.query(schema);
    return { db: pool, close: () => pool.end() };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR ?? '.data/pg';
  mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  await pg.exec(schema);
  return {
    db: { query: (sql: string, params?: unknown[]) => pg.query(sql, params as any[]) as any },
    close: () => pg.close(),
  };
}

async function main() {
  // على الخادم تأتي المتغيرات من المنصة ولا يوجد ملف .env
  if (existsSync('../../.env')) process.loadEnvFile('../../.env');
  const { db, close } = await connect();
  const app = await NestFactory.create(AppModule.with(db));
  harden(app);
  app.get(Hub).attach(app.getHttpServer());
  app.enableShutdownHooks();
  process.once('SIGTERM', () => void close());
  process.once('SIGINT', () => void close());
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  await app.listen(port, host);
  console.log(`Chatly يعمل على http://${host}:${port} — البريد: ${process.env.BREVO_API_KEY && process.env.MAIL_FROM ? 'مفعل' : 'غير مفعل (الرمز يُطبع في السجل)'}`);
}

main();
