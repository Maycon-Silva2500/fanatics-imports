/**
 * FANATICS IMPORTS — CAMADA DE BANCO DE DADOS DUAL (SQLite Local + PostgreSQL / Supabase 24h)
 * Ativa PostgreSQL automaticamente quando DATABASE_URL estiver configurada no ambiente.
 * Desenvolvido por Maycon Silva
 */

const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const { AsyncLocalStorage } = require('async_hooks');

const isPostgres = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().startsWith('postgres'));
const dbPath = path.resolve(__dirname, '../../', process.env.DB_PATH || './database/fanatics.sqlite');

let db = null;
let pgPool = null;
let useNativeNodeSqlite = false;
const txStorage = new AsyncLocalStorage();

if (isPostgres) {
  const { Pool } = require('pg');
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL.trim(),
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  console.log('[DB OK] Modo Produção 24h: Conectando ao PostgreSQL / Supabase via DATABASE_URL.');
} else {
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  try {
    const sqlite3 = require('sqlite3').verbose();
    db = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        console.error('[DB ERRO] Falha ao conectar ao SQLite:', err.message);
      } else {
        console.log(`[DB OK] Conectado ao banco SQLite (sqlite3) em: ${dbPath}`);
      }
    });
    db.run('PRAGMA foreign_keys = ON');
    db.run('PRAGMA journal_mode = WAL');
  } catch {
    const { DatabaseSync } = require('node:sqlite');
    useNativeNodeSqlite = true;
    db = new DatabaseSync(dbPath);
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA journal_mode = WAL');
    console.log(`[DB OK] Conectado ao banco SQLite (node:sqlite) em: ${dbPath}`);
  }
}

