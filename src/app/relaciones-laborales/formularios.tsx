"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";

import type { RelacionConPersona } from "@/relaciones-laborales/gestionar-relaciones-laborales";
import { formatearFechaDeRelacion } from "@/relaciones-laborales/vigencia";
import { confirmarCeseDesdeFormulario, confirmarIngresoDesdeFormulario, corregirIngresoDesdeFormulario, corregirRelacionConfirmadaDesdeFormulario, registrarCeseDesdeFormulario, registrarIngresoDesdeFormulario, type EstadoDeFormularioDeRelacionLaboral } from "./actions";

const estadoInicial: EstadoDeFormularioDeRelacionLaboral = {};

export function FormularioDeIngreso({ colaboradores }: { colaboradores: Array<{ dni: string; nombre: string; grupo: string }> }) {
  const [estado, accion, pendiente] = useActionState(registrarIngresoDesdeFormulario, estadoInicial);
  const detalles = useRef<HTMLDetailsElement>(null);
  // Al registrar el ingreso el formulario se pliega; el aviso de éxito queda visible junto al botón «+ Registrar ingreso».
  useEffect(() => { if (estado.listo) detalles.current?.removeAttribute("open"); }, [estado.listo]);
  return <div className="bloque-nuevo">
    <details className="nuevo-configuracion" ref={detalles}><summary>+ Registrar ingreso</summary>
      <form action={accion} className="filtros panel-filtros" key={estado.listo ?? 0}>
        <p className="titulo-formulario">Registrar ingreso</p>
        <p className="pista-configuracion pista-formulario">Para un reingreso elija a la misma persona: conserva su DNI y recibe otra relación laboral. La persona la da de alta el gerente de su grupo.</p>
        <label>Colaborador<select defaultValue="" name="dni" required><option disabled value="">Colaborador…</option>{colaboradores.map((colaborador) => <option key={colaborador.dni} value={colaborador.dni}>{colaborador.nombre} · {colaborador.dni} · {colaborador.grupo}</option>)}</select></label>
        <label>Fecha de ingreso<input name="ingreso" required type="date" /></label>
        {estado.error && <p className="mensaje-operacion error" role="alert">{estado.error}</p>}
        <div className="acciones-formulario">
          <button className="boton-principal" disabled={pendiente || !colaboradores.length} type="submit">Registrar ingreso</button>
          <button className="boton-secundario" onClick={(evento) => { evento.currentTarget.closest("form")?.reset(); detalles.current?.removeAttribute("open"); }} type="button">Cancelar</button>
        </div>
      </form>
    </details>
    {estado.listo ? <p className="mensaje-operacion listo" role="status">El ingreso quedó registrado. Falta confirmarlo.</p> : null}
  </div>;
}

type Campo = "ingreso" | "cese";

/** Fecha de ingreso (corrección mientras no está confirmada) o de cese (registro y corrección), con su error junto al campo. */
export function FormularioDeFecha({ relacionId, campo, valorInicial, minimo, etiquetaDelBoton, nombreDeLaPersona }: {
  relacionId: string;
  campo: Campo;
  valorInicial?: string;
  minimo?: string;
  etiquetaDelBoton: string;
  nombreDeLaPersona: string;
}) {
  const [estado, accion, pendiente] = useActionState(campo === "ingreso" ? corregirIngresoDesdeFormulario : registrarCeseDesdeFormulario, estadoInicial);
  const detalles = useRef<HTMLDetailsElement>(null);
  // Al guardar la fecha el panel se cierra: abierto taparía los botones vecinos de la fila.
  useEffect(() => { if (estado.listo) detalles.current?.removeAttribute("open"); }, [estado.listo]);
  return <details className="edicion-configuracion" ref={detalles}><summary>{etiquetaDelBoton}</summary>
    <form action={accion} className="formulario-edicion" key={estado.listo ?? 0}>
      <input name="relacionId" type="hidden" value={relacionId} />
      <label>Fecha de {campo} de {nombreDeLaPersona}<input defaultValue={valorInicial} min={minimo} name="fecha" required type="date" /></label>
      <div className="acciones-formulario"><button className="boton-principal" disabled={pendiente} type="submit">Guardar fecha</button><button className="boton-secundario" onClick={(evento) => { evento.currentTarget.closest("form")?.reset(); detalles.current?.removeAttribute("open"); }} type="button">Cancelar</button></div>
      {estado.error && <p className="mensaje-operacion error" role="alert">{estado.error}</p>}
    </form>
  </details>;
}

