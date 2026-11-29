ALTER TABLE relaciones_laborales ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0);
CREATE TABLE correcciones_relaciones_laborales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  relacion_id uuid NOT NULL REFERENCES relaciones_laborales(id),
  revision integer NOT NULL CHECK (revision > 0),
  antes jsonb NOT NULL,
  despues jsonb NOT NULL,
  motivo text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 1 AND 500),
  responsable_id uuid NOT NULL REFERENCES cuentas_locales(id),
  registrada_en timestamptz NOT NULL,
  CONSTRAINT correcciones_relaciones_revision UNIQUE (relacion_id, revision)
);
CREATE FUNCTION conservar_correcciones_relaciones() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'El historial de correcciones de relaciones laborales es inmutable';
END;
$$;
CREATE TRIGGER correcciones_relaciones_inmutables BEFORE UPDATE OR DELETE ON correcciones_relaciones_laborales
FOR EACH ROW EXECUTE FUNCTION conservar_correcciones_relaciones();
