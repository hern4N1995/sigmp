import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, FileUp, Monitor, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { UnidadSelector, type UnidadOption } from "@/components/unidad-selector";
import { EquipoDialog } from "@/components/inventario/equipo-dialog";
import { cn } from "@/lib/utils";
import {
  TIPOS_EQUIPO,
  TIPO_EQUIPO_LABEL,
  normalizar,
  tieneComponentes,
  tipoEquipoLabel,
  type Equipo,
} from "@/lib/inventario";

export const Route = createFileRoute("/_authenticated/admin/inventario/")({
  head: () => ({
    meta: [
      { title: "Inventario - SIG" },
      { name: "description", content: "Inventario de equipos del ministerio." },
    ],
  }),
  component: Inventario,
});

const PAGE_SIZE = 25;

type Unidad = UnidadOption & { nombre: string };

function Inventario() {
  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [unidades, setUnidades] = useState<Unidad[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [tipo, setTipo] = useState<string>("all");
  const [estado, setEstado] = useState<"activos" | "baja" | "todos">("activos");
  const [unidadId, setUnidadId] = useState("");
  const [soloSinUnidad, setSoloSinUnidad] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Equipo | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const load = async () => {
      const [eq, un] = await Promise.all([
        supabase.from("equipos").select("*").order("numero"),
        supabase.from("unidades_arbol").select("id, nombre, ruta, activo").order("ruta"),
      ]);
      if (eq.error) toast.error(`No se pudo cargar el inventario: ${eq.error.message}`);
      if (un.error) toast.error(`No se pudieron cargar las unidades: ${un.error.message}`);
      setEquipos(eq.data ?? []);
      setUnidades((un.data ?? []) as Unidad[]);
      setLoading(false);
    };
    void load();
  }, []);

  const unidadesMap = useMemo(() => new Map(unidades.map((u) => [u.id, u])), [unidades]);

  const filtrados = useMemo(() => {
    const busqueda = normalizar(q);
    return equipos.filter((e) => {
      if (estado === "activos" && !e.activo) return false;
      if (estado === "baja" && e.activo) return false;
      if (tipo !== "all" && e.tipo !== tipo) return false;
      if (soloSinUnidad && e.unidad_id) return false;
      if (unidadId && e.unidad_id !== unidadId) return false;
      if (!busqueda) return true;
      const unidad = e.unidad_id ? unidadesMap.get(e.unidad_id)?.nombre : e.sector_original;
      return normalizar(
        [
          e.codigo,
          e.modelo,
          e.usuario_asignado,
          e.ip,
          e.procesador,
          e.ram,
          e.almacenamiento,
          e.sistema_operativo,
          e.observaciones,
          unidad,
          String(e.numero),
        ]
          .filter(Boolean)
          .join(" "),
      ).includes(busqueda);
    });
  }, [equipos, q, tipo, estado, unidadId, soloSinUnidad, unidadesMap]);

  useEffect(() => setPage(1), [q, tipo, estado, unidadId, soloSinUnidad]);

  const conteoPorTipo = useMemo(() => {
    const conteo = new Map<string, number>();
    equipos
      .filter((e) => e.activo)
      .forEach((e) => conteo.set(e.tipo, (conteo.get(e.tipo) ?? 0) + 1));
    return conteo;
  }, [equipos]);

  const sinUnidad = useMemo(() => equipos.filter((e) => !e.unidad_id).length, [equipos]);

  const totalPages = Math.max(1, Math.ceil(filtrados.length / PAGE_SIZE));
  const pagina = filtrados.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const nombreUnidad = (e: Equipo) =>
    e.unidad_id ? (unidadesMap.get(e.unidad_id)?.nombre ?? "—") : null;

  const resumenComponentes = (e: Equipo) =>
    tieneComponentes(e.tipo)
      ? [e.procesador, e.ram, e.almacenamiento].filter(Boolean).join(" · ")
      : "";

  const guardado = (equipo: Equipo) => {
    setEquipos((actual) => {
      const existe = actual.some((e) => e.id === equipo.id);
      return existe
        ? actual.map((e) => (e.id === equipo.id ? equipo : e))
        : [...actual, equipo];
    });
    setSelected(null);
    setCreating(false);
  };

  return (
    <AppShell>
      <PageHeader
        title="Inventario"
        description="Equipos del ministerio: PC, notebooks, impresoras, escáneres y redes."
        icon={Monitor}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/admin/inventario/importar">
                <FileUp className="mr-2 h-4 w-4" /> Importar planilla
              </Link>
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus className="mr-2 h-4 w-4" /> Nuevo equipo
            </Button>
          </>
        }
      />

      {!loading && equipos.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {TIPOS_EQUIPO.filter((t) => conteoPorTipo.get(t)).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTipo(tipo === t ? "all" : t)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                tipo === t
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/50",
              )}
            >
              {TIPO_EQUIPO_LABEL[t]}: {conteoPorTipo.get(t)}
            </button>
          ))}
          {sinUnidad > 0 && (
            <button
              type="button"
              onClick={() => setSoloSinUnidad(!soloSinUnidad)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                soloSinUnidad
                  ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : "border-amber-500/40 text-amber-600 hover:border-amber-500 dark:text-amber-400",
              )}
            >
              <AlertTriangle className="h-3 w-3" /> Sin unidad vinculada: {sinUnidad}
            </button>
          )}
        </div>
      )}

      <Card className="p-4">
        <div className="mb-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_180px_260px]">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por código, modelo, usuario, IP, componentes…"
              className="pl-9"
            />
          </div>
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos los tipos</SelectItem>
              {TIPOS_EQUIPO.map((t) => (
                <SelectItem key={t} value={t}>
                  {TIPO_EQUIPO_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={estado} onValueChange={(v) => setEstado(v as typeof estado)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="activos">En uso</SelectItem>
              <SelectItem value="baja">Dados de baja</SelectItem>
              <SelectItem value="todos">Todos</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <UnidadSelector
              unidades={unidades}
              value={unidadId}
              onValueChange={setUnidadId}
              includeInactive
              placeholder="Todas las unidades"
            />
            {unidadId && (
              <Button variant="ghost" size="sm" onClick={() => setUnidadId("")}>
                Quitar
              </Button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : equipos.length === 0 ? (
          <EmptyState
            title="Todavía no hay equipos cargados"
            description="Importá la planilla de inventario o cargá los equipos uno por uno."
            icon={Monitor}
            action={
              <Button asChild>
                <Link to="/admin/inventario/importar">
                  <FileUp className="mr-2 h-4 w-4" /> Importar planilla
                </Link>
              </Button>
            }
          />
        ) : filtrados.length === 0 ? (
          <EmptyState title="No hay equipos que coincidan con los filtros" icon={Search} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th className="px-3 py-2 font-medium">N.º</th>
                    <th className="px-3 py-2 font-medium">Tipo</th>
                    <th className="px-3 py-2 font-medium">Código / modelo</th>
                    <th className="px-3 py-2 font-medium">Unidad</th>
                    <th className="px-3 py-2 font-medium">Usuario</th>
                    <th className="px-3 py-2 font-medium">Componentes</th>
                    <th className="px-3 py-2 font-medium">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagina.map((e) => (
                    <tr
                      key={e.id}
                      className={cn("cursor-pointer hover:bg-muted/30", !e.activo && "opacity-60")}
                      onClick={() => setSelected(e)}
                    >
                      <td className="px-3 py-3 text-xs text-muted-foreground">{e.numero}</td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {tipoEquipoLabel(e.tipo)}
                        {!e.activo && (
                          <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[10px]">
                            Baja
                          </span>
                        )}
                      </td>
                      <td className="max-w-[220px] px-3 py-3">
                        <div className="truncate font-medium">{e.codigo ?? e.modelo ?? "—"}</div>
                        {e.codigo && e.modelo && (
                          <div className="truncate text-xs text-muted-foreground">{e.modelo}</div>
                        )}
                      </td>
                      <td className="max-w-[200px] px-3 py-3">
                        {nombreUnidad(e) ?? (
                          <span
                            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400"
                            title="Sector de la planilla sin vincular a una unidad"
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span className="truncate">{e.sector_original ?? "Sin unidad"}</span>
                          </span>
                        )}
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-3">
                        {e.usuario_asignado ?? "—"}
                      </td>
                      <td className="max-w-[260px] truncate px-3 py-3 text-xs text-muted-foreground">
                        {resumenComponentes(e) || "—"}
                      </td>
                      <td className="max-w-[140px] truncate px-3 py-3 text-xs">{e.ip ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 md:hidden">
              {pagina.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setSelected(e)}
                  className={cn(
                    "w-full rounded-lg border border-border p-4 text-left text-sm",
                    !e.activo && "opacity-60",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{e.codigo ?? e.modelo ?? "—"}</div>
                      <div className="text-xs text-muted-foreground">
                        {tipoEquipoLabel(e.tipo)} · N.º {e.numero}
                        {!e.activo && " · Baja"}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 space-y-0.5 text-xs">
                    <div>
                      <span className="text-muted-foreground">Unidad: </span>
                      {nombreUnidad(e) ?? `${e.sector_original ?? "Sin unidad"} (sin vincular)`}
                    </div>
                    {e.usuario_asignado && (
                      <div>
                        <span className="text-muted-foreground">Usuario: </span>
                        {e.usuario_asignado}
                      </div>
                    )}
                    {resumenComponentes(e) && (
                      <div className="text-muted-foreground">{resumenComponentes(e)}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>
                {filtrados.length} equipo{filtrados.length === 1 ? "" : "s"} · Página {page} de{" "}
                {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                >
                  Siguiente
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      <EquipoDialog
        open={creating || !!selected}
        equipo={selected}
        unidades={unidades}
        onClose={() => {
          setSelected(null);
          setCreating(false);
        }}
        onSaved={guardado}
        onDeleted={(id) => {
          setEquipos((actual) => actual.filter((e) => e.id !== id));
          setSelected(null);
        }}
      />
    </AppShell>
  );
}
