import type { Tables } from "@/integrations/supabase/types";
import { normalizeText } from "@/lib/unidades";

export type Equipo = Tables<"equipos">;
export type EquipoMovimiento = Tables<"equipo_movimientos">;

export const TIPOS_EQUIPO = [
  "pc",
  "notebook",
  "impresora",
  "escaner",
  "router",
  "ups",
  "monitor",
  "otro",
] as const;
export type TipoEquipo = (typeof TIPOS_EQUIPO)[number];

export const TIPO_EQUIPO_LABEL: Record<TipoEquipo, string> = {
  pc: "PC",
  notebook: "Notebook",
  impresora: "Impresora",
  escaner: "Escáner",
  router: "Router",
  ups: "UPS",
  monitor: "Monitor",
  otro: "Otro",
};

export function tipoEquipoLabel(tipo: string) {
  return TIPO_EQUIPO_LABEL[tipo as TipoEquipo] ?? tipo;
}

/** Equipos que tienen componentes internos (procesador, RAM, disco, SO). */
export function tieneComponentes(tipo: string) {
  return tipo === "pc" || tipo === "notebook";
}

export const MOVIMIENTO_LABEL: Record<string, string> = {
  alta: "Alta",
  importacion: "Importación",
  edicion: "Edición",
  cambio_componente: "Cambio de componentes",
  traslado: "Traslado",
  cambio_usuario: "Cambio de usuario",
  baja: "Baja",
  reactivacion: "Reactivación",
};

export const CAMPO_LABEL: Record<string, string> = {
  tipo: "Tipo",
  codigo: "Código",
  modelo: "Modelo",
  procesador: "Procesador",
  ram: "RAM",
  almacenamiento: "Almacenamiento",
  sistema_operativo: "Sistema operativo",
  otros_componentes: "Otros componentes",
  usuario_asignado: "Usuario asignado",
  alquilado: "Alquilado",
  ip: "IP / conexión",
  observaciones: "Observaciones",
  activo: "Activo",
  unidad: "Unidad",
};

export function formatValorCambio(campo: string, valor: unknown) {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (typeof valor === "boolean") return valor ? "Sí" : "No";
  if (campo === "tipo") return tipoEquipoLabel(String(valor));
  return String(valor);
}

