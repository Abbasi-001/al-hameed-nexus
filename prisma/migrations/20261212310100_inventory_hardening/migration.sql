-- Review hardening: a balance may not exceed what the application can read back (Int thousandths), and a material's unit is frozen by the database once stock has moved.
CREATE OR REPLACE FUNCTION nexus_stock_guard() RETURNS trigger AS $$
DECLARE is_active boolean; bal bigint;
BEGIN
  SELECT "active" INTO is_active FROM "Material" WHERE "id" = NEW."materialId" FOR UPDATE;
  IF is_active IS NULL THEN RAISE EXCEPTION 'Material not found' USING ERRCODE = 'foreign_key_violation'; END IF;
  IF NOT is_active THEN RAISE EXCEPTION 'This material is inactive' USING ERRCODE = 'restrict_violation'; END IF;
  SELECT COALESCE(SUM("delta"), 0) INTO bal FROM "StockMovement" WHERE "materialId" = NEW."materialId";
  IF bal + NEW."delta" < 0 THEN RAISE EXCEPTION 'Not enough stock' USING ERRCODE = 'restrict_violation'; END IF;
  IF bal + NEW."delta" > 2000000000 THEN RAISE EXCEPTION 'Stock quantity too large' USING ERRCODE = 'restrict_violation'; END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;

CREATE OR REPLACE FUNCTION nexus_material_unit_frozen() RETURNS trigger AS $$
BEGIN
  IF NEW."unit" <> OLD."unit" AND EXISTS (SELECT 1 FROM "StockMovement" WHERE "materialId" = OLD."id") THEN
    RAISE EXCEPTION 'The unit of a material cannot change after stock has moved' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp;
CREATE TRIGGER material_unit_frozen BEFORE UPDATE ON "Material" FOR EACH ROW EXECUTE FUNCTION nexus_material_unit_frozen();