/** Confirma una fecha tras un diálogo; si el servidor la rechaza, el error queda dentro del diálogo, junto a la acción. */
export function ConfirmacionDeFecha({ relacionId, campo, etiqueta, titulo, descripcion }: {
  relacionId: string;
  campo: Campo;
  etiqueta: string;
  titulo: string;
  descripcion: string;
}) {
  const [estado, accion, pendiente] = useActionState(campo === "ingreso" ? confirmarIngresoDesdeFormulario : confirmarCeseDesdeFormulario, estadoInicial);
  const dialogo = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  return <form action={accion}>
    <input name="relacionId" type="hidden" value={relacionId} />
    <button className="boton-secundario" onClick={() => dialogo.current?.showModal()} type="button">{etiqueta}</button>
    <dialog aria-labelledby={tituloId} className="dialogo-confirmacion" ref={dialogo}>
      <section>
        <h2 id={tituloId}>{titulo}</h2>
        <p>{descripcion}</p>
        {estado.error && <p className="mensaje-operacion error" role="alert">{estado.error}</p>}
        <div className="acciones-dialogo">
          <button className="boton-secundario" onClick={() => dialogo.current?.close()} type="button">Cancelar</button>
          <button className="boton-principal" disabled={pendiente} type="submit">{etiqueta}</button>
        </div>
      </section>
    </dialog>
  </form>;
}

export function FormularioDeCorreccion({ relacion }: { relacion: RelacionConPersona }) {
  const [estado, accion, pendiente] = useActionState(corregirRelacionConfirmadaDesdeFormulario, estadoInicial);
  const [resumen, mostrarResumen] = useState<{ ingreso: string; cese: string; motivo: string }>();
  const dialogo = useRef<HTMLDialogElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const tituloId = useId();
  useEffect(() => { if (estado.listo) dialogo.current?.close(); }, [estado.listo]);
  return <>
    <button aria-label={`Corregir relación laboral de ${relacion.nombre}`} className="boton-secundario" ref={boton} onClick={() => { mostrarResumen(undefined); dialogo.current?.showModal(); }} type="button">Corregir relación</button>
    <dialog aria-labelledby={tituloId} className="dialogo-confirmacion" ref={dialogo} onClose={() => boton.current?.focus()}>
      <form action={accion} className="formulario-dialogo" onSubmit={(evento) => { if (!resumen) { evento.preventDefault(); const datos = new FormData(evento.currentTarget); mostrarResumen({ ingreso: String(datos.get("ingreso")), cese: String(datos.get("cese") ?? ""), motivo: String(datos.get("motivo")) }); } }}>
        <h2 id={tituloId}>{resumen ? "Confirmar corrección de relación laboral" : `Corregir relación de ${relacion.nombre}`}</h2>
        <input name="relacionId" type="hidden" value={relacion.id} /><input name="revision" type="hidden" value={relacion.revision ?? 0} />
        <div hidden={Boolean(resumen)}><label>Fecha de ingreso<input defaultValue={relacion.ingreso} name="ingreso" required type="date" /></label>{relacion.ceseConfirmado ? <label>Fecha de cese<input defaultValue={relacion.cese ?? ""} name="cese" required type="date" /></label> : <input name="cese" type="hidden" value={relacion.cese ?? ""} />}<label>Motivo de la corrección<textarea maxLength={500} name="motivo" required rows={3} /></label></div>
        {resumen && <section aria-label="Resumen de la corrección"><p>{relacion.nombre}</p><p>Ingreso: {formatearFechaDeRelacion(relacion.ingreso)} → {formatearFechaDeRelacion(resumen.ingreso)}</p><p>Cese: {relacion.cese ? formatearFechaDeRelacion(relacion.cese) : "Sin cese"} → {resumen.cese ? formatearFechaDeRelacion(resumen.cese) : "Sin cese"}</p><p>Motivo: {resumen.motivo}</p><p>Las confirmaciones y las marcas se conservan. Revise los horarios que queden fuera de la nueva vigencia; una fecha cerrada requiere reapertura.</p></section>}
        {estado.error && <p className="mensaje-operacion error" role="alert">{estado.error}</p>}
        <div className="acciones-dialogo"><button className="boton-secundario" onClick={() => dialogo.current?.close()} type="button">Cancelar</button>{resumen && <button className="boton-secundario" onClick={() => mostrarResumen(undefined)} type="button">Volver a editar</button>}<button className="boton-principal" disabled={pendiente} type="submit">{resumen ? "Guardar corrección" : "Revisar corrección"}</button></div>
      </form>
    </dialog>
    {estado.listo && <span className="mensaje-operacion listo" role="status">Corrección guardada.</span>}
  </>;
}
