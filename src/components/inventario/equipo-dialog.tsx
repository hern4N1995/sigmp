import { useEffect, useState } from "react";
import { History, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { UnidadSelector, type UnidadOption } from "@/components/unidad-selector";
import {
  CAMPO_LABEL,
  MOVIMIENTO_LABEL,
  TIPOS_EQUIPO,
  TIPO_EQUIPO_LABEL,
  formatValorCambio,
  tieneComponentes,
  tipoEquipoLabel,
  type Equipo,
  type EquipoMovimiento,
  type TipoEquipo,
} from "@/lib/inventario";

type Form = {
  tipo: TipoEquipo;
  codigo: string;
  modelo: string;
  unidad_id: string;
  usuario_asignado: string;
  procesador: string;
  ram: string;
  almacenamiento: string;
  sistema_operativo: string;
  otros_componentes: string;
  ip: string;
  alquilado: boolean;
  activo: boolean;
  observaciones: string;
};

const CAMPOS_TEXTO = [
  "codigo",
  "modelo",
  "usuario_asignado",
  "procesador",
  "ram",
  "almacenamiento",
  "sistema_operativo",
  "otros_componentes",
  "ip",
  "observaciones",
] as const;

function formDesdeEquipo(equipo: Equipo | null): Form {
  return {
    tipo: (equipo?.tipo as TipoEquipo) ?? "pc",
    codigo: equipo?.codigo ?? "",
    modelo: equipo?.modelo ?? "",
    unidad_id: equipo?.unidad_id ?? "",
    usuario_asignado: equipo?.usuario_asignado ?? "",
    procesador: equipo?.procesador ?? "",
    ram: equipo?.ram ?? "",
    almacenamiento: equipo?.almacenamiento ?? "",
    sistema_operativo: equipo?.sistema_operativo ?? "",
    otros_componentes: equipo?.otros_componentes ?? "",
    ip: equipo?.ip ?? "",
    alquilado: equipo?.alquilado ?? false,
    activo: equipo?.activo ?? true,
    observaciones: equipo?.observaciones ?? "",
  };
}

const valorTexto = (valor: string) => (valor.trim() === "" ? null : valor.trim());

type Movimiento = EquipoMovimiento & { autor?: string; solicitud?: string };

export function EquipoDialog({
  open,
  equipo,
  unidades,
  onClose,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  /** null para dar de alta un equipo nuevo. */
  equipo: Equipo | null;
  unidades: UnidadOption[];
  onClose: () => void;
  onSaved: (equipo: Equipo) => void;
  onDeleted: (id: string) => void;
}) {
  const [form, setForm] = useState<Form>(() => formDesdeEquipo(equipo));
  const [nota, setNota] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("datos");
  const [movimientos, setMovimientos] = useState<Movimiento[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(formDesdeEquipo(equipo));
    setNota("");
    setTab("datos");
    setMovimientos(null);
  }, [open, equipo]);

  useEffect(() => {
    if (!open || !equipo || tab !== "historial") return;
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase
        .from("equipo_movimientos")
        .select("*")
        .eq("equipo_id", equipo.id)
        .order("created_at", { ascending: false });
      if (error) {
        toast.error(`No se pudo cargar el historial: ${error.message}`);
        if (!cancelled) setMovimientos([]);
        return;
      }
      const autores = Array.from(
        new Set(data.map((m) => m.realizado_por).filter((id): id is string => Boolean(id))),
      );
      const solicitudes = Array.from(
        new Set(data.map((m) => m.solicitud_id).filter((id): id is string => Boolean(id))),
      );
      const [perfiles, sols] = await Promise.all([
        autores.length
          ? supabase.from("profiles").select("id, nombre, apellido").in("id", autores)
          : Promise.resolve({ data: [] as { id: string; nombre: string | null; apellido: string | null }[] }),
        solicitudes.length
          ? supabase.from("solicitudes").select("id, motivo").in("id", solicitudes)
          : Promise.resolve({ data: [] as { id: string; motivo: string }[] }),
      ]);
      const autoresMap = new Map(
        (perfiles.data ?? []).map((p) => [p.id, `${p.nombre ?? ""} ${p.apellido ?? ""}`.trim()]),
      );
      const solicitudesMap = new Map((sols.data ?? []).map((s) => [s.id, s.motivo]));
      if (cancelled) return;
      setMovimientos(
        data.map((m) => ({
          ...m,
          autor: m.realizado_por ? autoresMap.get(m.realizado_por) : undefined,
          solicitud: m.solicitud_id ? solicitudesMap.get(m.solicitud_id) : undefined,
        })),
      );
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [open, equipo, tab]);

  const set = <K extends keyof Form>(campo: K, valor: Form[K]) =>
    setForm((f) => ({ ...f, [campo]: valor }));

  const guardar = async () => {
    const datos = {
      tipo: form.tipo,
      unidad_id: form.unidad_id || null,
      alquilado: form.alquilado,
      activo: form.activo,
      ...Object.fromEntries(CAMPOS_TEXTO.map((c) => [c, valorTexto(form[c])])),
    } as TablesUpdate<"equipos">;

    setSaving(true);
    try {
      if (!equipo) {
        const { data, error } = await supabase
          .from("equipos")
          .insert({ ...datos, tipo: form.tipo, nota_cambio: valorTexto(nota) })
          .select("*")
          .single();
        if (error) throw error;
        toast.success("Equipo dado de alta");
        onSaved(data);
        return;
      }

      // Solo se envían los campos que cambiaron.
      const cambios = Object.fromEntries(
        Object.entries(datos).filter(
          ([campo, valor]) => equipo[campo as keyof Equipo] !== valor,
        ),
      ) as TablesUpdate<"equipos">;
      if (!Object.keys(cambios).length && !valorTexto(nota)) {
        toast.info("No hay cambios para guardar.");
        return;
      }
      const { data, error } = await supabase
        .from("equipos")
        .update({ ...cambios, nota_cambio: valorTexto(nota) })
        .eq("id", equipo.id)
        .select("*")
        .single();
      if (error) throw error;
      toast.success("Cambios guardados");
      onSaved(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el equipo.");
    } finally {
      setSaving(false);
    }
  };

  const eliminar = async () => {
    if (!equipo) return;
    setDeleting(true);
    const { error } = await supabase.from("equipos").delete().eq("id", equipo.id);
    setDeleting(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Equipo eliminado");
    setConfirmDelete(false);
    onDeleted(equipo.id);
  };

  const titulo = equipo
    ? `${tipoEquipoLabel(equipo.tipo)} ${equipo.codigo ?? `N.º ${equipo.numero}`}`
    : "Nuevo equipo";

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-words pr-6 leading-snug">{titulo}</DialogTitle>
          </DialogHeader>

          <Tabs value={tab} onValueChange={setTab}>
            {equipo && (
              <TabsList>
                <TabsTrigger value="datos">Datos</TabsTrigger>
                <TabsTrigger value="historial">
                  <History className="mr-1.5 h-4 w-4" /> Historial
                </TabsTrigger>
              </TabsList>
            )}

            <TabsContent value="datos" className="mt-4">
              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void guardar();
                }}
              >
                <fieldset disabled={saving} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label>Tipo</Label>
                      <Select value={form.tipo} onValueChange={(v) => set("tipo", v as TipoEquipo)}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TIPOS_EQUIPO.map((t) => (
                            <SelectItem key={t} value={t}>
                              {TIPO_EQUIPO_LABEL[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-codigo">Código</Label>
                      <Input
                        id="eq-codigo"
                        value={form.codigo}
                        onChange={(e) => set("codigo", e.target.value)}
                        placeholder="MP-SIS-PC016"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-modelo">Modelo</Label>
                      <Input
                        id="eq-modelo"
                        value={form.modelo}
                        onChange={(e) => set("modelo", e.target.value)}
                        placeholder="HP LaserJet Pro M127fn"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Unidad</Label>
                      <div className="flex gap-2">
                        <UnidadSelector
                          unidades={unidades}
                          value={form.unidad_id}
                          onValueChange={(v) => set("unidad_id", v)}
                          includeInactive
                          placeholder={
                            equipo?.sector_original && !form.unidad_id
                              ? `Sin vincular (${equipo.sector_original})`
                              : "Seleccioná una unidad"
                          }
                        />
                        {form.unidad_id && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => set("unidad_id", "")}
                          >
                            Quitar
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-usuario">Usuario asignado</Label>
                      <Input
                        id="eq-usuario"
                        value={form.usuario_asignado}
                        onChange={(e) => set("usuario_asignado", e.target.value)}
                        placeholder="Nombre de quien lo usa"
                      />
                    </div>
                  </div>

                  {tieneComponentes(form.tipo) && (
                    <div className="space-y-3 rounded-lg border border-border p-4">
                      <div className="text-sm font-medium">Componentes</div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="eq-cpu">Procesador</Label>
                          <Input
                            id="eq-cpu"
                            value={form.procesador}
                            onChange={(e) => set("procesador", e.target.value)}
                            placeholder="Intel i5 10400"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="eq-ram">RAM</Label>
                          <Input
                            id="eq-ram"
                            value={form.ram}
                            onChange={(e) => set("ram", e.target.value)}
                            placeholder="8GB"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="eq-disco">Almacenamiento</Label>
                          <Input
                            id="eq-disco"
                            value={form.almacenamiento}
                            onChange={(e) => set("almacenamiento", e.target.value)}
                            placeholder="240 SSD + 1TB"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="eq-so">Sistema operativo</Label>
                          <Input
                            id="eq-so"
                            value={form.sistema_operativo}
                            onChange={(e) => set("sistema_operativo", e.target.value)}
                            placeholder="Win10 64"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="eq-otros">Otros componentes</Label>
                        <Input
                          id="eq-otros"
                          value={form.otros_componentes}
                          onChange={(e) => set("otros_componentes", e.target.value)}
                          placeholder="Placa de video, lectora, etc."
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="eq-ip">IP / conexión</Label>
                      <Input
                        id="eq-ip"
                        value={form.ip}
                        onChange={(e) => set("ip", e.target.value)}
                        placeholder="192.168.0.10, DHCP, USB…"
                      />
                    </div>
                    <div className="flex flex-col justify-end gap-3 pb-1">
                      <label className="flex items-center gap-3 text-sm">
                        <Switch
                          checked={form.alquilado}
                          onCheckedChange={(v) => set("alquilado", v)}
                        />
                        Alquilado
                      </label>
                      <label className="flex items-center gap-3 text-sm">
                        <Switch checked={form.activo} onCheckedChange={(v) => set("activo", v)} />
                        {form.activo ? "En uso (activo)" : "Dado de baja"}
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="eq-obs">Observaciones</Label>
                    <Textarea
                      id="eq-obs"
                      rows={2}
                      value={form.observaciones}
                      onChange={(e) => set("observaciones", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="eq-nota">
                      {equipo ? "Detalle del cambio (queda en el historial)" : "Nota del alta"}
                    </Label>
                    <Input
                      id="eq-nota"
                      value={nota}
                      onChange={(e) => setNota(e.target.value)}
                      placeholder={
                        equipo ? "Ej: se amplió la RAM a pedido del usuario" : "Opcional"
                      }
                    />
                  </div>
                </fieldset>

                <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center">
                  {equipo && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive sm:mr-auto"
                      disabled={saving}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 className="mr-2 h-4 w-4" /> Eliminar
                    </Button>
                  )}
                  <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                    Cerrar
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? <Spinner size="sm" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? "Guardando…" : equipo ? "Guardar cambios" : "Dar de alta"}
                  </Button>
                </div>
              </form>
            </TabsContent>

            {equipo && (
              <TabsContent value="historial" className="mt-4">
                {movimientos === null ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-16 w-full" />
                    ))}
                  </div>
                ) : movimientos.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Este equipo todavía no tiene movimientos.
                  </p>
                ) : (
                  <ol className="space-y-3">
                    {movimientos.map((m) => {
                      const cambios = Object.entries(
                        (m.cambios ?? {}) as Record<string, { antes: unknown; despues: unknown }>,
                      );
                      return (
                        <li key={m.id} className="rounded-lg border border-border p-3 text-sm">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                              {MOVIMIENTO_LABEL[m.tipo] ?? m.tipo}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(m.created_at).toLocaleString("es-AR")}
                              {m.autor ? ` · ${m.autor}` : ""}
                            </span>
                          </div>
                          {m.detalle && (
                            <p className="mt-2 whitespace-pre-wrap break-words">{m.detalle}</p>
                          )}
                          {cambios.length > 0 && (
                            <ul className="mt-2 space-y-1 text-xs">
                              {cambios.map(([campo, valor]) => (
                                <li key={campo} className="break-words">
                                  <span className="text-muted-foreground">
                                    {CAMPO_LABEL[campo] ?? campo}:
                                  </span>{" "}
                                  <span className="line-through opacity-70">
                                    {formatValorCambio(campo, valor.antes)}
                                  </span>{" "}
                                  → <span className="font-medium">{formatValorCambio(campo, valor.despues)}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          {m.solicitud && (
                            <p className="mt-2 text-xs text-muted-foreground">
                              Solicitud: {m.solicitud}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </TabsContent>
            )}
          </Tabs>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={(o) => !o && !deleting && setConfirmDelete(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar equipo</AlertDialogTitle>
            <AlertDialogDescription>
              Se borra el equipo y todo su historial, y no se puede deshacer. Usalo solo para
              equipos cargados por error. Si el equipo dejó de usarse, conviene marcarlo como
              dado de baja.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Volver</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void eliminar();
              }}
            >
              {deleting && <Spinner size="sm" />}
              {deleting ? "Eliminando…" : "Eliminar equipo"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
