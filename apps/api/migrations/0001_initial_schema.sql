-- 0001_initial_schema.sql · TDD §7 complete schema for PostgreSQL 16.
-- Enums, aggregate tables, defaults, CHECKs, unique indexes, the four listed
-- indexes and closed-trip immutability. Applied by the numbered migration
-- runner inside a transaction (TDD §6); idempotency is tracked in
-- `schema_migrations`.

CREATE TYPE role AS ENUM ('admin', 'employee', 'driver');
CREATE TYPE trip_kind AS ENUM ('ruta', 'neveras', 'carros');
CREATE TYPE trip_status AS ENUM ('open', 'closed');

CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trucks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plate text NOT NULL UNIQUE,
  alias text,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role role NOT NULL,
  name text NOT NULL,
  email_enc bytea NOT NULL,
  email_bidx bytea NOT NULL UNIQUE,   -- AES-GCM ciphertext + blind index (TDD §9)
  phone_enc bytea,
  dni_enc bytea,
  password_hash text NOT NULL,
  default_truck_id uuid REFERENCES trucks,
  default_client_id uuid REFERENCES clients,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_clients (
  user_id uuid REFERENCES users ON DELETE CASCADE,
  client_id uuid REFERENCES clients,
  PRIMARY KEY (user_id, client_id)
);

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients,
  name text NOT NULL,
  entry_pos int NOT NULL
);

CREATE TABLE docks (
  facility_id uuid REFERENCES facilities ON DELETE CASCADE,
  code char(1) NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('dry', 'fresh', 'unload', 'office')),
  pos int NOT NULL,
  PRIMARY KEY (facility_id, code)
);

CREATE TABLE stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients,
  shop_code text NOT NULL,
  name text NOT NULL,
  address text,
  city text,
  lat double precision,
  lng double precision,
  phone text,
  opening text,
  has_wifi boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (client_id, shop_code)
);

CREATE TABLE plan_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES clients,
  truck_id uuid REFERENCES trucks,
  name text NOT NULL,
  route_no int
);

CREATE TABLE plan_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES plan_templates ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 1 AND 6),
  shift char(1) NOT NULL CHECK (shift IN ('M', 'T')),
  position smallint NOT NULL,
  kind trip_kind NOT NULL DEFAULT 'ruta',
  load_label text
);

CREATE TABLE plan_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_trip_id uuid NOT NULL REFERENCES plan_trips ON DELETE CASCADE,
  position smallint NOT NULL,
  store_id uuid NOT NULL REFERENCES stores,
  types text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE trips (
  id uuid PRIMARY KEY,                -- client generated (UUIDv7)
  client_id uuid NOT NULL REFERENCES clients,
  driver_id uuid NOT NULL REFERENCES users,
  truck_id uuid NOT NULL REFERENCES trucks,
  trip_date date NOT NULL,
  shift char(1) CHECK (shift IN ('M', 'T')),
  kind trip_kind NOT NULL DEFAULT 'ruta',
  load_label text,
  status trip_status NOT NULL DEFAULT 'open',
  km_start int NOT NULL,
  km_end int,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  version int NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (km_end IS NULL OR km_end >= km_start),
  CHECK ((status = 'closed') = (km_end IS NOT NULL))
);

CREATE TABLE trip_stops (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
  position smallint NOT NULL,
  store_id uuid NOT NULL REFERENCES stores,
  types text[] NOT NULL DEFAULT '{}',
  carts smallint NOT NULL DEFAULT 0,
  done boolean NOT NULL DEFAULT false,
  note_enc bytea
);

CREATE TABLE trip_stop_docks (
  trip_stop_id uuid REFERENCES trip_stops ON DELETE CASCADE,
  dock char(1) NOT NULL,
  carts smallint NOT NULL CHECK (carts >= 0),
  PRIMARY KEY (trip_stop_id, dock)
);

CREATE TABLE refuels (
  id uuid PRIMARY KEY,
  driver_id uuid NOT NULL REFERENCES users,
  truck_id uuid NOT NULL REFERENCES trucks,
  refuel_date date NOT NULL,
  km int NOT NULL,
  liters numeric(7, 2) NOT NULL CHECK (liters > 0)
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  diff jsonb
);

-- Listed indexes (TDD §7).
CREATE UNIQUE INDEX one_open_trip_per_driver ON trips (driver_id) WHERE status = 'open';
CREATE INDEX trips_driver_date_idx ON trips (driver_id, trip_date);
CREATE INDEX trip_stops_trip_position_idx ON trip_stops (trip_id, position);
CREATE INDEX stores_client_name_lower_idx ON stores (client_id, lower(name));
CREATE INDEX refuels_truck_date_idx ON refuels (truck_id, refuel_date);

-- Closed-trip immutability (TDD §7): a closed trip, its stops and their dock
-- rows can no longer be modified or deleted, by any role or code path
-- (ADR-007: un viaje cerrado no se modifica).
CREATE FUNCTION trips_closed_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'closed trips are immutable (trip %, operation %)', OLD.id, TG_OP;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION trip_stops_closed_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  affected_trip uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    affected_trip := OLD.trip_id;
  ELSE
    affected_trip := NEW.trip_id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM trips WHERE id = affected_trip AND status = 'closed'
  ) THEN
    RAISE EXCEPTION 'trip % is closed: its stops are immutable', affected_trip;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION trip_stop_docks_closed_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  affected_trip uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT ts.trip_id INTO affected_trip FROM trip_stops ts WHERE ts.id = OLD.trip_stop_id;
  ELSE
    SELECT ts.trip_id INTO affected_trip FROM trip_stops ts WHERE ts.id = NEW.trip_stop_id;
  END IF;
  IF affected_trip IS NOT NULL AND EXISTS (
    SELECT 1 FROM trips WHERE id = affected_trip AND status = 'closed'
  ) THEN
    RAISE EXCEPTION 'trip % is closed: its stops are immutable', affected_trip;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trips_closed_immutable
  BEFORE UPDATE OR DELETE ON trips
  FOR EACH ROW EXECUTE FUNCTION trips_closed_immutable();

CREATE TRIGGER trip_stops_closed_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON trip_stops
  FOR EACH ROW EXECUTE FUNCTION trip_stops_closed_immutable();

CREATE TRIGGER trip_stop_docks_closed_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON trip_stop_docks
  FOR EACH ROW EXECUTE FUNCTION trip_stop_docks_closed_immutable();
