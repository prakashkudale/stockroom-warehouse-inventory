CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS members (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'STAFF')),
  PRIMARY KEY (organization_id, user_id)
) STRICT;

CREATE INDEX IF NOT EXISTS members_by_user ON members (user_id, organization_id);

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  city TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  request_id TEXT NOT NULL,
  archived_at INTEGER,
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, request_id)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS active_warehouse_code
  ON warehouses (organization_id, code) WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS warehouse_access (
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  PRIMARY KEY (organization_id, user_id, warehouse_id),
  FOREIGN KEY (organization_id, user_id) REFERENCES members(organization_id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, warehouse_id) REFERENCES warehouses(organization_id, id)
) STRICT;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS master_cache_versions (
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  table_name TEXT NOT NULL CHECK(table_name IN ('categories','suppliers','units')),
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(organization_id,table_name)
) STRICT;

CREATE TABLE IF NOT EXISTS registrations (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  organization_name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS password_resets (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  email TEXT NOT NULL,
  name TEXT,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MANAGER', 'STAFF')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  cancelled_at INTEGER
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS pending_invitation_email
  ON invitations (organization_id, email) WHERE accepted_at IS NULL AND cancelled_at IS NULL;

CREATE TABLE IF NOT EXISTS invitation_access (
  invitation_id TEXT NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  PRIMARY KEY (invitation_id, warehouse_id)
) STRICT;

CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY,
  organization_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,name_key),
  UNIQUE(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,name_key),
  UNIQUE(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,name_key),
  UNIQUE(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(organization_id,name_key),
  UNIQUE(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  category TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id),
  price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
  supplier TEXT NOT NULL,
  supplier_id TEXT REFERENCES suppliers(id),
  unit_id TEXT REFERENCES units(id),
  creation_warehouse_id TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  request_id TEXT NOT NULL,
  UNIQUE(organization_id, code),
  UNIQUE(organization_id, request_id),
  UNIQUE(organization_id, id)
) STRICT;

CREATE TABLE IF NOT EXISTS product_warehouses (
  organization_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  archived_at INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(organization_id, product_id, warehouse_id),
  FOREIGN KEY(organization_id, product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id, warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS warehouse_stock (
  organization_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli BETWEEN 0 AND 999999999999),
  minimum_milli INTEGER NOT NULL CHECK(minimum_milli BETWEEN 0 AND 999999999999),
  reserved_milli INTEGER NOT NULL DEFAULT 0 CHECK(reserved_milli>=0 AND reserved_milli<=quantity_milli),
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(organization_id,warehouse_id,product_id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('RECEIVE','OUT')),
  arrival_source TEXT CHECK(arrival_source IN ('CUSTOMER_RETURN','OTHER')),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  before_milli INTEGER NOT NULL,
  after_milli INTEGER NOT NULL CHECK(after_milli BETWEEN 0 AND 999999999999),
  reason TEXT NOT NULL,
  reference TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  destination_id TEXT NOT NULL CHECK(destination_id<>source_id),
  product_id TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  source_before INTEGER NOT NULL,
  source_after INTEGER NOT NULL CHECK(source_after>=0),
  destination_before INTEGER NOT NULL,
  destination_after INTEGER NOT NULL CHECK(destination_after<=999999999999),
  opening_quantity INTEGER,
  opening_minimum INTEGER,
  source_name TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  reference TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,source_id) REFERENCES warehouses(organization_id,id),
  FOREIGN KEY(organization_id,destination_id) REFERENCES warehouses(organization_id,id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS stock_corrections (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  before_milli INTEGER NOT NULL,
  counted_milli INTEGER NOT NULL CHECK(counted_milli BETWEEN 0 AND 999999999999),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli<>0),
  reason TEXT NOT NULL,
  reference TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS bulk_count_jobs (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  warehouse_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  reference TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','RUNNING','COMPLETED')),
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;
CREATE INDEX IF NOT EXISTS bulk_count_jobs_by_warehouse ON bulk_count_jobs(organization_id,warehouse_id,created_at DESC);

CREATE TABLE IF NOT EXISTS bulk_count_rows (
  job_id TEXT NOT NULL REFERENCES bulk_count_jobs(id),
  row_number INTEGER NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  before_milli INTEGER NOT NULL,
  reserved_milli INTEGER NOT NULL,
  counted_milli INTEGER NOT NULL,
  expected_revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','SUCCEEDED','SKIPPED','FAILED')),
  error TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(job_id,row_number)
) STRICT;

CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  number INTEGER NOT NULL,
  warehouse_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','CONFIRMED','RECEIVED','CANCELLED')),
  reference TEXT NOT NULL,
  notes TEXT NOT NULL,
  total_cents INTEGER NOT NULL CHECK(total_cents>=0),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  creation_payload TEXT NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,number),
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id),
  FOREIGN KEY(organization_id,supplier_id) REFERENCES suppliers(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  order_id TEXT NOT NULL REFERENCES purchase_orders(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES units(id),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  price_cents INTEGER NOT NULL CHECK(price_cents>=0),
  total_cents INTEGER NOT NULL CHECK(total_cents>=0),
  PRIMARY KEY(order_id,product_id)
) STRICT;

CREATE INDEX IF NOT EXISTS purchase_orders_by_warehouse ON purchase_orders(organization_id,warehouse_id,status);
CREATE INDEX IF NOT EXISTS purchase_lines_by_product ON purchase_order_lines(product_id,order_id);

CREATE TABLE IF NOT EXISTS purchase_receipts (
  order_id TEXT PRIMARY KEY REFERENCES purchase_orders(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS purchase_receipt_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES purchase_receipts(order_id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  before_milli INTEGER NOT NULL,
  after_milli INTEGER NOT NULL,
  UNIQUE(order_id,product_id)
) STRICT;

CREATE TABLE IF NOT EXISTS sales_orders (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  number INTEGER NOT NULL,
  warehouse_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','CONFIRMED','SHIPPED','CANCELLED')),
  reference TEXT NOT NULL,
  notes TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  creation_payload TEXT NOT NULL,
  UNIQUE(organization_id,id),
  UNIQUE(organization_id,number),
  UNIQUE(organization_id,request_id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id),
  FOREIGN KEY(organization_id,customer_id) REFERENCES customers(organization_id,id)
) STRICT;

CREATE TABLE IF NOT EXISTS sales_order_lines (
  order_id TEXT NOT NULL REFERENCES sales_orders(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  unit_name TEXT NOT NULL,
  unit_id TEXT NOT NULL REFERENCES units(id),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  PRIMARY KEY(order_id,product_id)
) STRICT;
CREATE INDEX IF NOT EXISTS sales_orders_by_warehouse ON sales_orders(organization_id,warehouse_id,status);
CREATE INDEX IF NOT EXISTS sales_lines_by_product ON sales_order_lines(product_id,order_id);

CREATE TABLE IF NOT EXISTS sales_shipments (
  order_id TEXT PRIMARY KEY REFERENCES sales_orders(id),
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS sales_shipment_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES sales_shipments(order_id),
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli>0),
  before_milli INTEGER NOT NULL,
  after_milli INTEGER NOT NULL,
  UNIQUE(order_id,product_id)
) STRICT;

CREATE TABLE IF NOT EXISTS stock_history (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL CHECK(quantity_milli BETWEEN 0 AND 999999999999),
  minimum_milli INTEGER NOT NULL,
  unit_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  product_code TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL,
  UNIQUE(organization_id,request_id),
  UNIQUE(organization_id,warehouse_id,product_id),
  FOREIGN KEY(organization_id,product_id) REFERENCES products(organization_id,id),
  FOREIGN KEY(organization_id,warehouse_id) REFERENCES warehouses(organization_id,id)
) STRICT;
