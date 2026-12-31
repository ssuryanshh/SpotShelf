-- SpotShelf NeonDB (Lakebase Postgres) Schema
-- Run via `node scripts/migrate.mjs` (uses DATABASE_URL_UNPOOLED).
-- Note: RLS is intentionally disabled on tables read by Neon Realtime;
-- authorization is enforced strictly via Neon Auth JWT + WHERE user_id = $1.

CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  original_filename TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,

  place_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  distance_bucket TEXT NOT NULL DEFAULT 'unknown',
  area TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  estimated_distance_km INTEGER,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  instagram_handle TEXT NOT NULL DEFAULT '',
  must_try TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  price_tier TEXT NOT NULL DEFAULT '',
  best_time TEXT NOT NULL DEFAULT '',
  tags TEXT[] NOT NULL DEFAULT '{}',

  -- "Don't waste a trip" alerts, budget, travel time & contact
  closed_days TEXT[] NOT NULL DEFAULT '{}',
  open_window TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL DEFAULT '',
  is_free BOOLEAN NOT NULL DEFAULT FALSE,
  budget_note TEXT NOT NULL DEFAULT '',
  travel_time TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  screenshot_kind TEXT NOT NULL DEFAULT 'single_place',

  status TEXT NOT NULL DEFAULT 'want',
  favorite BOOLEAN NOT NULL DEFAULT FALSE,
  rating INTEGER NOT NULL DEFAULT 0,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  is_not_a_place BOOLEAN NOT NULL DEFAULT FALSE,
  confidence TEXT NOT NULL DEFAULT 'high',
  review_reason TEXT NOT NULL DEFAULT '',

  -- Neon Object Storage key (private bucket `uploads`) + optional public URL
  has_image BOOLEAN NOT NULL DEFAULT FALSE,
  image_key TEXT,
  image_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'screenshot',
  merged_count INTEGER NOT NULL DEFAULT 1,
  source_filenames TEXT[] NOT NULL DEFAULT '{}',

  scan_status TEXT NOT NULL DEFAULT 'done',
  scan_error TEXT NOT NULL DEFAULT '',
  scanned_at BIGINT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE
);

-- Ensure columns exist if upgrading an older schema
ALTER TABLE places ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE places ADD COLUMN IF NOT EXISTS image_key TEXT;
ALTER TABLE places ADD COLUMN IF NOT EXISTS is_free BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE places ADD COLUMN IF NOT EXISTS budget_note TEXT NOT NULL DEFAULT '';
ALTER TABLE places ADD COLUMN IF NOT EXISTS travel_time TEXT NOT NULL DEFAULT '';
ALTER TABLE places ADD COLUMN IF NOT EXISTS contact_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE places ADD COLUMN IF NOT EXISTS screenshot_kind TEXT NOT NULL DEFAULT 'single_place';
ALTER TABLE places DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_places_user_id ON places (user_id);
CREATE INDEX IF NOT EXISTS idx_places_updated_at ON places (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_places_file_hash ON places (file_hash);

CREATE TABLE IF NOT EXISTS trip_lists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  emoji TEXT NOT NULL DEFAULT '🗺️',
  place_ids TEXT[] NOT NULL DEFAULT '{}',
  snapshot_json JSONB,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

ALTER TABLE trip_lists ADD COLUMN IF NOT EXISTS user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE trip_lists DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_trip_lists_slug ON trip_lists (slug);
CREATE INDEX IF NOT EXISTS idx_trip_lists_user_id ON trip_lists (user_id);

-- Movies, Series & Books shelf items (tiny text rows; covers are free external URLs!)
CREATE TABLE IF NOT EXISTS media_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  shelf TEXT NOT NULL, -- 'movies' | 'books'
  file_hash TEXT NOT NULL,
  original_filename TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,

  title TEXT NOT NULL,
  creator TEXT NOT NULL DEFAULT '',
  format TEXT NOT NULL DEFAULT 'other',
  genre TEXT NOT NULL DEFAULT '',
  year INTEGER,
  length_label TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  hook TEXT NOT NULL DEFAULT '',
  cover_url TEXT NOT NULL DEFAULT '',

  status TEXT NOT NULL DEFAULT 'queue',
  favorite BOOLEAN NOT NULL DEFAULT FALSE,
  rating INTEGER NOT NULL DEFAULT 0,
  verdict TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  tags TEXT[] NOT NULL DEFAULT '{}',

  merged_count INTEGER NOT NULL DEFAULT 1,
  instagram_handle TEXT NOT NULL DEFAULT '',
  scan_status TEXT NOT NULL DEFAULT 'done',
  scan_error TEXT NOT NULL DEFAULT '',
  scanned_at BIGINT,
  public_rating DOUBLE PRECISION,
  rating_source TEXT NOT NULL DEFAULT '',
  imdb_id TEXT NOT NULL DEFAULT ''
);

ALTER TABLE media_items ADD COLUMN IF NOT EXISTS public_rating DOUBLE PRECISION;
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS rating_source TEXT NOT NULL DEFAULT '';
ALTER TABLE media_items ADD COLUMN IF NOT EXISTS imdb_id TEXT NOT NULL DEFAULT '';
ALTER TABLE media_items DISABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_media_items_user_shelf ON media_items (user_id, shelf);
CREATE INDEX IF NOT EXISTS idx_media_items_updated_at ON media_items (updated_at DESC);

-- Tiny deletion tombstones (~60 bytes/row) so deleting on one device never gets
-- resurrected by another device syncing stale IndexedDB rows.
CREATE TABLE IF NOT EXISTS deleted_ids (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  deleted_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, id)
);

ALTER TABLE deleted_ids DISABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_deleted_ids_user ON deleted_ids (user_id);
