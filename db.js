'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'trip.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS trip (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT 'Our next trip',
  destination TEXT DEFAULT '',
  start_date TEXT DEFAULT '',
  end_date TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  currency TEXT DEFAULT 'EUR',
  map_lat REAL,
  map_lng REAL,
  map_zoom INTEGER
);
INSERT OR IGNORE INTO trip (id) VALUES (1);

CREATE TABLE IF NOT EXISTS day_notes (
  date TEXT PRIMARY KEY,
  title TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS schedule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT DEFAULT '',
  end_time TEXT DEFAULT '',
  title TEXT NOT NULL,
  category TEXT DEFAULT 'activity',
  location TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  url TEXT DEFAULT '',
  created_by TEXT,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS mood (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'note',
  image TEXT DEFAULT '',
  url TEXT DEFAULT '',
  text TEXT DEFAULT '',
  color TEXT DEFAULT '#fde68a',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  category TEXT DEFAULT 'restaurant',
  status TEXT DEFAULT 'want',
  price TEXT DEFAULT '',
  rating INTEGER DEFAULT 0,
  address TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  url TEXT DEFAULT '',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  notes TEXT DEFAULT '',
  url TEXT DEFAULT '',
  votes TEXT DEFAULT '[]',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS packing (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  who TEXT DEFAULT '',
  done INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  paid_by TEXT DEFAULT '',
  split_between TEXT DEFAULT '[]',
  date TEXT DEFAULT '',
  category TEXT DEFAULT 'other',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

module.exports = { db, DATA_DIR };
