import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, FileUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { UnidadSelector, type UnidadOption } from "@/components/unidad-selector";
import { cn } from "@/lib/utils";
import {
  TIPO_EQUIPO_LABEL,
  claveSector,
  interpretarPlanillaInventario,
  sugerirUnidad,
  tieneComponentes,
  type FilaImportada,
  type UnidadOpcion,
} from "@/lib/inventario";

export const Route = createFileRoute("/_authenticated/admin/inventario/importar")({
  head: () => ({
    meta: [{ title: "Importar inventario - SIG" }],
  }),
  component: ImportarInventario,
});

type Sector = { clave: string; nombre: string; cantidad: number };

const LOTE = 100;

function ImportarInventario() {
  const navigate = useNavigate();
  const [unidades, setUnidades] = useState<UnidadOpcion[]>([]);
  const [existentes, setExistentes] = useState<number | null>(null);
  const [archivo, setArchivo] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaImportada[]>([]);
  const [excluidas, setExcluidas] = useState<Set<number>>(new Set());
  const [vinculos, setVinculos] = useState<Record<string, string>>({});
  const [soloAvisos, setSoloAvisos] = useState(false);
  const [importando, setImportando] = useState(false);
  const [progreso, setProgreso] = useState(0);

  useEffect(() => {
    const load = async () => {
      const [un, eq] = await Promise.all([
        supabase.from("unidades_arbol").select("id, nombre, ruta, activo").order("ruta"),
        supabase.from("equipos").select("id", { count: "exact", head: true }),
      ]);
      if (un.error) toast.error(`No se pudieron cargar las unidades: ${un.error.message}`);
      setUnidades((un.data ?? []) as UnidadOpcion[]);
      setExistentes(eq.count ?? 0);
    };
    void load();
  }, []);

  const sectores = useMemo<Sector[]>(() => {
    const mapa = new Map<string, Sector>();
    filas.forEach((f) => {
      const clave = claveSector(f.sector);
      const actual = mapa.get(clave);
      if (actual) actual.cantidad++;
      else mapa.set(clave, { clave, nombre: f.sector || "(sin sector)", cantidad: 1 });
    });
    return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  }, [filas]);

  const leerArchivo = async (file: File) => {
    const contenido = await file.text();
    const resultado = interpretarPlanillaInventario(contenido);
    if (resultado.error) {
      toast.error(resultado.error);
      return;
    }
    if (!resultado.filas.length) {
      toast.error("La planilla no tiene equipos para importar.");
      return;
    }
    setArchivo(file.name);
    setFilas(resultado.filas);
    setExcluidas(new Set());
    const sugerencias: Record<string, string> = {};
    resultado.filas.forEach((f) => {
      const clave = claveSector(f.sector);
      if (!(clave in sugerencias)) sugerencias[clave] = sugerirUnidad(f.sector, unidades) ?? "";
    });
    setVinculos(sugerencias);
  };

  const aImportar = filas.filter((f) => !excluidas.has(f.linea));
  const conAvisos = filas.filter((f) => f.avisos.length).length;
  const sectoresSinVincular = sectores.filter((s) => !vinculos[s.clave]).length;
  const visibles = soloAvisos ? filas.filter((f) => f.avisos.length) : filas;

  const importar = async () => {
    if (!aImportar.length) return;
    setImportando(true);
    setProgreso(0);
    try {
      for (let i = 0; i < aImportar.length; i += LOTE) {
        const lote = aImportar.slice(i, i + LOTE).map((f) => ({
          tipo: f.tipo,
          codigo: f.codigo,
          modelo: f.modelo,
          procesador: f.procesador,
          ram: f.ram,
          almacenamiento: f.almacenamiento,
          sistema_operativo: f.sistema_operativo,
          otros_componentes: f.otros_componentes,
          usuario_asignado: f.usuario_asignado,
          alquilado: f.alquilado,
          ip: f.ip,
          observaciones: f.observaciones,
          unidad_id: vinculos[claveSector(f.sector)] || null,
          sector_original: f.sector || null,
          origen: "importacion",
        }));
        const { error } = await supabase.from("equipos").insert(lote);
        if (error) {
          throw new Error(
            `Se importaron ${i} de ${aImportar.length} equipos y falló el resto: ${error.message}`,
          );
        }
        setProgreso(Math.round(((i + lote.length) / aImportar.length) * 100));
      }
      toast.success(`Se importaron ${aImportar.length} equipos.`);
      await navigate({ to: "/admin/inventario" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo importar la planilla.");
    } finally {
      setImportando(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Importar planilla de inventario"
        description="Cargá el CSV exportado de Google Sheets (Archivo → Descargar → CSV)."
        icon={FileUp}
        actions={
          <Button variant="outline" asChild>
            <Link to="/admin/inventario">
              <ArrowLeft className="mr-2 h-4 w-4" /> Volver al inventario
            </Link>
          </Button>
        }
      />

      <div className="space-y-4">
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">1. Elegí el archivo</h2>
          <p className="text-sm text-muted-foreground">
            Se importan sector, tipo, equipo, modelo, características, usuario, alquilada e IP. Las
            columnas Pass, Detalle, Estado, AnyDesk y Datos se ignoran.
          </p>
          {existentes !== null && existentes > 0 && (
            <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Ya hay {existentes} equipos en el inventario. La importación los agrega, no los
              reemplaza: si importás la misma planilla otra vez, los equipos quedan duplicados.
            </div>
          )}
          <label
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-6 text-sm text-muted-foreground transition-colors hover:border-primary/50",
              importando && "pointer-events-none opacity-60",
            )}
          >
            <Upload className="h-6 w-6" />
            {archivo ? (
              <span>
                <span className="font-medium text-foreground">{archivo}</span> · elegir otro archivo
              </span>
            ) : (
              <span>Hacé clic para elegir el archivo .csv</span>
            )}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void leerArchivo(file);
                e.target.value = "";
              }}
            />
          </label>
        </Card>

        {filas.length > 0 && (
          <>
            <Card className="space-y-4 p-5">
              <div>
                <h2 className="font-semibold">2. Vinculá cada sector con una unidad del organigrama</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Las sugerencias se eligieron por parecido del nombre; revisalas. Los sectores sin
                  unidad se importan igual y se pueden vincular después desde cada equipo.
                </p>
              </div>
              <div className="divide-y divide-border rounded-lg border border-border">
                {sectores.map((s) => (
                  <div
                    key={s.clave}
                    className="grid items-center gap-2 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                  >
                    <div className="min-w-0 text-sm">
                      <div className="break-words font-medium">{s.nombre}</div>
                      <div className="text-xs text-muted-foreground">
                        {s.cantidad} equipo{s.cantidad === 1 ? "" : "s"}
                      </div>
                    </div>
                    <UnidadSelector
                      unidades={unidades as UnidadOption[]}
                      value={vinculos[s.clave] ?? ""}
                      onValueChange={(v) => setVinculos((actual) => ({ ...actual, [s.clave]: v }))}
                      includeInactive
                      disabled={importando}
                      placeholder="Sin vincular"
                    />
                    {vinculos[s.clave] ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={importando}
                        onClick={() => setVinculos((actual) => ({ ...actual, [s.clave]: "" }))}
                      >
                        Quitar
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-3 text-xs text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-3 w-3" /> Sin unidad
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </Card>

            <Card className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">3. Revisá los equipos</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {filas.length} filas leídas · {conAvisos} con avisos. Destildá las que no
                    quieras importar; los avisos se pueden corregir después editando cada equipo.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={soloAvisos}
                    onCheckedChange={(v) => setSoloAvisos(v === true)}
                  />
                  Ver solo filas con avisos
                </label>
              </div>

              <div className="max-h-[60vh] overflow-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr className="border-b border-border text-left uppercase text-muted-foreground">
                      <th className="px-2 py-2" />
                      <th className="px-2 py-2 font-medium">Fila</th>
                      <th className="px-2 py-2 font-medium">Tipo</th>
                      <th className="px-2 py-2 font-medium">Código / modelo</th>
                      <th className="px-2 py-2 font-medium">Sector</th>
                      <th className="px-2 py-2 font-medium">Usuario</th>
                      <th className="px-2 py-2 font-medium">Componentes</th>
                      <th className="px-2 py-2 font-medium">IP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibles.map((f) => {
                      const excluida = excluidas.has(f.linea);
                      return (
                        <tr key={f.linea} className={cn(excluida && "opacity-40")}>
                          <td className="px-2 py-2 align-top">
                            <Checkbox
                              checked={!excluida}
                              disabled={importando}
                              aria-label={`Importar fila ${f.linea}`}
                              onCheckedChange={(v) =>
                                setExcluidas((actual) => {
                                  const nuevo = new Set(actual);
                                  if (v === true) nuevo.delete(f.linea);
                                  else nuevo.add(f.linea);
                                  return nuevo;
                                })
                              }
                            />
                          </td>
                          <td className="px-2 py-2 align-top text-muted-foreground">{f.linea}</td>
                          <td className="whitespace-nowrap px-2 py-2 align-top">
                            {TIPO_EQUIPO_LABEL[f.tipo]}
                          </td>
                          <td className="px-2 py-2 align-top">
                            <div className="font-medium">{f.codigo ?? f.modelo ?? "—"}</div>
                            {f.codigo && f.modelo && (
                              <div className="text-muted-foreground">{f.modelo}</div>
                            )}
                            {f.observaciones && (
                              <div className="text-muted-foreground">{f.observaciones}</div>
                            )}
                            {f.avisos.map((a) => (
                              <div
                                key={a}
                                className="mt-1 flex items-start gap-1 text-amber-600 dark:text-amber-400"
                              >
                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {a}
                              </div>
                            ))}
                          </td>
                          <td className="px-2 py-2 align-top">{f.sector}</td>
                          <td className="px-2 py-2 align-top">{f.usuario_asignado ?? "—"}</td>
                          <td className="px-2 py-2 align-top">
                            {tieneComponentes(f.tipo) ? (
                              <div className="space-y-0.5">
                                {f.procesador && <div>CPU: {f.procesador}</div>}
                                {f.ram && <div>RAM: {f.ram}</div>}
                                {f.almacenamiento && <div>Disco: {f.almacenamiento}</div>}
                                {f.sistema_operativo && <div>SO: {f.sistema_operativo}</div>}
                                {f.otros_componentes && <div>Otros: {f.otros_componentes}</div>}
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-2 py-2 align-top">{f.ip ?? "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="space-y-3 p-5">
              <h2 className="font-semibold">4. Importar</h2>
              <ul className="space-y-1 text-sm text-muted-foreground">
                <li>
                  <CheckCircle2 className="mr-1 inline h-4 w-4 text-primary" />
                  {aImportar.length} equipos para importar ({excluidas.size} excluidos)
                </li>
                {sectoresSinVincular > 0 && (
                  <li>
                    <AlertTriangle className="mr-1 inline h-4 w-4 text-amber-500" />
                    {sectoresSinVincular} sector{sectoresSinVincular === 1 ? "" : "es"} sin unidad
                    vinculada
                  </li>
                )}
              </ul>
              {importando && <Progress value={progreso} />}
              <Button onClick={() => void importar()} disabled={importando || !aImportar.length}>
                {importando ? <Spinner size="sm" /> : <FileUp className="mr-2 h-4 w-4" />}
                {importando ? `Importando… ${progreso}%` : `Importar ${aImportar.length} equipos`}
              </Button>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}
