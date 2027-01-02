import { Suspense, lazy, useCallback, useState } from "react";
import { ClientOnly, Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Terminal, Globe, Users, ShieldCheck, Network, Puzzle, Check, ChevronDown, Server, Folder, Archive } from "@/components/icons";
import { Logo, LogoMark } from "@/components/logo";
import { WorldBackdrop } from "@/components/world-backdrop";
import { LandingScenery } from "@/components/landing-scenery";
import sceneryVideo from "@/assets/minepanel-scenery.mp4.asset.json";
import sceneryImage from "@/assets/overworld.webp.asset.json";
import { LIVE } from "@/lib/api/client";
import { PixelAvatar, BlockIcon } from "@/components/pixel-art";
import { Button } from "@/components/ui/button";
import { BlockStrip, Cube, MineCube, Reveal, ScrollDepth, Tilt } from "@/components/landing/effects";
import { B } from "@/components/landing/voxel-data";
import type { WorldKind } from "@/components/landing/voxel-data";
import { WORLDS } from "@/components/landing/voxel-icons";

const LandingWorld = lazy(() => import("@/components/landing/world-3d"));

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "MinePanel — Your world. Your rules." },
    { name: "description", content: "Your Minecraft Servers. Your Infrastructure. Your Control. Meet MinePanel, the self-hosted Minecraft server panel for your next adventure." },
    { property: "og:title", content: "MinePanel — Your world. Your rules." },
    { property: "og:description", content: "A Minecraft-first panel. Manage worlds, players, plugins and nodes on your own infrastructure." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: LandingPage,
});

const previews = [
  { name: "Console", icon: Terminal, title: "A command center for your next adventure.", description: "Live output, power controls and resource usage. Everything you need to keep your world running, without living in a terminal." },
  { name: "Worlds", icon: Globe, title: "New seed. New story. Same control.", description: "Create worlds, choose a seed and switch between adventures. Explore your world with the built-in BlueMap viewer." },
  { name: "Players", icon: Users, title: "Your community, down to the last slot.", description: "Browse players, inspect inventories and manage your community from a Minecraft-style player control center." },
] as const;

