ALTER TABLE "BoqItem"
  ADD COLUMN "quantityBasis" TEXT NOT NULL DEFAULT 'TOTAL',
  ADD COLUMN "orderAllocations" JSONB;

-- BoQ is read through the authenticated application server, not the public Data API.
ALTER TABLE "BoqItem" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "BoqItem" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON TABLE "BoqItem" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON TABLE "BoqItem" FROM authenticated;
  END IF;
END $$;

ALTER TABLE "BoqItem" ADD CONSTRAINT "BoqItem_quantity_basis_check" CHECK (
  ("quantityBasis" = 'TOTAL' AND "orderAllocations" IS NULL)
  OR ("quantityBasis" = 'PER_ORDER_UNIT'
      AND "orderAllocations" IS NOT NULL
      AND jsonb_typeof("orderAllocations") = 'array'
      AND jsonb_array_length("orderAllocations") BETWEEN 1 AND 200)
);

-- Existing Approved/Superseded item immutability also protects the new columns.
-- Legacy rows keep their original total quantities; there is no data rescaling.

CREATE FUNCTION validate_boq_order_allocations() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE allocation jsonb; project_id text; package_id text;
  seen text[] := ARRAY[]::text[]; order_qty numeric; per_unit numeric; contribution numeric; total numeric := 0;
BEGIN
  IF NEW."quantityBasis" = 'TOTAL' THEN RETURN NEW; END IF;
  SELECT "projectId" INTO project_id FROM "Boq" WHERE id = NEW."boqId";
  IF jsonb_typeof(NEW."orderAllocations") IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Order allocations must be an array';
  END IF;
  FOR allocation IN SELECT value FROM jsonb_array_elements(NEW."orderAllocations") LOOP
    IF jsonb_typeof(allocation) IS DISTINCT FROM 'object'
      OR jsonb_typeof(allocation->'packageId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(allocation->'packageCode') IS DISTINCT FROM 'string'
      OR jsonb_typeof(allocation->'packageName') IS DISTINCT FROM 'string'
      OR jsonb_typeof(allocation->'packageUnit') IS DISTINCT FROM 'string'
      OR jsonb_typeof(allocation->'orderQuantity') IS DISTINCT FROM 'string'
      OR jsonb_typeof(allocation->'quantityPerUnit') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Invalid order allocation snapshot';
    END IF;
    package_id := allocation->>'packageId';
    IF package_id = ANY(seen) OR NOT EXISTS (
      SELECT 1 FROM "ProjectPackage" WHERE id = package_id AND "projectId" = project_id
    ) THEN RAISE EXCEPTION 'Order allocation must refer to one unique order in the same project'; END IF;
    seen := array_append(seen, package_id);
    IF NOT (allocation->>'orderQuantity' ~ '^\d{1,14}(\.\d{1,4})?$')
      OR NOT (allocation->>'quantityPerUnit' ~ '^\d{1,14}(\.\d{1,4})?$')
      OR length(allocation->>'packageCode') NOT BETWEEN 1 AND 80
      OR length(allocation->>'packageName') NOT BETWEEN 1 AND 200
      OR length(allocation->>'packageUnit') NOT BETWEEN 1 AND 32 THEN
      RAISE EXCEPTION 'Invalid order allocation quantities or identity';
    END IF;
    order_qty := (allocation->>'orderQuantity')::numeric;
    per_unit := (allocation->>'quantityPerUnit')::numeric;
    contribution := order_qty * per_unit;
    IF order_qty <= 0 OR per_unit <= 0 OR contribution <> trunc(contribution,4) THEN
      RAISE EXCEPTION 'Order requirement must be positive and exact to four decimals';
    END IF;
    total := total + contribution;
  END LOOP;
  IF total <> NEW.quantity OR total <= 0 OR total > 99999999999999.9999 THEN
    RAISE EXCEPTION 'BoQ total requirement does not match its order allocation snapshots';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION validate_boq_order_allocations() FROM PUBLIC;
CREATE TRIGGER "BoqItem_order_allocations_guard"
BEFORE INSERT OR UPDATE ON "BoqItem"
FOR EACH ROW EXECUTE FUNCTION validate_boq_order_allocations();

CREATE INDEX "BoqItem_order_allocations_idx" ON "BoqItem" USING GIN ("orderAllocations" jsonb_path_ops)
WHERE "quantityBasis" = 'PER_ORDER_UNIT';

CREATE FUNCTION protect_project_order_unit_history() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.unit = OLD.unit THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM "BoqItem" WHERE "quantityBasis" = 'PER_ORDER_UNIT'
      AND "orderAllocations" @> jsonb_build_array(jsonb_build_object('packageId', OLD.id))
  ) THEN RAISE EXCEPTION 'Order unit and identity history are referenced by BoQ revisions'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION protect_project_order_unit_history() FROM PUBLIC;
CREATE TRIGGER "ProjectPackage_order_unit_guard"
BEFORE UPDATE OF unit OR DELETE ON "ProjectPackage"
FOR EACH ROW EXECUTE FUNCTION protect_project_order_unit_history();
