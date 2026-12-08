-- Prevent duplicate barcodes and store checkout payment details.
-- Safe to re-run: columns use IF NOT EXISTS and the trigger is replaced.

-- ============================================
-- PAYMENT DETAILS ON SALES
-- ============================================
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "paymentReference" TEXT;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "amountPaid" NUMERIC(15,2);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "changeDue" NUMERIC(15,2);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "mobileNetwork" TEXT;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "mobileNumber" TEXT;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS "cardLast4" TEXT;

-- Fast, case-insensitive barcode lookup inside a store.
CREATE INDEX IF NOT EXISTS idx_products_store_barcode_key
  ON products (store_id, lower(btrim(barcode)));

-- ============================================
-- UNIQUE BARCODES (per store, case-insensitive)
-- ============================================
-- Existing duplicates are left untouched. New products (and edits that
-- change a barcode) are rejected when they would collide with a live product.
CREATE OR REPLACE FUNCTION enforce_unique_product_barcode()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  conflict_name text;
  existing_barcode text;
  existing_store uuid;
BEGIN
  IF coalesce(NEW.deleted, false) THEN
    RETURN NEW;
  END IF;

  -- The sync layer upserts, so an edit reaches us as INSERT ... ON CONFLICT.
  -- If this id already exists with the same barcode, the code is unchanged.
  IF NEW.id IS NOT NULL THEN
    SELECT barcode, store_id INTO existing_barcode, existing_store
    FROM products
    WHERE id = NEW.id;

    IF FOUND
       AND existing_barcode IS NOT DISTINCT FROM NEW.barcode
       AND existing_store IS NOT DISTINCT FROM NEW.store_id THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Also allow plain UPDATEs that keep the same barcode.
  IF TG_OP = 'UPDATE'
     AND NEW.barcode IS NOT DISTINCT FROM OLD.barcode
     AND NEW.store_id IS NOT DISTINCT FROM OLD.store_id THEN
    RETURN NEW;
  END IF;

  IF NEW.barcode IS NULL OR btrim(NEW.barcode) = '' THEN
    RETURN NEW;
  END IF;

  SELECT name INTO conflict_name
  FROM products
  WHERE store_id = NEW.store_id
    AND id <> NEW.id
    AND coalesce(deleted, false) = false
    AND lower(btrim(barcode)) = lower(btrim(NEW.barcode))
  LIMIT 1;

  IF conflict_name IS NOT NULL THEN
    RAISE EXCEPTION 'Barcode % is already used by "%"', btrim(NEW.barcode), conflict_name
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_unique_barcode ON products;
CREATE TRIGGER trg_products_unique_barcode
  BEFORE INSERT OR UPDATE OF barcode, store_id ON products
  FOR EACH ROW
  EXECUTE FUNCTION enforce_unique_product_barcode();
