import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  LogOut,
  ShieldCheck,
  BarChart3,
  Sun,
  Moon,
  Menu,
  X,
  Users,
  UserCircle,
  Network,
  Monitor,
  BellRing,
  BellOff,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { removePushSubscription, usePushNotifications } from "@/hooks/use-push-notifications";
import { Button } from "@/components/ui/button";
import { Footer } from "@/components/footer";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Spinner } from "@/components/ui/spinner";
import { NotificationsBell, type PendingSolicitud } from "@/components/notifications-bell";
import {
  CalificacionDialog,
  useSolicitudesPorCalificar,
  type SolicitudPorCalificar,
} from "@/components/calificacion";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function useTheme() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    const saved = localStorage.getItem("theme") as "dark" | "light" | null;
    const initial = saved ?? "dark";
    setTheme(initial);
    document.documentElement.classList.toggle("light", initial === "light");
    document.documentElement.classList.toggle("dark", initial === "dark");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", initial === "light" ? "#f7faf8" : "#08120c");
  }, []);
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("theme", next);
    document.documentElement.classList.toggle("light", next === "light");
    document.documentElement.classList.toggle("dark", next === "dark");
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", next === "light" ? "#f7faf8" : "#08120c");
  };
  return { theme, toggle };
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { theme, toggle } = useTheme();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const [pendingItems, setPendingItems] = useState<PendingSolicitud[]>([]);
  const [loggingOut, setLoggingOut] = useState(false);
  const [displayName, setDisplayName] = useState<string>("");
  const porCalificar = useSolicitudesPorCalificar();
  const push = usePushNotifications(isAdmin);
  const [calificando, setCalificando] = useState<SolicitudPorCalificar | null>(null);
  const previousPending = useRef<number | null>(null);
  const notificationActive = useRef(false);
  const repeatTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const alarmAudio = useRef<HTMLAudioElement | null>(null);
  const alarmSource = useRef<MediaElementAudioSourceNode | null>(null);

  const playNotificationSound = async () => {
    if (typeof window === "undefined") return;
    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = audioContext.current ?? new AudioContextClass();
    audioContext.current = context;
    const audio = alarmAudio.current ?? new Audio("/alarm.mp3");
    alarmAudio.current = audio;
    if (!alarmSource.current) {
      const source = context.createMediaElementSource(audio);
      const gain = context.createGain();
      gain.gain.value = 1.15;
      source.connect(gain);
      gain.connect(context.destination);
      alarmSource.current = source;
    }
    try {
      if (context.state === "suspended") await context.resume();
      audio.currentTime = 0;
      await audio.play();
    } catch (error) {
      console.error("No se pudo reproducir la alarma de nuevas solicitudes.", error);
    }
  };

  const stopNotificationSound = () => {
    notificationActive.current = false;
    if (repeatTimer.current) clearTimeout(repeatTimer.current);
    repeatTimer.current = null;
    if (alarmAudio.current) {
      alarmAudio.current.pause();
      alarmAudio.current.currentTime = 0;
    }
  };

  const startNotificationSound = () => {
    if (notificationActive.current) return;
    notificationActive.current = true;
    playNotificationSound();
    const repeat = () => {
      if (!notificationActive.current) return;
      playNotificationSound();
      repeatTimer.current = setTimeout(repeat, 10 * 60 * 1000);
    };
    repeatTimer.current = setTimeout(repeat, 10 * 60 * 1000);
  };

  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("nombre, apellido")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setDisplayName(`${data.nombre ?? ""} ${data.apellido ?? ""}`.trim());
      });
  }, [user]);

  useEffect(() => {
    if (!isAdmin) return;
    const load = async () => {
      const { data, count } = await supabase
        .from("solicitudes")
        .select(
          "id, motivo, urgencia, estado, fecha_creacion, solicitante_nombre, unidad_nombre_snapshot, revisada_en",
          { count: "exact" },
        )
        // Siguen contando hasta que se finalizan (o se cancelan).
        .in("estado", ["en_espera", "visto", "en_proceso", "pausado"])
        .order("fecha_creacion", { ascending: true })
        .limit(50);
      const nextPending = count ?? 0;
      setPendingItems(data ?? []);
      if (previousPending.current !== null && nextPending > previousPending.current) {
        startNotificationSound();
      }
      previousPending.current = nextPending;
      setPending(nextPending);
    };
    load();
    const channel = supabase
      .channel("solicitudes-badge")
      .on("postgres_changes", { event: "*", schema: "public", table: "solicitudes" }, load)
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
      stopNotificationSound();
      if (audioContext.current) void audioContext.current.close();
    };
  }, [isAdmin]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await removePushSubscription();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      toast.success("Sesión cerrada.");
      await navigate({ to: "/auth", replace: true });
    } catch (error) {
      console.error("No se pudo cerrar la sesión.", error);
      toast.error("No se pudo cerrar la sesión. Intentá nuevamente.");
      setLoggingOut(false);
    }
  };

  type NavSection = {
    label: string;
    icon?: typeof ShieldCheck;
    links: { to: string; label: string; icon: typeof ShieldCheck }[];
  };
  const pedidosSection: NavSection = {
    label: "Mis pedidos",
    links: [
      { to: "/nueva-solicitud", label: "Nueva solicitud", icon: PlusCircle },
      { to: "/mis-solicitudes", label: "Mis solicitudes", icon: ClipboardList },
    ],
  };
  const cuentaSection: NavSection = {
    label: "Cuenta",
    links: [{ to: "/perfil", label: "Mi perfil", icon: UserCircle }],
  };
  const adminSection: NavSection = {
    label: "Administración",
    links: [
      { to: "/admin", label: "Dashboard", icon: LayoutDashboard },
      { to: "/admin/solicitudes", label: "Solicitudes", icon: ClipboardList },
      { to: "/admin/inventario", label: "Inventario", icon: Monitor },
      { to: "/admin/estadisticas", label: "Estadísticas", icon: BarChart3 },
      { to: "/admin/usuarios", label: "Usuarios", icon: Users },
      { to: "/admin/organigrama", label: "Organigrama", icon: Network },
    ],
  };

  const sections = isAdmin
    ? [adminSection, pedidosSection, cuentaSection]
    : [pedidosSection, cuentaSection];

  const NavItems = () => (
    <div className="space-y-4">
      {sections.map((section, index) => {
        const SectionIcon = section.icon;
        return (
          <div
            key={section.label}
            className={cn(
              "space-y-0.5",
              index > 0 && "app-shell-nav-divider border-t border-border/60 pt-3",
            )}
          >
            <div className="app-shell-nav-label flex items-center gap-2 px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {SectionIcon && <SectionIcon className="h-3.5 w-3.5" />}
              {section.label}
            </div>
            {section.links.map((l) => {
              const Icon = l.icon;
              const active =
                pathname === l.to ||
                (l.to !== "/admin" && l.to !== "/perfil" && pathname.startsWith(l.to));
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "app-shell-nav-item flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "app-shell-nav-item-active bg-primary/15 text-primary"
                      : "text-foreground/80 hover:bg-accent/40 hover:text-foreground",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4" />
                    {l.label}
                  </span>
                  {l.to === "/admin/solicitudes" && pending > 0 && (
                    <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                      {pending}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        );
      })}
    </div>
  );

  const togglePush = async () => {
    if (push.status === "ios-needs-install") {
      toast.info(
        "En iPhone, primero agregá el sistema a la pantalla de inicio (Safari → Compartir → Agregar a inicio) y activá los avisos desde ese ícono.",
        { duration: 10000 },
      );
      return;
    }
    if (push.status === "denied") {
      toast.error(
        "Las notificaciones están bloqueadas para este sitio. Habilitalas desde la configuración del navegador o de la app y volvé a intentar.",
        { duration: 10000 },
      );
      return;
    }
    try {
      if (push.status === "subscribed") {
        await push.unsubscribe();
        toast.success("Avisos desactivados en este dispositivo.");
      } else if (await push.subscribe()) {
        toast.success(
          "Listo. Vas a recibir un aviso en este dispositivo con cada solicitud nueva.",
        );
      } else {
        toast.error("No se otorgó permiso para mostrar notificaciones.");
      }
    } catch (error) {
      console.error("No se pudieron configurar las notificaciones push.", error);
      toast.error("No se pudieron configurar los avisos. Intentá nuevamente.");
    }
  };

  const showPushItem =
    isAdmin &&
    (push.status === "subscribed" ||
      push.status === "unsubscribed" ||
      push.status === "denied" ||
      push.status === "ios-needs-install");

  const ProfileMenu = () => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="app-shell-user-button gap-2 pl-2 pr-3">
          <div className="app-shell-user-avatar flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-primary">
            <UserCircle className="h-4 w-4" />
          </div>
          <span className="hidden max-w-[140px] truncate text-sm sm:inline">
            {displayName || user?.email}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <div className="font-semibold">{displayName || "Mi cuenta"}</div>
          <div className="truncate text-xs font-normal text-muted-foreground">{user?.email}</div>
          <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
            <ShieldCheck className="h-3 w-3" />
            {isAdmin ? "Administrador" : "Empleado"}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate({ to: "/perfil" })}>
          <UserCircle className="mr-2 h-4 w-4" /> Mi perfil
        </DropdownMenuItem>
        <DropdownMenuItem onClick={toggle}>
          {theme === "dark" ? <Sun className="mr-2 h-4 w-4" /> : <Moon className="mr-2 h-4 w-4" />}
          Tema {theme === "dark" ? "claro" : "oscuro"}
        </DropdownMenuItem>
        {showPushItem && (
          <DropdownMenuItem onClick={togglePush} disabled={push.busy}>
            {push.busy ? (
              <Spinner size="sm" />
            ) : push.status === "subscribed" ? (
              <BellOff className="mr-2 h-4 w-4" />
            ) : (
              <BellRing className="mr-2 h-4 w-4" />
            )}
            {push.status === "subscribed"
              ? "Desactivar avisos en este dispositivo"
              : "Activar avisos en este dispositivo"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleLogout}
          disabled={loggingOut}
          className="text-destructive focus:text-destructive"
        >
          {loggingOut ? <Spinner size="sm" /> : <LogOut className="mr-2 h-4 w-4" />}
          {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Sidebar desktop */}
      <aside className="app-shell-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="flex h-16 items-center gap-2 border-b border-border px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">Soporte Sistemas</div>
            <div className="text-[11px] text-muted-foreground">Min. de Producción</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
          <NavItems />
        </nav>
      </aside>

      {/* Desktop header */}
      <header className="app-shell-header fixed inset-x-0 top-0 z-40 hidden h-16 items-center border-b border-border bg-background/80 px-6 shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur lg:flex">
        <div className="mr-auto flex items-center gap-3">
          <div className="app-shell-favicon flex h-11 w-11 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm shadow-primary/20">
            <img
              src="/escudo.png"
              alt="Ministerio de Producción"
              className="h-9 w-9 rounded-md object-contain"
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold tracking-tight text-foreground">SIG</span>
            <div className="app-shell-header-divider h-8 border-l border-border" />
            <div className="leading-tight">
              <div className="text-sm font-bold text-foreground">Área de Sistemas</div>
              <div className="text-[11px] text-muted-foreground">Ministerio de Producción</div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <NotificationsBell
            isAdmin={isAdmin}
            pending={pending}
            items={pendingItems}
            porCalificar={porCalificar}
            onCalificar={setCalificando}
            onOpen={stopNotificationSound}
          />
          <ProfileMenu />
        </div>
      </header>

      {/* Mobile header */}
      <header className="app-shell-header fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-background/80 px-4 shadow-[0_8px_24px_rgba(0,0,0,0.18)] backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="app-shell-favicon flex h-10 w-10 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <img
              src="/escudo.png"
              alt="Ministerio de Producción"
              className="h-8 w-8 rounded-sm object-contain"
            />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xl font-bold tracking-tight text-foreground">SIG</span>
            <div className="app-shell-header-divider h-7 border-l border-border" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[11px] font-semibold text-foreground">
                Área de Sistemas
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                Ministerio de Producción
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <NotificationsBell
            isAdmin={isAdmin}
            pending={pending}
            items={pendingItems}
            porCalificar={porCalificar}
            onCalificar={setCalificando}
            onOpen={stopNotificationSound}
            className="mr-1"
          />
          <ProfileMenu />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Cerrar menú de navegación" : "Abrir menú de navegación"}
            aria-expanded={open}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </header>

      {/* Mobile drawer */}
      {open && (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-x-0 bottom-0 top-14 z-20 bg-black/20 lg:hidden"
            onClick={() => setOpen(false)}
          />
          <div className="fixed inset-x-0 top-14 z-30 border-b border-border bg-sidebar px-3 py-3 lg:hidden">
            <nav className="space-y-0.5">
              <NavItems />
            </nav>
          </div>
        </>
      )}

      <main className="flex-1 pt-20 lg:pl-64 lg:pt-24">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">{children}</div>
      </main>

      <Footer />

      <CalificacionDialog solicitud={calificando} onClose={() => setCalificando(null)} />
    </div>
  );
}
