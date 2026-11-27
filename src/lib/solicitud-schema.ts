import { z } from "zod";

// Mismas reglas que valida la base de datos al crear o editar una solicitud.
export const solicitudSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(3, "El motivo debe tener al menos 3 caracteres.")
    .max(120, "El motivo no puede superar los 120 caracteres."),
  descripcion: z
    .string()
    .trim()
    .min(5, "La descripción debe tener al menos 5 caracteres.")
    .max(1000, "La descripción no puede superar los 1000 caracteres."),
  urgencia: z.enum(["urgente", "normal"], { message: "Seleccioná el nivel de urgencia." }),
});
