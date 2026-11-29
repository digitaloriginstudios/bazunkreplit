import { useEffect, useRef, useState } from "react";

export type ShortPlayback = {
  player: string;
  thumbnail: string;
  manifest: string;
  mp4?: string;
  captionVtt: string | null;
  expiresAt: number;
};

export function ShortPlayer({
  media,
  title,
  onPlay,
  onEnded,
  preferences,
}: {
  media: ShortPlayback;
  title: string;
  onPlay?: () => void;
  onEnded?: () => void;
  preferences?: {videoAutoplay?: boolean; videoMuted?: boolean; videoLoop?: boolean; videoDataSaver?: boolean};
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(false);
  const [captions, setCaptions] = useState<string>();
  useEffect(() => {
    if (!media.captionVtt) return;
    const url = URL.createObjectURL(
      new Blob([media.captionVtt], { type: "text/vtt" }),
    );
    setCaptions(url);
    return () => URL.revokeObjectURL(url);
  }, [media.captionVtt]);
  useEffect(() => {
    const node = video.current;
    if (!node || fallback || media.mp4) return;
    if (node.canPlayType("application/vnd.apple.mpegurl")) {
      node.src = media.manifest;
      return;
    }
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import("hls.js")
      .then(({ default: Hls }) => {
        if (disposed) return;
        if (!Hls.isSupported()) {
          setFallback(true);
          return;
        }
        const hls = new Hls({ enableWebVTT: false, autoStartLoad: !preferences?.videoDataSaver, startLevel: preferences?.videoDataSaver ? 0 : -1 });
        destroy = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) setFallback(true);
        });
        hls.loadSource(media.manifest);
        hls.attachMedia(node);
        const start = () => hls.startLoad();
        if (preferences?.videoDataSaver) node.addEventListener("play", start, {once:true});
        destroy = () => {node.removeEventListener("play",start);hls.destroy();};
      })
      .catch(() => {
        if (!disposed) setFallback(true);
      });
    return () => {
      disposed = true;
      destroy?.();
    };
  }, [media.manifest, media.mp4, fallback, preferences?.videoDataSaver]);

  return fallback && !media.mp4 ? (
    <iframe
      className="aspect-[9/16] max-h-[62dvh] w-full rounded-lg bg-black"
      src={media.player}
      title={title}
      allowFullScreen
    />
  ) : (
    <video
      ref={video}
      className="aspect-[9/16] max-h-[62dvh] w-full rounded-lg bg-black object-contain"
      aria-label={title}
      controls
      playsInline
      autoPlay={preferences?.videoAutoplay === true && !preferences?.videoDataSaver}
      muted={preferences?.videoMuted === true}
      loop={preferences?.videoLoop === true}
      preload={preferences?.videoDataSaver ? "none" : "metadata"}
      crossOrigin="anonymous"
      poster={media.thumbnail}
      src={media.mp4 ? `${media.mp4}#t=0.001` : undefined}
      onError={() => { if (!media.mp4) setFallback(true); }}
      onPlay={onPlay}
      onEnded={onEnded}
    >
      <track
        kind="captions"
        label="English"
        srcLang="en"
        src={captions}
        default
      />
    </video>
  );
}