// Converte queries SQLite padrão do projeto para sintaxe PostgreSQL segura
function translateSqlToPostgres(sql) {
  let out = sql;

  // Datas com fuso horário do Brasil
  out = out.replace(
    /DATE\(\s*([a-zA-Z0-9_.]+)\s*,\s*'localtime'\s*\)/gi,
    "($1 AT TIME ZONE 'America/Sao_Paulo')::date"
  );
  out = out.replace(
    /DATE\(\s*'now'\s*,\s*'localtime'\s*,\s*'(-?\d+)\s+days'\s*\)/gi,
    "((NOW() AT TIME ZONE 'America/Sao_Paulo')::date + INTERVAL '$1 days')"
  );

  // INSERT OR IGNORE -> ON CONFLICT DO NOTHING
  if (/INSERT\s+OR\s+IGNORE\s+INTO/i.test(out)) {
    out = out.replace(/INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO');
    if (!/ON\s+CONFLICT/i.test(out)) {
      out = `${out.trim()} ON CONFLICT DO NOTHING`;
    }
  }

  // MAX(0, expr) em UPDATE de estoque -> GREATEST(0, expr)
  out = out.replace(/\bMAX\s*\(\s*0\s*,/gi, 'GREATEST(0,');

  // Placeholders ? -> $1, $2, ...
  let idx = 0;
  out = out.replace(/\?/g, () => `$${++idx}`);

  return out;
}

function getPgExecutor() {
  return txStorage.getStore() || pgPool;
}

// Wrappers Promise unificados (SQLite ou PostgreSQL/Supabase)
async function dbRun(sql, params = []) {
  if (isPostgres) {
    let pgSql = translateSqlToPostgres(sql).trim();
    const isInsert = /^INSERT\s+INTO\s+/i.test(pgSql);
    const hasReturning = /\bRETURNING\b/i.test(pgSql);
    const hasNoIdCol = /^INSERT\s+INTO\s+(settings|media_files)\b/i.test(pgSql);

    if (isInsert && !hasReturning && !hasNoIdCol) {
      pgSql = `${pgSql} RETURNING id`;
    }

    const res = await getPgExecutor().query(pgSql, params);
    return {
      id: res.rows && res.rows[0] && res.rows[0].id !== undefined ? Number(res.rows[0].id) : 0,
      changes: Number(res.rowCount || 0)
    };
  }

  if (useNativeNodeSqlite) {
    const stmt = db.prepare(sql);
    const info = stmt.run(...params);
    return { id: Number(info.lastInsertRowid || 0), changes: Number(info.changes || 0) };
  }

  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

async function dbGet(sql, params = []) {
  if (isPostgres) {
    const pgSql = translateSqlToPostgres(sql);
    const res = await getPgExecutor().query(pgSql, params);
    return res.rows[0] ? { ...res.rows[0] } : undefined;
  }

  if (useNativeNodeSqlite) {
    const stmt = db.prepare(sql);
    const row = stmt.get(...params);
    return row ? { ...row } : undefined;
  }

  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

async function dbAll(sql, params = []) {
  if (isPostgres) {
    const pgSql = translateSqlToPostgres(sql);
    const res = await getPgExecutor().query(pgSql, params);
    return res.rows.map((r) => ({ ...r }));
  }

  if (useNativeNodeSqlite) {
    const stmt = db.prepare(sql);
    const rows = stmt.all(...params);
    return rows.map((r) => ({ ...r }));
  }

  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
}

// Transação atômica segura (SQLite serializado / PostgreSQL client dedicado)
let transactionQueue = Promise.resolve();

function runInTransaction(workFn) {
  if (isPostgres) {
    return (async () => {
      const client = await pgPool.connect();
      try {
        await client.query('BEGIN');
        const result = await txStorage.run(client, () => workFn());
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    })();
  }

  const next = transactionQueue.then(async () => {
    await dbRun('BEGIN IMMEDIATE TRANSACTION');
    try {
      const result = await workFn();
      await dbRun('COMMIT');
      return result;
    } catch (err) {
      await dbRun('ROLLBACK');
      throw err;
    }
  });
  transactionQueue = next.catch(() => {});
  return next;
}

function generateDefaultSvg(primaryColor, accentColor, label) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="500" height="500" viewBox="0 0 500 500">
      <defs>
        <radialGradient id="bg" cx="50%" cy="40%" r="65%">
          <stop offset="0%" stop-color="#1f1f1f"/>
          <stop offset="100%" stop-color="#0b0b0b"/>
        </radialGradient>
      </defs>
      <rect width="500" height="500" fill="url(#bg)"/>
      <path d="M150 110 L205 90 Q250 115 295 90 L350 110 L405 175 L360 215 L330 185 L330 390 L170 390 L170 185 L140 215 L95 175 Z"
            fill="${primaryColor}" stroke="${accentColor}" stroke-width="6"/>
      <path d="M205 90 Q250 125 295 90" fill="none" stroke="${accentColor}" stroke-width="6"/>
      <text x="250" y="235" fill="${accentColor}" font-family="Arial, sans-serif" font-weight="900" font-size="22" text-anchor="middle">${label}</text>
      <text x="250" y="445" fill="#777777" font-family="Arial, sans-serif" font-weight="700" font-size="14" text-anchor="middle">FANATICS IMPORTS</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

const DEFAULT_CATEGORIES = [
  { name: 'Camisas de futebol', slug: 'camisas-de-futebol' },
  { name: 'Camisas retrô', slug: 'camisas-retro' },
  { name: 'Feminino', slug: 'feminino' },
  { name: 'NBA', slug: 'nba' },
  { name: 'Futebol americano', slug: 'futebol-americano' },
  { name: 'Manga longa', slug: 'manga-longa' },
  { name: 'Corta-Vento', slug: 'corta-vento' },
  { name: 'Casacos e Agasalhos', slug: 'casacos-e-agasalhos' },
  { name: 'Regatas', slug: 'regatas' },
  { name: 'Kits camisa e bermuda', slug: 'kits-camisa-e-bermuda' },
  { name: 'Shorts e Bermudas', slug: 'shorts-e-bermudas' },
  { name: 'Camisas infantis', slug: 'camisas-infantis' }
];

async function initPostgresSchema() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS admin_users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      active INTEGER DEFAULT 1,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS categories (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      active INTEGER DEFAULT 1,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      image TEXT NOT NULL,
      images TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      promo_price DOUBLE PRECISION,
      sizes TEXT NOT NULL,
      available INTEGER DEFAULT 1,
      customizable INTEGER DEFAULT 1,
      stock INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL UNIQUE,
      email TEXT,
      cpf TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      customer_email TEXT,
      customer_cpf TEXT,
      address_zip TEXT NOT NULL,
      address_street TEXT NOT NULL,
      address_number TEXT NOT NULL,
      address_complement TEXT,
      address_neighborhood TEXT NOT NULL,
      address_city TEXT NOT NULL,
      address_state TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'Aguardando pagamento',
      order_status TEXT NOT NULL DEFAULT 'Pedido recebido',
      subtotal DOUBLE PRECISION NOT NULL,
      shipping_method TEXT DEFAULT 'PAC',
      shipping_cost DOUBLE PRECISION DEFAULT 0,
      coupon_code TEXT,
      discount_amount DOUBLE PRECISION DEFAULT 0,
      tracking_code TEXT,
      total DOUBLE PRECISION NOT NULL,
      mp_payment_id TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS order_items (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL,
      category TEXT,
      size TEXT NOT NULL,
      customized INTEGER DEFAULT 0,
      custom_name TEXT,
      custom_number TEXT,
      quantity INTEGER NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL,
      total_price DOUBLE PRECISION NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      order_code TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'mercadopago',
      external_id TEXT,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      status_detail TEXT,
      amount DOUBLE PRECISION NOT NULL,
      pix_qr_code TEXT,
      pix_qr_code_base64 TEXT,
      ticket_url TEXT,
      raw_payload TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id SERIAL PRIMARY KEY,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      order_code TEXT,
      destination_phone TEXT NOT NULL,
      message_body TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'local_log',
      status TEXT NOT NULL DEFAULT 'logged',
      provider_message_id TEXT,
      error_details TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS coupons (
      id SERIAL PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'percent',
      discount_value DOUBLE PRECISION NOT NULL,
      min_order_value DOUBLE PRECISION DEFAULT 0,
      max_uses INTEGER DEFAULT 0,
      used_count INTEGER DEFAULT 0,
      active INTEGER DEFAULT 1,
      expires_at TEXT,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS media_files (
      filename TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS product_reviews (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      customer_city TEXT,
      rating INTEGER NOT NULL,
      comment TEXT NOT NULL,
      approved INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )`
  ];

  for (const stmt of statements) {
    await pgPool.query(stmt);
  }

  // Ativa RLS em todas as tabelas públicas (proteção Supabase Data API)
  const tables = [
    'admin_users',
    'categories',
    'products',
    'customers',
    'orders',
    'order_items',
    'payments',
    'whatsapp_logs',
    'settings',
    'coupons',
    'media_files',
    'product_reviews'
  ];
  for (const tbl of tables) {
    await pgPool.query(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`);
  }

  // Índices de performance
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_products_category ON products(category)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_orders_code ON orders(code)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone_normalized)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_payments_external ON payments(external_id)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code)`);
  await pgPool.query(`CREATE INDEX IF NOT EXISTS idx_reviews_product ON product_reviews(product_id)`);
}

async function initSqliteSchema() {
  await dbRun(`
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      image TEXT NOT NULL,
      images TEXT NOT NULL,
      price REAL NOT NULL,
      promo_price REAL,
      sizes TEXT NOT NULL,
      available INTEGER DEFAULT 1,
      customizable INTEGER DEFAULT 1,
      stock INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL UNIQUE,
      email TEXT,
      cpf TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      customer_id INTEGER,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      customer_email TEXT,
      customer_cpf TEXT,
      address_zip TEXT NOT NULL,
      address_street TEXT NOT NULL,
      address_number TEXT NOT NULL,
      address_complement TEXT,
      address_neighborhood TEXT NOT NULL,
      address_city TEXT NOT NULL,
      address_state TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'Aguardando pagamento',
      order_status TEXT NOT NULL DEFAULT 'Pedido recebido',
      subtotal REAL NOT NULL,
      total REAL NOT NULL,
      mp_payment_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      category TEXT,
      size TEXT NOT NULL,
      customized INTEGER DEFAULT 0,
      custom_name TEXT,
      custom_number TEXT,
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_price REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      order_code TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'mercadopago',
      external_id TEXT,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      status_detail TEXT,
      amount REAL NOT NULL,
      pix_qr_code TEXT,
      pix_qr_code_base64 TEXT,
      ticket_url TEXT,
      raw_payload TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      order_code TEXT,
      destination_phone TEXT NOT NULL,
      message_body TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'local_log',
      status TEXT NOT NULL DEFAULT 'logged',
      provider_message_id TEXT,
      error_details TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'percent',
      discount_value REAL NOT NULL,
      min_order_value REAL DEFAULT 0,
      max_uses INTEGER DEFAULT 0,
      used_count INTEGER DEFAULT 0,
      active INTEGER DEFAULT 1,
      expires_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS media_files (
      filename TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await dbRun(`
    CREATE TABLE IF NOT EXISTS product_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      customer_city TEXT,
      rating INTEGER NOT NULL,
      comment TEXT NOT NULL,
      approved INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    )
  `);

  const orderCols = await dbAll(`PRAGMA table_info(orders)`);
  const existingOrderColNames = new Set(orderCols.map((c) => c.name));
  const extraOrderColumns = [
    ['shipping_method', "TEXT DEFAULT 'PAC'"],
    ['shipping_cost', 'REAL DEFAULT 0'],
    ['coupon_code', 'TEXT'],
    ['discount_amount', 'REAL DEFAULT 0'],
    ['tracking_code', 'TEXT']
  ];
  for (const [colName, colDef] of extraOrderColumns) {
    if (!existingOrderColNames.has(colName)) {
      await dbRun(`ALTER TABLE orders ADD COLUMN ${colName} ${colDef}`);
    }
  }

  await dbRun(`CREATE INDEX IF NOT EXISTS idx_products_category ON products(category)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_orders_code ON orders(code)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone_normalized)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_payments_external ON payments(external_id)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code)`);
  await dbRun(`CREATE INDEX IF NOT EXISTS idx_reviews_product ON product_reviews(product_id)`);
}

async function initDatabase() {
  if (isPostgres) {
    await initPostgresSchema();
  } else {
    await initSqliteSchema();
  }

  // Garante o usuário administrador inicial com senha protegida por hash
  const adminCount = await dbGet(`SELECT COUNT(*) as total FROM admin_users`);
  if (adminCount && Number(adminCount.total) === 0) {
    const initialUser = (process.env.ADMIN_INITIAL_USER || 'admin').trim();
    const initialPass = process.env.ADMIN_INITIAL_PASS || 'Fanatics@2026';
    const passwordHash = bcrypt.hashSync(initialPass, 10);

    await dbRun(
      `INSERT INTO admin_users (username, password_hash, role, active) VALUES (?, ?, 'admin', 1)`,
      [initialUser, passwordHash]
    );
    console.log(`[SEGURANÇA] Administrador inicial "${initialUser}" criado com senha criptografada (bcrypt).`);
  }

  // Garante configurações iniciais padrão
  const defaultSettings = [
    ['store_name', process.env.STORE_NAME || 'Fanatics Imports'],
    ['store_instagram', process.env.STORE_INSTAGRAM || '@Fanatics.imports_ofc'],
    ['whatsapp_enabled', process.env.WHATSAPP_ENABLED || 'false'],
    ['whatsapp_api_token', process.env.WHATSAPP_API_TOKEN || ''],
    ['whatsapp_phone_number_id', process.env.WHATSAPP_PHONE_NUMBER_ID || ''],
    ['whatsapp_destination_number', process.env.WHATSAPP_DESTINATION_NUMBER || '5521999999999'],
    ['free_shipping_threshold', '299.90'],
    ['shipping_pac_cost', '19.90'],
    ['shipping_sedex_cost', '34.90'],
    ['top_announcement', 'ENVIO PARA TODO O BRASIL • PERSONALIZAÇÃO COM NOME E NÚMERO • INSTAGRAM: @FANATICS.IMPORTS_OFC'],
    ['featured_coupon_code', 'FANATICS10'],
    ['featured_banner_text', 'GANHE 10% OFF NA SUA PRIMEIRA COMPRA COM O CUPOM'],
    ['custom_name_number_price', '0'],
    ['custom_patch_price', '15'],
    ['combo_2_discount_pct', '5'],
    ['combo_3_discount_pct', '10']
  ];

  for (const [k, v] of defaultSettings) {
    await dbRun(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`, [k, v]);
  }

  // Garante cupons promocionais iniciais se a tabela estiver vazia
  const couponCount = await dbGet(`SELECT COUNT(*) as total FROM coupons`);
  if (couponCount && Number(couponCount.total) === 0) {
    await dbRun(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_value, max_uses, active) VALUES (?, ?, ?, ?, ?, 1)`,
      ['FANATICS10', 'percent', 10, 0, 0]
    );
    await dbRun(
      `INSERT INTO coupons (code, discount_type, discount_value, min_order_value, max_uses, active) VALUES (?, ?, ?, ?, ?, 1)`,
      ['BEMVINDO15', 'fixed', 15, 120, 0]
    );
  }

  // Garante as 8 categorias oficiais
  for (const cat of DEFAULT_CATEGORIES) {
    await dbRun(`INSERT OR IGNORE INTO categories (name, slug, active) VALUES (?, ?, 1)`, [cat.name, cat.slug]);
  }

  // Insere produtos iniciais apenas se o catálogo estiver completamente vazio
  const countRow = await dbGet(`SELECT COUNT(*) as total FROM products`);
  if (countRow && Number(countRow.total) === 0) {
    const initialSeeds = [
      {
        name: 'Camisa Seleção Brasil Home 2026',
        description: 'Tecido respirável de alta performance com escudo bordado e acabamento oficial.',
        category: 'Camisas de futebol',
        image: generateDefaultSvg('#FACC15', '#00E676', 'BRASIL 26'),
        price: 189.9,
        promo_price: 149.9,
        sizes: ['P', 'M', 'G', 'GG', 'XG'],
        available: 1,
        customizable: 1,
        stock: 15
      },
      {
        name: 'Camisa Retrô Brasil 2002 Pentacampeão',
        description: 'Edição histórica comemorativa do Penta com detalhes clássicos e tecido macio.',
        category: 'Camisas retrô',
        image: generateDefaultSvg('#EAB308', '#16A34A', 'RETRÔ 2002'),
        price: 219.9,
        promo_price: 169.9,
        sizes: ['P', 'M', 'G', 'GG'],
        available: 1,
        customizable: 1,
        stock: 8
      },
      {
        name: 'Regata NBA Los Angeles Lakers Icon Edition',
        description: 'Regata Swingman com números aplicados e malha perfurada para máximo conforto.',
        category: 'NBA',
        image: generateDefaultSvg('#581C87', '#FACC15', 'NBA LAKERS'),
        price: 229.9,
        promo_price: 179.9,
        sizes: ['P', 'M', 'G', 'GG'],
        available: 1,
        customizable: 1,
        stock: 10
      },
      {
        name: 'Jersey NFL Kansas City Chiefs Home',
        description: 'Jersey oficial de futebol americano com numeração frontal e nas costas.',
        category: 'Futebol americano',
        image: generateDefaultSvg('#DC2626', '#FFFFFF', 'NFL CHIEFS'),
        price: 259.9,
        promo_price: null,
        sizes: ['M', 'G', 'GG', 'XG'],
        available: 1,
        customizable: 1,
        stock: 6
      },
      {
        name: 'Regata Treino Performance Black/Green',
        description: 'Regata esportiva dry-fit leve ideal para academia, corrida e treino funcional.',
        category: 'Regatas',
        image: generateDefaultSvg('#141414', '#00E676', 'DRY-FIT'),
        price: 119.9,
        promo_price: 89.9,
        sizes: ['P', 'M', 'G', 'GG'],
        available: 1,
        customizable: 0,
        stock: 20
      },
      {
        name: 'Kit Camisa e Bermuda Treino Europeu',
        description: 'Conjunto completo com camisa dry-fit e bermuda com bolsos e ajuste na cintura.',
        category: 'Kits camisa e bermuda',
        image: generateDefaultSvg('#0F172A', '#00E676', 'KIT TREINO'),
        price: 239.9,
        promo_price: 189.9,
        sizes: ['P', 'M', 'G', 'GG'],
        available: 1,
        customizable: 1,
        stock: 9
      },
      {
        name: 'Kit Infantil Seleção + Short (2 a 12 anos)',
        description: 'Conjunto infantil completo leve e confortável para os pequenos torcedores.',
        category: 'Camisas infantis',
        image: generateDefaultSvg('#2563EB', '#FFFFFF', 'KIDS 2026'),
        price: 159.9,
        promo_price: 129.9,
        sizes: ['16 (2-3a)', '20 (4-5a)', '24 (7-8a)', '28 (10-12a)'],
        available: 1,
        customizable: 1,
        stock: 12
      },
      {
        name: 'Camisa Real Madrid Manga Longa 2026',
        description: 'Versão manga longa com punhos canelados e tecnologia de controle térmico.',
        category: 'Manga longa',
        image: generateDefaultSvg('#1E293B', '#00E676', 'REAL 2026'),
        price: 219.9,
        promo_price: 174.9,
        sizes: ['P', 'M', 'G', 'GG'],
        available: 1,
        customizable: 1,
        stock: 7
      }
    ];

    for (const item of initialSeeds) {
      await dbRun(
        `INSERT INTO products (name, description, category, image, images, price, promo_price, sizes, available, customizable, stock)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          item.name,
          item.description,
          item.category,
          item.image,
          JSON.stringify([item.image]),
          item.price,
          item.promo_price,
          JSON.stringify(item.sizes),
          item.available,
          item.customizable,
          item.stock
        ]
      );
    }
    console.log('[DB SEED] 8 produtos iniciais cadastrados no catálogo.');
  }
}

module.exports = {
  db,
  pgPool,
  isPostgres,
  dbPath,
  dbRun,
  dbGet,
  dbAll,
  runInTransaction,
  initDatabase,
  generateDefaultSvg
};