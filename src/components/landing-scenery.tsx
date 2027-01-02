import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/** Motion is opt-in for reduced-motion visitors; the existing scenery stays underneath. */
export function LandingScenery({ src, poster }: { src: string; poster: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const near = useRef<HTMLSpanElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Fetch nothing until the scenery is close to the screen.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      setEnabled(!preference.matches);
    }, { rootMargin: "300px" });
    if (near.current) observer.observe(near.current);
    const changed = () => {
      if (preference.matches) video.current?.pause();
      else setEnabled(true);
    };
    preference.addEventListener("change", changed);
    return () => { observer.disconnect(); preference.removeEventListener("change", changed); };
  }, []);

  useEffect(() => {
    if (enabled) void video.current?.play().catch(() => setPlaying(false));
  }, [enabled]);

  const toggle = () => {
    if (!enabled) { setEnabled(true); return; }
    if (video.current?.paused) void video.current.play().catch(() => setPlaying(false));
    else video.current?.pause();
  };

  return <>
    <span ref={near} aria-hidden="true" className="pointer-events-none absolute inset-0" />
    {enabled && !failed && <video ref={video} src={src} poster={poster} width={1920} height={1080} muted loop playsInline preload="auto" aria-hidden="true" className="landing-scenery-video" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => { setFailed(true); setPlaying(false); }} />}
    {!failed && <Button variant="outline" size="sm" className="landing-video-toggle" onClick={toggle}>{playing ? "Pause scenery" : "Play scenery"}</Button>}
  </>;
}