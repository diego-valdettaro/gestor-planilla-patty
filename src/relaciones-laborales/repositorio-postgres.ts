import { and, asc, desc, eq, gte, lte, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import * as schema from "@/db/schema";
import { colaboradores, constanciasDePago, relacionesLaborales, versionesDePago } from "@/db/schema";
import { bloquearPeriodos, invalidarAprobacionesDeAsistencia, SIN_FIN } from "@/periodos/aprobaciones";

import { rangosDeVigenciaCorregidos, type AlmacenDeRelaciones, type CorreccionDeRelacion, type RelacionConPersona, type RepositorioDeRelacionesLaborales } from "./gestionar-relaciones-laborales";
import { vigenciasConfirmadas, type RelacionLaboral, type Vigencia } from "./vigencia";

type Db = NodePgDatabase<typeof schema>;

const columnas = {
  revision: relacionesLaborales.revision,
  id: relacionesLaborales.id,
  dni: relacionesLaborales.dni,
  ingreso: relacionesLaborales.ingreso,
  cese: relacionesLaborales.cese,
  ingresoConfirmadoEn: relacionesLaborales.ingresoConfirmadoEn,
  ceseConfirmadoEn: relacionesLaborales.ceseConfirmadoEn,
};

type Fila = { revision: number; id: string; dni: string; ingreso: string; cese: string | null; ingresoConfirmadoEn: Date | null; ceseConfirmadoEn: Date | null };

function aRelacion(fila: Fila): RelacionLaboral {
  return { revision: fila.revision, id: fila.id, dni: fila.dni, ingreso: fila.ingreso, cese: fila.cese, ingresoConfirmado: fila.ingresoConfirmadoEn !== null, ceseConfirmado: fila.ceseConfirmadoEn !== null };
}

class AlmacenPostgresDeRelaciones implements AlmacenDeRelaciones {
  constructor(protected readonly db: Db) {}

  async listarDelColaborador(dni: string): Promise<RelacionLaboral[]> {
    const filas = await this.db.select(columnas).from(relacionesLaborales).where(eq(relacionesLaborales.dni, dni)).orderBy(asc(relacionesLaborales.ingreso));
    return filas.map(aRelacion);
  }

  async buscar(id: string): Promise<RelacionLaboral | undefined> {
    const [fila] = await this.db.select(columnas).from(relacionesLaborales).where(eq(relacionesLaborales.id, id));
    return fila && aRelacion(fila);
  }

  async insertar({ dni, ingreso, responsableId }: { dni: string; ingreso: string; responsableId: string }): Promise<RelacionLaboral> {
    const [fila] = await this.db.insert(relacionesLaborales).values({ dni, ingreso, registradaPorId: responsableId }).returning(columnas);
    return aRelacion(fila);
  }

  async actualizarIngreso(id: string, ingreso: string): Promise<void> {
    await this.db.update(relacionesLaborales).set({ ingreso }).where(eq(relacionesLaborales.id, id));
  }

  async confirmarIngreso(id: string, responsableId: string, confirmadoEn: Date): Promise<void> {
    const [relacion] = await this.db.update(relacionesLaborales).set({ ingresoConfirmadoPorId: responsableId, ingresoConfirmadoEn: confirmadoEn })
      .where(eq(relacionesLaborales.id, id)).returning({ dni: relacionesLaborales.dni, ingreso: relacionesLaborales.ingreso, cese: relacionesLaborales.cese });
    await this.invalidarAprobaciones(relacion, "Se confirmó un ingreso");
  }

  async actualizarCese(id: string, cese: string): Promise<void> {
    await this.db.update(relacionesLaborales).set({ cese }).where(eq(relacionesLaborales.id, id));
  }

  async confirmarCese(id: string, responsableId: string, confirmadoEn: Date): Promise<void> {
    const [relacion] = await this.db.update(relacionesLaborales).set({ ceseConfirmadoPorId: responsableId, ceseConfirmadoEn: confirmadoEn })
      .where(eq(relacionesLaborales.id, id)).returning({ dni: relacionesLaborales.dni, ingreso: relacionesLaborales.ingreso, cese: relacionesLaborales.cese });
    await this.invalidarAprobaciones(relacion, "Se confirmó un cese");
  }

  async aplicarCorreccionConfirmada(correccion: CorreccionDeRelacion): Promise<void> {
    const rangos = rangosDeVigenciaCorregidos(correccion.antes, correccion.despues);
    for (const rango of rangos) {
      const [pagada] = await this.db.select({ mes: versionesDePago.mesDePago }).from(versionesDePago)
        .innerJoin(constanciasDePago, eq(constanciasDePago.mesDePago, versionesDePago.mesDePago))
        .where(and(lte(versionesDePago.corteInicio, rango.hasta), gte(versionesDePago.corteFin, rango.desde))).limit(1);
      if (pagada) throw new Error(`La corrección afecta el pago realizado confirmado de ${pagada.mes}. Requiere revisión de Finanzas; esta acción no modifica meses pagados.`);
      await invalidarAprobacionesDeAsistencia(this.db, { dnis: [correccion.antes.dni], ...rango, motivo: `Se corrigieron las fechas de la relación laboral: ${correccion.motivo}`, protegerFechasCerradas: true });
    }
    const [actual] = await this.db.select(columnas).from(relacionesLaborales).where(eq(relacionesLaborales.id, correccion.relacionId));
    if (!actual || actual.revision !== (correccion.antes.revision ?? 0) || actual.ingreso !== correccion.antes.ingreso || actual.cese !== correccion.antes.cese) throw new Error("La relación cambió. Recargue antes de corregirla.");
    const enRango = (columna: typeof schema.turnosPublicados.fecha) => or(...rangos.map(rango => and(gte(columna, rango.desde), lte(columna, rango.hasta))));
    const quedaFuera = (fecha: string) => fecha < correccion.despues.ingreso || Boolean(correccion.despues.ceseConfirmado && correccion.despues.cese && fecha > correccion.despues.cese);
    const marcas = await this.db.select({ fecha: schema.marcasCrudas.fecha }).from(schema.marcasCrudas).where(eq(schema.marcasCrudas.dni, correccion.antes.dni));
    const asistencias = await this.db.select({ fecha: schema.asistenciasEsperadas.fecha, estado: schema.asistenciasEsperadas.estado, entrada: schema.asistenciasEsperadas.entradaPropuesta, salida: schema.asistenciasEsperadas.salidaPropuesta }).from(schema.asistenciasEsperadas).where(eq(schema.asistenciasEsperadas.dni, correccion.antes.dni));
    const conDatos = [...new Set([...marcas.map(marca => marca.fecha), ...asistencias.filter(asistencia => asistencia.estado !== "pendiente" || asistencia.entrada || asistencia.salida).map(asistencia => asistencia.fecha)])].filter(fecha => rangos.some(rango => fecha >= rango.desde && fecha <= rango.hasta) && quedaFuera(fecha)).sort();
    if (conDatos.length) throw new Error(`La corrección dejaría marcas o asistencias registradas fuera de la relación laboral: ${conDatos.slice(0, 8).join(", ")}. Revise esos registros antes de corregir las fechas.`);
    const publicados = await this.db.select().from(schema.turnosPublicados).where(and(eq(schema.turnosPublicados.dni, correccion.antes.dni), enRango(schema.turnosPublicados.fecha)));
    await this.db.update(relacionesLaborales).set({ ingreso: correccion.despues.ingreso, cese: correccion.despues.cese, revision: correccion.despues.revision }).where(eq(relacionesLaborales.id, correccion.relacionId));
    const retirados = publicados.filter(publicado => quedaFuera(publicado.fecha) && publicado.motivoNoAsistencia !== "sin_relacion_laboral");
    if (retirados.length) {
      const { RepositorioPostgresDeTurnos } = await import("@/turnos/repositorio-postgres");
      const { celdaSinRelacionLaboral } = await import("@/turnos/semana-con-relacion-laboral");
      await new RepositorioPostgresDeTurnos(this.db).reemplazarSemanaPublicada(retirados.map(publicado => celdaSinRelacionLaboral(publicado.dni, publicado.fecha)), { id: correccion.responsableId, rol: "recursos_humanos" }, `Corrección de relación laboral: ${correccion.motivo}`);
    }
    await this.db.insert(schema.correccionesDeRelacionesLaborales).values({ relacionId: correccion.relacionId, revision: correccion.despues.revision!, antes: correccion.antes, despues: correccion.despues, motivo: correccion.motivo, responsableId: correccion.responsableId, registradaEn: correccion.registradaEn });
  }

  /** Confirmar un ingreso o un cese cambia quién entra en la población del grupo: invalida su aprobación (ADR 0012). */
  private async invalidarAprobaciones(relacion: { dni: string; ingreso: string; cese: string | null } | undefined, motivo: string): Promise<void> {
    if (!relacion) return;
    await invalidarAprobacionesDeAsistencia(this.db, { dnis: [relacion.dni], desde: relacion.ingreso, hasta: relacion.cese ?? SIN_FIN, motivo: `${motivo} de la relación laboral de ${relacion.dni}.` });
  }
}

/** Relaciones confirmadas de una persona como intervalos; las usan la publicación de horarios (también dentro de su transacción) y Pagos. */
export async function vigenciasConfirmadasDe(db: Pick<NodePgDatabase<typeof schema>, "select">, dni: string): Promise<Vigencia[]> {
  const filas = await db.select(columnas).from(relacionesLaborales).where(eq(relacionesLaborales.dni, dni));
  return vigenciasConfirmadas(filas.map(aRelacion));
}

export class RepositorioPostgresDeRelacionesLaborales extends AlmacenPostgresDeRelaciones implements RepositorioDeRelacionesLaborales {
  constructor(private readonly raiz: NodePgDatabase<typeof schema>) {
    super(raiz);
  }

  async buscarColaborador(dni: string) {
    const [colaborador] = await this.raiz.select({ dni: colaboradores.dni, nombre: colaboradores.nombre, grupo: colaboradores.grupo }).from(colaboradores).where(eq(colaboradores.dni, dni));
    return colaborador;
  }

  async listarConPersona(): Promise<RelacionConPersona[]> {
    const filas = await this.raiz.select({ ...columnas, nombre: colaboradores.nombre, grupo: colaboradores.grupo })
      .from(relacionesLaborales)
      .innerJoin(colaboradores, eq(colaboradores.dni, relacionesLaborales.dni))
      .orderBy(asc(colaboradores.nombre), desc(relacionesLaborales.ingreso));
    return filas.map((fila) => ({ ...aRelacion(fila), nombre: fila.nombre, grupo: fila.grupo }));
  }

  async listarCorrecciones(): Promise<CorreccionDeRelacion[]> {
    const filas = await this.raiz.select({ correccion: schema.correccionesDeRelacionesLaborales, responsable: schema.cuentasLocales.nombreUsuario }).from(schema.correccionesDeRelacionesLaborales)
      .innerJoin(schema.cuentasLocales, eq(schema.cuentasLocales.id, schema.correccionesDeRelacionesLaborales.responsableId)).orderBy(desc(schema.correccionesDeRelacionesLaborales.registradaEn));
    return filas.map(({ correccion, responsable }) => ({ responsable, relacionId: correccion.relacionId, antes: correccion.antes, despues: correccion.despues, motivo: correccion.motivo, responsableId: correccion.responsableId, registradaEn: correccion.registradaEn }));
  }

  async ejecutarSobreColaborador<T>(dni: string, operacion: (almacen: AlmacenDeRelaciones) => Promise<T>): Promise<T> {
    return this.raiz.transaction(async (tx) => {
      await bloquearPeriodos(tx);
      await tx.select({ id: colaboradores.id }).from(colaboradores).where(and(eq(colaboradores.dni, dni))).for("update");
      return operacion(new AlmacenPostgresDeRelaciones(tx));
    });
  }
}