/** Texto en minúsculas, sin acentos y con espacios simples, para comparar. */
export function normalizar(texto: string) {
  return normalizeText(texto).replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Lectura de CSV
// ---------------------------------------------------------------------------

/** Parser de CSV que respeta comillas, comas y saltos de línea dentro de campos. */
export function parseCsv(texto: string): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let entreComillas = false;
  const contenido = texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;

  for (let i = 0; i < contenido.length; i++) {
    const c = contenido[i];
    if (entreComillas) {
      if (c === '"') {
        if (contenido[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          entreComillas = false;
        }
      } else {
        campo += c;
      }
    } else if (c === '"') {
      entreComillas = true;
    } else if (c === ",") {
      fila.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && contenido[i + 1] === "\n") i++;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
    } else {
      campo += c;
    }
  }
  if (campo !== "" || fila.length) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

// ---------------------------------------------------------------------------
// Interpretación de la planilla de inventario
// ---------------------------------------------------------------------------

export type FilaImportada = {
  linea: number;
  sector: string;
  tipo: TipoEquipo;
  codigo: string | null;
  modelo: string | null;
  procesador: string | null;
  ram: string | null;
  almacenamiento: string | null;
  sistema_operativo: string | null;
  otros_componentes: string | null;
  usuario_asignado: string | null;
  alquilado: boolean;
  ip: string | null;
  observaciones: string | null;
  avisos: string[];
};

function tipoDesdeTexto(texto: string): TipoEquipo {
  const t = normalizar(texto);
  if (!t) return "otro";
  if (t === "pc" || t === "cpu" || t.startsWith("pc ")) return "pc";
  if (t.startsWith("notebook")) return "notebook";
  if (t.startsWith("impresora")) return "impresora";
  if (t.startsWith("escaner") || t.startsWith("scanner")) return "escaner";
  if (t.startsWith("router")) return "router";
  if (t.startsWith("ups")) return "ups";
  if (t.startsWith("monitor")) return "monitor";
  return "otro";
}

function tipoDesdeCodigo(codigo: string): TipoEquipo | null {
  if (/-(PC|AIO)\d/i.test(codigo)) return "pc";
  if (/-NOT\d/i.test(codigo)) return "notebook";
  return null;
}

const NOMBRES_GENERICOS = new Set([
  "",
  "impresora",
  "scanner",
  "escaner",
  "notebook",
  "cpu",
  "pc",
  "router",
]);

const RE_PROCESADOR =
  /(intel|inter|amd|ryzen|pentium|celeron|xeon|athlon|phenom|sempron|core|\bi[3579]\b)/i;
const RE_SO = /(^|\b)(win|windows|w7|w10|w11|linux)/i;
const RE_ALMACENAMIENTO = /(\d\s*tb|ssd|nvme|hdd)/i;
const RE_GB = /^\d+([.,]\d+)?\s*gb\b/i;

export type Componentes = {
  procesador: string | null;
  ram: string | null;
  almacenamiento: string | null;
  sistema_operativo: string | null;
  otros_componentes: string | null;
  completo: boolean;
};

/**
 * Separa un texto como "Intel i5 7400 / 16GB / 1TB / WIN10 64" en procesador,
 * RAM, almacenamiento y sistema operativo. Lo que no reconoce queda en
 * "otros componentes" y `completo` es false para que se revise.
 */
export function separarComponentes(texto: string): Componentes {
  const vacio: Componentes = {
    procesador: null,
    ram: null,
    almacenamiento: null,
    sistema_operativo: null,
    otros_componentes: null,
    completo: true,
  };
  const limpio = texto.trim();
  if (!limpio) return vacio;

  const partes = limpio
    .split("/")
    .map((p) => p.trim())
    .filter(Boolean);

  if (partes.length <= 1) {
    if (RE_PROCESADOR.test(limpio) && !/\d\s*gb/i.test(limpio)) {
      return { ...vacio, procesador: limpio };
    }
    return { ...vacio, otros_componentes: limpio, completo: false };
  }

  let procesador: string | null = null;
  let ram: string | null = null;
  const almacenamiento: string[] = [];
  const so: string[] = [];
  const otros: string[] = [];

  partes.forEach((parte, index) => {
    if (RE_SO.test(parte)) so.push(parte);
    else if (RE_ALMACENAMIENTO.test(parte)) almacenamiento.push(parte);
    else if (RE_GB.test(parte)) {
      if (ram === null) ram = parte;
      else almacenamiento.push(parte);
    } else if (index === 0 && procesador === null) procesador = parte;
    else otros.push(parte);
  });

  return {
    procesador,
    ram,
    almacenamiento: almacenamiento.length ? almacenamiento.join(" + ") : null,
    sistema_operativo: so.length ? so.join(" / ") : null,
    otros_componentes: otros.length ? otros.join(" / ") : null,
    completo: procesador !== null,
  };
}

function texto(valor: string | undefined) {
  const t = (valor ?? "").trim().replace(/\s+/g, " ");
  return t === "" ? null : t;
}

function agregarObservacion(actual: string | null, nueva: string) {
  return actual ? `${actual}. ${nueva}` : nueva;
}

export type ResultadoImportacion = {
  filas: FilaImportada[];
  error: string | null;
};

/**
 * Interpreta el CSV de la planilla "MP INVENTARIO". Busca la fila de
 * encabezados (la que tiene SECTOR y EQUIPO) y toma solo las columnas que se
 * importan: sector, tipo, equipo, modelo, características, nombre/usuario,
 * alquilada e IP. Las demás (Pass, Detalle, Estado, AnyDesk, Datos) se ignoran.
 */
export function interpretarPlanillaInventario(contenido: string): ResultadoImportacion {
  const filas = parseCsv(contenido);
  const indiceEncabezado = filas.findIndex((fila) => {
    const celdas = fila.map(normalizar);
    return celdas.includes("sector") && celdas.includes("equipo");
  });
  if (indiceEncabezado === -1) {
    return {
      filas: [],
      error: "No se encontró la fila de encabezados (debe tener las columnas SECTOR y EQUIPO).",
    };
  }

  const encabezado = filas[indiceEncabezado].map(normalizar);
  const col = (predicado: (h: string) => boolean) => encabezado.findIndex(predicado);
  const iSector = col((h) => h === "sector");
  const iEquipo = col((h) => h === "equipo");
  let iTipo = col((h) => h === "tipo");
  if (iTipo === -1) {
    // En la planilla el tipo está en una columna sin título entre SECTOR y EQUIPO.
    for (let i = iSector + 1; i < iEquipo; i++) {
      if (encabezado[i] === "") {
        iTipo = i;
        break;
      }
    }
  }
  const iModelo = col((h) => h === "modelo");
  const iCaracteristicas = col((h) => h.startsWith("caracteristicas"));
  const iUsuario = col((h) => h.startsWith("nombre") || h === "usuario");
  const iAlquilada = col((h) => h.startsWith("alquilad"));
  const iIp = col((h) => h === "ip");

  const celda = (fila: string[], i: number) => (i >= 0 ? fila[i] : undefined);
  const resultado: FilaImportada[] = [];

  filas.slice(indiceEncabezado + 1).forEach((fila, offset) => {
    const sector = texto(celda(fila, iSector));
    const tipoTexto = texto(celda(fila, iTipo)) ?? "";
    const nombreEquipo = texto(celda(fila, iEquipo)) ?? "";
    if (!sector && !tipoTexto && !nombreEquipo) return;

    const avisos: string[] = [];
    let observaciones: string | null = null;
    let modelo = texto(celda(fila, iModelo));

    let tipo = tipoDesdeTexto(tipoTexto);

    // Código del equipo (MP-XXXX-PC000); los nombres genéricos no son código.
    let codigo: string | null = null;
    const nombreNormalizado = nombreEquipo.replace(/^MP-\s+/i, "MP-");
    if (/^MP-/i.test(nombreNormalizado)) {
      if (/-{2,}$|-$/.test(nombreNormalizado) || /-(PC|NOT)$/i.test(nombreNormalizado)) {
        avisos.push(`Código incompleto en la planilla (${nombreEquipo})`);
        observaciones = agregarObservacion(observaciones, `Código en planilla: ${nombreEquipo}`);
      } else {
        codigo = nombreNormalizado;
      }
    } else if (!NOMBRES_GENERICOS.has(normalizar(nombreEquipo))) {
      if (/sin uso/i.test(nombreEquipo)) {
        observaciones = agregarObservacion(observaciones, nombreEquipo);
      } else if (!modelo && !tieneComponentes(tipo)) {
        modelo = nombreEquipo;
      } else {
        observaciones = agregarObservacion(observaciones, `Nombre en planilla: ${nombreEquipo}`);
      }
    }

    const tipoPorCodigo = codigo ? tipoDesdeCodigo(codigo) : null;
    if (tipoPorCodigo && tipoPorCodigo !== tipo) {
      avisos.push(
        `Tipo corregido: figuraba como "${tipoTexto || "sin tipo"}" y el código indica ${TIPO_EQUIPO_LABEL[tipoPorCodigo]}`,
      );
      tipo = tipoPorCodigo;
    }

    const caracteristicas = texto(celda(fila, iCaracteristicas));
    let componentes: Componentes = {
      procesador: null,
      ram: null,
      almacenamiento: null,
      sistema_operativo: null,
      otros_componentes: null,
      completo: true,
    };
    if (caracteristicas) {
      if (tieneComponentes(tipo)) {
        componentes = separarComponentes(caracteristicas);
        if (!componentes.completo) avisos.push("Revisar componentes: no se pudieron separar");
      } else if (!modelo) {
        modelo = caracteristicas;
      } else {
        observaciones = agregarObservacion(observaciones, caracteristicas);
      }
    }

    const usuario = texto(celda(fila, iUsuario));
    const alquilada = texto(celda(fila, iAlquilada));

    resultado.push({
      linea: indiceEncabezado + offset + 2,
      sector: sector ?? "",
      tipo,
      codigo,
      modelo,
      procesador: componentes.procesador,
      ram: componentes.ram,
      almacenamiento: componentes.almacenamiento,
      sistema_operativo: componentes.sistema_operativo,
      otros_componentes: componentes.otros_componentes,
      usuario_asignado: usuario && !/^[-.\s]+$/.test(usuario) ? usuario : null,
      alquilado: alquilada ? /^(si|sí|ok)$/i.test(alquilada) : false,
      ip: texto(celda(fila, iIp)),
      observaciones,
      avisos,
    });
  });

  // Códigos repetidos dentro de la misma planilla.
  const conteo = new Map<string, number>();
  resultado.forEach((f) => {
    if (f.codigo) conteo.set(f.codigo.toLowerCase(), (conteo.get(f.codigo.toLowerCase()) ?? 0) + 1);
  });
  resultado.forEach((f) => {
    if (f.codigo && (conteo.get(f.codigo.toLowerCase()) ?? 0) > 1) {
      f.avisos.push(`Código repetido en la planilla (${f.codigo})`);
    }
  });

  return { filas: resultado, error: null };
}

// ---------------------------------------------------------------------------
// Vinculación de sectores de la planilla con unidades del organigrama
// ---------------------------------------------------------------------------

export type UnidadOpcion = { id: string; nombre: string; ruta: string; activo: boolean };

function sinEspacios(t: string) {
  return normalizar(t).replace(/[^a-z0-9]/g, "");
}

function palabras(t: string) {
  return new Set(
    normalizar(t)
      .replace(/[^a-z0-9 ]/g, " ")
      .split(" ")
      .filter((p) => p.length > 2 && !["de", "del", "la", "las", "los", "y"].includes(p)),
  );
}

/** Sugiere la unidad del organigrama que mejor coincide con un sector de la planilla. */
export function sugerirUnidad(sector: string, unidades: UnidadOpcion[]): string | null {
  // "Dirección de Economia Agraria 2" → "Dirección de Economia Agraria"
  const base = sector.replace(/\s+\d+\s*$/, "");
  const claveSector = sinEspacios(base);
  if (!claveSector) return null;

  let mejor: { id: string; puntaje: number } | null = null;
  const palabrasSector = palabras(base);

  for (const unidad of unidades) {
    const claveUnidad = sinEspacios(unidad.nombre);
    let puntaje = 0;
    if (claveUnidad === claveSector) puntaje = 1;
    else if (claveUnidad.includes(claveSector) || claveSector.includes(claveUnidad)) {
      puntaje = 0.8;
    } else {
      const palabrasUnidad = palabras(unidad.nombre);
      const comunes = [...palabrasSector].filter((p) => palabrasUnidad.has(p)).length;
      const total = new Set([...palabrasSector, ...palabrasUnidad]).size;
      puntaje = total ? (comunes / total) * 0.75 : 0;
    }
    if (unidad.activo) puntaje += 0.01;
    if (!mejor || puntaje > mejor.puntaje) mejor = { id: unidad.id, puntaje };
  }

  return mejor && mejor.puntaje >= 0.5 ? mejor.id : null;
}

/** Agrupa sectores escritos con distintas variantes (espacios, acentos, mayúsculas). */
export function claveSector(sector: string) {
  return normalizar(sector);
}
