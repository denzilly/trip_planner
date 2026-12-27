'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

// planner.db holds users and any number of trips. (Older single-trip versions used trip.db, which is left untouched.)
const db = new DatabaseSync(path.join(DATA_DIR, 'planner.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

const trip = 'trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE';

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  destination TEXT DEFAULT '',
  start_date TEXT DEFAULT '',
  end_date TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  currency TEXT DEFAULT 'EUR',
  invite_code TEXT NOT NULL UNIQUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS members (
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);

CREATE TABLE IF NOT EXISTS day_notes (
  ${trip},
  date TEXT NOT NULL,
  title TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  PRIMARY KEY (trip_id, date)
);

-- Everything planned on a day: kind = stay | activity | food | info.
-- A stay runs from date (check-in) to end_date (check-out).
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  kind TEXT NOT NULL DEFAULT 'activity',
  date TEXT NOT NULL,
  end_date TEXT DEFAULT '',
  time TEXT DEFAULT '',
  end_time TEXT DEFAULT '',
  title TEXT NOT NULL,
  category TEXT DEFAULT '',
  location TEXT DEFAULT '',
  url TEXT DEFAULT '',
  booking_ref TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS items_trip ON items(trip_id, date);

CREATE TABLE IF NOT EXISTS flights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  airline TEXT DEFAULT '',
  flight_no TEXT DEFAULT '',
  from_place TEXT NOT NULL,
  to_place TEXT NOT NULL,
  depart_date TEXT NOT NULL,
  depart_time TEXT DEFAULT '',
  arrive_date TEXT DEFAULT '',
  arrive_time TEXT DEFAULT '',
  booking_ref TEXT DEFAULT '',
  travellers TEXT DEFAULT '[]',
  url TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS flights_trip ON flights(trip_id);

CREATE TABLE IF NOT EXISTS mood (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  kind TEXT NOT NULL DEFAULT 'note',
  image TEXT DEFAULT '',
  url TEXT DEFAULT '',
  text TEXT DEFAULT '',
  color TEXT DEFAULT '#fde68a',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS mood_trip ON mood(trip_id);
CREATE INDEX IF NOT EXISTS mood_image ON mood(image);

CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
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
CREATE INDEX IF NOT EXISTS places_trip ON places(trip_id);

CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  text TEXT NOT NULL,
  notes TEXT DEFAULT '',
  url TEXT DEFAULT '',
  votes TEXT DEFAULT '[]',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ideas_trip ON ideas(trip_id);

CREATE TABLE IF NOT EXISTS packing (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  text TEXT NOT NULL,
  who TEXT DEFAULT '',
  done INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS packing_trip ON packing(trip_id);

-- Things to sort out before or during the trip. who = person it's assigned to ('' = anyone).
-- day = trip day it belongs to ('' = none), separate from the due date.
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  text TEXT NOT NULL,
  who TEXT DEFAULT '',
  due_date TEXT DEFAULT '',
  day TEXT DEFAULT '',
  done INTEGER DEFAULT 0,
  done_by TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  url TEXT DEFAULT '',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS todos_trip ON todos(trip_id);

-- Tickets, PDFs etc. attached to a day. file = random name in uploads/, name = what the user called it.
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  date TEXT NOT NULL,
  file TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER DEFAULT 0,
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS files_trip ON files(trip_id, date);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ${trip},
  description TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  paid_by TEXT DEFAULT '',
  split_between TEXT DEFAULT '[]',
  date TEXT DEFAULT '',
  category TEXT DEFAULT 'other',
  created_by TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS expenses_trip ON expenses(trip_id);
`);

// Columns added after the first release: CREATE TABLE IF NOT EXISTS won't add them to an existing database.
if (!db.prepare('PRAGMA table_info(todos)').all().some((c) => c.name === 'day')) {
  db.exec("ALTER TABLE todos ADD COLUMN day TEXT DEFAULT ''");
}

module.exports = { db, DATA_DIR };
