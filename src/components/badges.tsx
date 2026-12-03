import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { AlertTriangle, Clock, CircleDot, CircleCheck, CircleX, Eye, Pause } from "lucide-react";

export function UrgenciaBadge({ value }: { value: "urgente" | "normal" }) {
  if (value === "urgente")
    return (
      <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive">
        <AlertTriangle className="mr-1 h-3 w-3" /> Urgente
      </Badge>
    );
  return (
    <Badge variant="outline" className="border-border text-muted-foreground">
      Normal
    </Badge>
  );
}

export type EstadoSolicitudValue =
  | "en_espera"
  | "en_proceso"
  | "finalizado"
  | "cancelado"
  | "visto"
  | "pausado";

/** Colores de cada estado (fondo suave, borde y texto), en el mismo estilo que el aviso "Editada". */
export const ESTADO_COLOR: Record<EstadoSolicitudValue, string> = {
  en_espera: "border-yellow-500/40 bg-yellow-500/15 text-yellow-700 dark:text-yellow-400",
  en_proceso: "border-blue-500/40 bg-blue-500/15 text-blue-700 dark:text-blue-400",
  finalizado: "border-green-500/40 bg-green-500/15 text-green-700 dark:text-green-400",
  pausado: "border-zinc-500/40 bg-zinc-500/15 text-zinc-700 dark:text-zinc-300",
  cancelado: "border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-400",
  visto: "border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-400",
};

const ESTADO_INFO: Record<EstadoSolicitudValue, { label: string; icon: typeof Clock }> = {
  en_espera: { label: "En espera", icon: Clock },
  en_proceso: { label: "En proceso", icon: CircleDot },
  finalizado: { label: "Finalizado", icon: CircleCheck },
  pausado: { label: "Pausado", icon: Pause },
  cancelado: { label: "Cancelado", icon: CircleX },
  visto: { label: "Visto", icon: Eye },
};

export function EstadoBadge({ value }: { value: EstadoSolicitudValue }) {
  const { label, icon: Icon } = ESTADO_INFO[value] ?? ESTADO_INFO.finalizado;
  return (
    <Badge variant="outline" className={cn("rounded-full", ESTADO_COLOR[value])}>
      <Icon className="mr-1 h-3 w-3" /> {label}
    </Badge>
  );
}
