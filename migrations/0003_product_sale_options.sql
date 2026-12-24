ALTER TABLE products ADD COLUMN sale_method TEXT NOT NULL DEFAULT 'piece' CHECK(sale_method IN('weight','piece','pack'));
ALTER TABLE products ADD COLUMN min_qty REAL NOT NULL DEFAULT 1 CHECK(min_qty>=0);
ALTER TABLE products ADD COLUMN max_qty REAL NOT NULL DEFAULT 0 CHECK(max_qty>=0);
