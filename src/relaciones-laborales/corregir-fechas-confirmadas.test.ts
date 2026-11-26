import { describe, expect, it } from "vitest";
import { crearRepositorioEnMemoria, ANA } from "./repositorio-en-memoria";
import { registrarIngreso, confirmarIngreso, corregirFechasConfirmadas } from "./gestionar-relaciones-laborales";

const actor = { id: "rrhh", rol: "recursos_humanos" as const };

describe("corrección de fechas confirmadas", () => {
  it("corrige con motivo, conserva la confirmación y registra antes/después", async () => {
    const contexto = crearRepositorioEnMemoria();
    const relacion = await registrarIngreso(contexto.repositorio, actor, { dni: ANA, ingreso: "2026-01-01" });
    await confirmarIngreso(contexto.repositorio, actor, relacion.id);

    await corregirFechasConfirmadas(contexto.repositorio, actor, {
      relacionId: relacion.id, ingreso: "2026-01-02", cese: null, motivo: "Error de digitación", revisionEsperada: 0,
    });

    expect(await contexto.repositorio.buscar(relacion.id)).toMatchObject({ ingreso: "2026-01-02", ingresoConfirmado: true, revision: 1 });
    expect(contexto.correcciones).toMatchObject([{ motivo: "Error de digitación", responsableId: "rrhh", antes: { ingreso: "2026-01-01" }, despues: { ingreso: "2026-01-02" } }]);
  });
});
