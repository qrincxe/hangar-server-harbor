import type { ReactNode } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import type { SolarIcon } from "@/components/icons";
import { Archive, ArrowRight, Compass, Gamepad2, Globe, HardDrive, Keyboard, Puzzle, RefreshCw, Users } from "@/components/icons";

import { PageHeader } from "@/components/common";
import { GettingStarted } from "@/components/getting-started";
import { useTour } from "@/components/tour";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { useStatus } from "@/hooks/use-panel";
import type { Role } from "@/lib/api/types";

export const Route = createFileRoute("/_authenticated/guide")({
  head: () => ({
    meta: [
      { title: "Guide — MinePanel" },
      { name: "description", content: "Getting started with MinePanel: first steps, how each part works and answers to common questions." },
      { property: "og:title", content: "Guide — MinePanel" },
      { property: "og:description", content: "Getting started with MinePanel: first steps, how each part works and answers to common questions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GuidePage,
});

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded border bg-surface px-1.5 py-0.5 font-mono text-[0.8em] text-foreground">{children}</code>;
}

interface Topic {
  icon: SolarIcon;
  title: string;
  body: ReactNode;
  link?: { to: "/servers" | "/nodes" | "/users"; label: string };
  roles?: Role[];
}

const TOPICS: Topic[] = [
  {
    icon: Gamepad2,
    title: "Connecting from Minecraft",
    body: (
      <>
        Every server has its own address: your VPS address plus a port, shown on the server's Overview tab. In Minecraft, open
        Multiplayer, choose Add Server and paste it. Ports are handed out automatically starting at <Code>25565</Code>.
      </>
    ),
    link: { to: "/servers", label: "Open servers" },
  },
  {
    icon: Puzzle,
    title: "Plugins and mods",
    body: (
      <>
        Paper, Purpur and Spigot servers get a Plugins tab; Fabric, Forge, NeoForge and Quilt servers get a Mods tab. Search
        Modrinth or Hangar, pick a version that matches your server and install it. Restart the server to load it.
      </>
    ),
  },
  {
    icon: Globe,
    title: "Worlds and the live map",
    body: (
      <>
        The Worlds tab lists every world in a server. Create a new one from a seed, switch the server between worlds or
        regenerate one; the server must be stopped for that. The Map tab sets up BlueMap and then shows a 3D map of the
        world right inside the panel.
      </>
    ),
  },
  {
    icon: Archive,
    title: "Backups and schedules",
    body: (
      <>
        The Backups tab saves the whole server folder as one archive and can restore it later. Under Schedules you can run
        backups, restarts or console commands automatically, for example a backup every night.
      </>
    ),
  },
  {
    icon: Users,
    title: "Giving other people access",
    body: (
      <>
        There is no public sign-up. Create accounts under Users and choose, per server, what each person may do: use the
        console, edit files, manage players, install plugins and so on.
      </>
    ),
    link: { to: "/users", label: "Manage users" },
    roles: ["admin"],
  },
  {
    icon: HardDrive,
    title: "Adding another VPS",
    body: (
      <>
        Need more room? Add a node, run the one-line command it gives you on the new machine, and it shows up as a place to
        create servers. Everything is still managed from this panel.
      </>
    ),
    link: { to: "/nodes", label: "Open nodes" },
    roles: ["admin"],
  },
  {
    icon: RefreshCw,
    title: "Updating MinePanel",
    body: (
      <>
        On the VPS, inside the MinePanel folder, run <Code>sudo bash update.sh</Code>. Updating never touches your Minecraft
        servers or their worlds. Run the same command after changing the settings file.
      </>
    ),
    roles: ["admin"],
  },
  {
    icon: Keyboard,
    title: "Keyboard shortcut",
    body: (
      <>
        Press <Code>Ctrl K</Code> (<Code>⌘K</Code> on a Mac) anywhere to search pages and servers.
      </>
    ),
  },
];

const FAQ: { q: string; a: ReactNode; roles?: Role[] }[] = [
  {
    q: "My server won't start. What now?",
    a: (
      <>
        Open the server's Console tab: the last lines almost always say why. The most common causes are too little memory for
        the chosen version or modpack, and a plugin or mod built for a different Minecraft version.
      </>
    ),
  },
  {
    q: "The server is running but nobody can connect.",
    a: (
      <>
        Check that you copied the full address including the port. If your VPS provider has its own firewall in its control
        panel, allow ports <Code>25565–25665</Code> there for both TCP and UDP. The installer opens them on the machine itself
        when its firewall is active.
      </>
    ),
  },
  {
    q: "I forgot my password.",
    a: (
      <>
        An administrator can set a new one under Users. If you are the only administrator, run{" "}
        <Code>docker compose exec panel minepanel reset-password your-username</Code> on the VPS.
      </>
    ),
  },
  {
    q: "Why can't I change the port or RCON settings in Properties?",
    a: <>MinePanel manages those so that servers never collide with each other. Everything else in server.properties is yours to edit.</>,
  },
  {
    q: "Hangar search shows nothing.",
    a: (
      <>
        Hangar needs a key. Add it as <Code>HANGAR_API_TOKEN</Code> in the <Code>.env</Code> file on the VPS and run the update
        command. Modrinth works without a key.
      </>
    ),
    roles: ["admin"],
  },
  {
    q: "Where are my server files kept?",
    a: (
      <>
        On the VPS under <Code>/var/lib/minepanel</Code>, one folder per server. Updating or uninstalling MinePanel leaves that
        folder alone.
      </>
    ),
    roles: ["admin"],
  },
];

function GuidePage() {
  const status = useStatus();
  const tour = useTour();
  const role = status.data?.user?.role ?? "user";
  const topics = TOPICS.filter((t) => !t.roles || t.roles.includes(role));
  const faq = FAQ.filter((f) => !f.roles || f.roles.includes(role));

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Guide"
        description="First steps, how each part of the panel works, and answers to common questions."
        actions={
          <Button variant="outline" onClick={tour.start}>
            <Compass /> Take the tour
          </Button>
        }
      />

      <GettingStarted role={role} />

      <h2 className="enter mt-10 mb-3 text-sm font-medium text-muted-foreground">How things work</h2>
      <div className="stagger grid gap-3 sm:grid-cols-2">
        {topics.map((t) => (
          <article key={t.title} className="panel lift flex flex-col p-5">
            <div className="flex size-9 items-center justify-center rounded-lg border bg-surface text-primary">
              <t.icon className="size-4" />
            </div>
            <h3 className="mt-4 text-sm font-medium">{t.title}</h3>
            <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">{t.body}</p>
            {t.link ? (
              <Link to={t.link.to} className="group mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                {t.link.label} <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            ) : null}
          </article>
        ))}
      </div>

      <h2 className="enter mt-10 mb-3 text-sm font-medium text-muted-foreground">Common questions</h2>
      <div className="panel enter px-5">
        <Accordion type="single" collapsible>
          {faq.map((f) => (
            <AccordionItem key={f.q} value={f.q} className="last:border-0">
              <AccordionTrigger className="text-left text-sm">{f.q}</AccordionTrigger>
              <AccordionContent className="text-sm leading-relaxed text-muted-foreground">{f.a}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </div>
  );
}