function LandingPage() {
  const [preview, setPreview] = useState(0);
  const selected = previews[preview] ?? previews[0];
  const [night, setNight] = useState(false);
  const [world, setWorld] = useState<WorldKind>("meadow");
  const sky = world === "ember" || world === "void" ? world : night ? "night" : world === "frost" ? "frost" : "day";
  const [flat, setFlat] = useState(false);
  const noWebGL = useCallback(() => setFlat(true), []);
  const video = LIVE ? "/images/minepanel-scenery.mp4" : sceneryVideo.url;
  const poster = LIVE ? "/images/overworld.webp" : sceneryImage.url;
  return (
    <div className="landing-page">
      <ScrollDepth />
      <header className="landing-nav">
        <Link to="/" aria-label="MinePanel home"><Logo /></Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
          <a href="#features">Features</a><a href="#explore">Explore the panel</a><a href="#start">Get started</a>
        </nav>
        <Button asChild variant="outline" className="landing-btn landing-btn-stone h-10"><Link to="/dashboard">Open panel <ArrowRight /></Link></Button>
      </header>
      <main>
        <section className="landing-hero" data-night={night} data-world={world} data-flat={flat} aria-labelledby="landing-title">
          <div className="landing-sky" aria-hidden="true">{(["night", "frost", "ember", "void"] as const).map((k) => <i key={k} data-for={k} data-on={sky === k} />)}</div>
          {flat && <><WorldBackdrop immersive /><LandingScenery src={video} poster={poster} /></>}
          <div className="landing-hero-shade" aria-hidden="true" />
          {!flat && <ClientOnly fallback={null}><Suspense fallback={null}><LandingWorld night={night} onNight={setNight} world={world} onWorld={setWorld} onFail={noWebGL} /></Suspense></ClientOnly>}
          <div className="landing-hero-content enter">
            <span className="landing-eyebrow"><span className="size-1.5 bg-primary" /> MADE FOR MINECRAFT. BUILT FOR YOU.</span>
            <h1 id="landing-title">Your world.<br /><span>Your rules.</span></h1>
            <p className="landing-tagline">Your Minecraft Servers. Your Infrastructure. Your Control.</p>
            <p className="landing-description">Less managing. More crafting. A beautifully simple panel for the worlds you build and the people you play with.</p>
            <div className="landing-cta">
              <Button asChild size="lg" className="landing-btn h-12 px-7"><Link to="/dashboard">Enter your panel <ArrowRight /></Link></Button>
              <Button asChild variant="outline" size="lg" className="landing-btn landing-btn-stone h-12 px-7"><a href="#explore"><Terminal /> Take a look around</a></Button>
            </div>
            <div className="landing-assurances"><span><Check /> Self-hosted</span><span><Check /> Minecraft-first</span><span><Check /> Standalone & multi-node</span></div>
            {!flat && <p className="landing-psst">Psst. That island is real. Mine it, pet the animals, or travel to another world.</p>}
          </div>
          <BlockStrip block={flat ? B.GRASS : WORLDS[world].ground} className="landing-surface" />
        </section>

        <section id="features" className="landing-section scroll-mt-24">
          <Reveal className="landing-section-heading"><span className="landing-kicker">YOUR NEXT UPGRADE</span><h2>All your blocks.<br className="sm:hidden" /> In one place.</h2><p>Built around Minecraft. Not the other way around.</p></Reveal>
          <div className="landing-feature-grid">
            {[
              { icon: Server, title: "Servers, sorted.", text: "Start, stop and monitor your servers from one place. Paper, Spigot, Purpur and more.", label: "THE COMMAND CENTER", blocks: [B.IRON, B.COAL, B.GOLD, B.DIAMOND] },
              { icon: Puzzle, title: "Make it your own.", text: "Find plugins on Modrinth and Hangar, or upload your own JAR. Your perfect setup, without the hassle.", label: "PLUG IN. PLAY ON.", blocks: [B.TNT, B.GLOW, B.AMBER, B.VIOLET] },
              { icon: ShieldCheck, title: "Your keys. Your kingdom.", text: "Run on your own VPS. Give your team exactly the server access and permissions they need.", label: "YOU'RE IN CONTROL", blocks: [B.DIAMOND, B.OBSIDIAN, B.GOLD, B.MAGMA] },
            ].map(({ icon: Icon, title, text, label, blocks }, i) => <Reveal key={title} delay={i * 90}><Tilt className="h-full"><article className="landing-feature landing-mc"><MineCube blocks={blocks} label="Break this block" className="landing-feature-cube" size={38} /><span className="landing-icon"><Icon className="size-6" /></span><span className="landing-card-label">{label}</span><h3>{title}</h3><p>{text}</p></article></Tilt></Reveal>)}
          </div>
        </section>

        <section id="explore" className="landing-section landing-explore scroll-mt-24">
          <Reveal className="landing-section-heading"><span className="landing-kicker">LOOK INSIDE</span><h2>Feels like Minecraft.<br />Works like a dream.</h2><p>Pick a tab. Get a feel for your new command center.</p></Reveal>
          <Reveal className="landing-showcase landing-mc">
            <div className="landing-showcase-copy">
              <div className="landing-tabs" role="tablist" aria-label="Panel preview">
                {previews.map(({ name, icon: Icon }, i) => <button key={name} id={`preview-tab-${i}`} type="button" role="tab" aria-selected={preview === i} aria-controls="preview-content" onClick={() => setPreview(i)} onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); const next = (i + (e.key === "ArrowRight" ? 1 : -1) + previews.length) % previews.length; setPreview(next); e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus(); } }}><Icon className="size-4" />{name}</button>)}
              </div>
              <div key={preview} className="enter"><h3>{selected.title}</h3><p>{selected.description}</p></div>
              <Link to="/dashboard" className="landing-text-link">Explore your panel <ArrowRight className="size-4" /></Link>
            </div>
            <Tilt strength={9} className="landing-preview-tilt"><div id="preview-content" role="tabpanel" aria-labelledby={`preview-tab-${preview}`} className="landing-preview">
              <div className="landing-preview-bar"><div className="flex items-center gap-2"><LogoMark className="size-5" /><span>MinePanel</span></div><span className="landing-sample">ILLUSTRATIVE PREVIEW</span></div>
              <div key={preview} className="landing-preview-body enter">
                {preview === 0 ? <><div className="flex items-center gap-3"><BlockIcon software="paper" className="size-10" /><div><h4>The Overworld</h4><p>Sample server · Paper</p></div></div><div className="landing-console"><p><span>[Server]</span> Preparing your next adventure…</p><p><span>[Server]</span> Loading world: the_overworld</p><p><span>[Server]</span> Preparing spawn area</p><p className="text-primary">[Server] Done! Your world awaits.</p><div className="mt-6 flex items-center gap-2 text-muted-foreground"><span className="text-primary">❯</span> Your commands belong here<span className="landing-cursor" /></div></div><div className="landing-preview-footer"><Terminal className="size-3.5" /> Live console in your panel <span className="ml-auto">Not connected to a server</span></div></> : preview === 1 ? <><h4>Your worlds</h4><p>Every adventure starts with a seed.</p><div className="landing-world-card"><WorldBackdrop welcome /><div className="relative"><span className="landing-card-label">SAMPLE WORLD</span><h5>The Overworld</h5><p>A fresh start, one block at a time.</p></div><Globe className="relative size-7 text-primary" /></div><div className="landing-world-row"><Folder className="size-5 text-primary" /><span>World files</span><Archive className="ml-auto size-5 text-muted-foreground" /><span>Backups</span></div></> : <><h4>Your people. Your world.</h4><p>Sample players · illustrative inventory</p><div className="landing-players">{["Steve", "Alex"].map(name => <div key={name}><PixelAvatar name={name} className="size-11" /><div><h5>{name}</h5><p>Player control center</p></div><Users className="ml-auto size-4 text-muted-foreground" /></div>)}</div><div className="landing-inventory">{["Inventory", "Ender Chest", "Statistics", "Actions"].map(text => <span key={text}>{text}</span>)}</div></>}
              </div>
            </div></Tilt>
          </Reveal>
        </section>

        <BlockStrip block={B.DIRT} className="landing-layer" />

        <section className="landing-section"><Reveal className="landing-nodes landing-mc"><span className="landing-icon"><Network className="size-6" /></span><div><span className="landing-kicker">ROOM TO GROW</span><h2>One world or a whole network.</h2><p>Start on a single VPS. Add nodes when your community grows.<br />One dashboard keeps everything together—even when your servers are miles apart.</p></div><div className="landing-net" role="img" aria-label="One panel connects to multiple nodes"><Cube block={B.GRASS} className="landing-net-panel" /><span className="landing-net-label">YOUR PANEL</span><svg className="landing-net-wires" viewBox="0 0 240 44" aria-hidden="true"><path d="M120 0V22H36V44" /><path d="M120 0V44" /><path d="M120 22H204V44" /></svg><div className="landing-net-nodes">{[1, 2, 3].map(n => <div key={n}><MineCube blocks={[B.COBBLE, B.IRON, B.GOLD, B.DIAMOND]} label={`Upgrade node ${n}`} /><span className="landing-net-label">NODE {n}</span></div>)}</div></div></Reveal></section>

        <BlockStrip block={B.STONE} className="landing-layer" />

        <section id="start" className="landing-section scroll-mt-24">
          <Reveal className="landing-start landing-mc"><LandingScenery src={video} poster={poster} /><div className="landing-start-shade" aria-hidden="true" /><div className="landing-start-body"><span className="landing-kicker">YOUR SPAWN POINT</span><h2>Let’s build something great.</h2><p>Already running MinePanel? Your next adventure is a click away.</p><Button asChild size="lg" className="landing-btn mt-6 h-12"><Link to="/dashboard">Open your dashboard <ArrowRight /></Link></Button><details className="landing-install"><summary>New to self-hosting MinePanel? <ChevronDown className="size-4" /></summary><p>Install MinePanel on your own Ubuntu or Debian VPS from your copy of the project. Run the included installer, open your panel’s address, and create your first administrator using the setup code. Then connect your node and create your first server. Public account registration is disabled.</p></details></div></Reveal>
        </section>
        <BlockStrip block={B.DIAMOND} className="landing-layer" />
        <section className="landing-section landing-faq"><div><span className="landing-kicker">BEFORE YOU DIG IN</span><h2>A few good questions.</h2></div><div>{[
          ["Is MinePanel a Minecraft hosting service?", "No. MinePanel is a self-hosted management panel. You provide the VPS and run your Minecraft servers on your own infrastructure."],
          ["Can I keep my Minecraft server on a separate machine?", "Yes. The dashboard and your Minecraft node can run on different machines. You can also connect multiple nodes to one panel."],
          ["Can I move my dashboard later?", "Yes. The included migration helper packs your dashboard settings and data for restoration on another machine. Your separate Minecraft node can stay where it is."],
        ].map(([q, a]) => <details key={q} className="landing-mc"><summary>{q}<ChevronDown className="size-4 shrink-0" /></summary><p>{a}</p></details>)}</div></section>
      </main>
      <BlockStrip block={B.OBSIDIAN} className="landing-bedrock" />
      <footer className="landing-footer"><Logo /><p>Built for the worlds you haven’t made yet.</p><span>Not affiliated with Mojang or Microsoft.</span><a href="#landing-title">Back to top ↑</a></footer>
    </div>
  );
}
