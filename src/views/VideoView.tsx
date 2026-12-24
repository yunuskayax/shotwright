import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ExternalLink, FolderOpen, Loader2, Play, RotateCcw, Scissors, X } from "lucide-react";
import { api, captureUrl, CaptureItem, MediaInfo } from "../lib/api";
import { useT } from "../lib/i18n";

/** "1:05.3" */
function fmt(ms: number) {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest.toFixed(1).padStart(4, "0")}`;
}

/** The cut point a trim starting at `ms` really starts at. */
function snapStart(info: MediaInfo, ms: number) {
  let best = 0;
  for (const p of info.cutPointsMs) {
    if (p <= ms) best = p;
    else break;
  }
  return best;
}

const MIN_MS = 200;

/** Plays a finished recording (MP4 or GIF) and trims it. */
export default function VideoView({
  item,
  onBack,
  onOpen,
}: {
  item: CaptureItem;
  onBack: () => void;
  onOpen: (item: CaptureItem) => void;
}) {
  const t = useT();
  const src = captureUrl(item);
  const isGif = item.kind === "gif";
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<HTMLDivElement>(null);

  const [trimming, setTrimming] = useState(false);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [playhead, setPlayhead] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const playToEnd = useRef<number | null>(null);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  useEffect(() => {
    if (trimming) video.current?.pause();
  }, [trimming]);

  useEffect(() => {
    setInfo(null);
    setTrimming(false);
    api
      .mediaInfo(item.fileName)
      .then((i) => {
        setInfo(i);
        setRange([0, i.durationMs]);
      })
      .catch(() => setInfo(null));
  }, [item.fileName, item.createdMs]);

  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 3500);
    return () => window.clearTimeout(id);
  }, [status]);

  const duration = info?.durationMs ?? 0;
  const realStart = useMemo(() => (info && !isGif ? snapStart(info, range[0]) : range[0]), [info, range, isGif]);

  const seek = (ms: number) => {
    const v = video.current;
    if (v) v.currentTime = ms / 1000;
    setPlayhead(ms);
  };

  // Follow the video and stop at the end of the selection when asked.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const tick = () => {
      const ms = v.currentTime * 1000;
      setPlayhead(ms);
      if (playToEnd.current !== null && ms >= playToEnd.current) {
        v.pause();
        playToEnd.current = null;
      }
    };
    v.addEventListener("timeupdate", tick);
    return () => v.removeEventListener("timeupdate", tick);
  }, [src]);

  const msAt = useCallback(
    (clientX: number) => {
      const r = track.current?.getBoundingClientRect();
      if (!r || !duration) return 0;
      return Math.round(Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration);
    },
    [duration],
  );

  const drag = (which: "start" | "end" | "head") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    video.current?.pause();
    playToEnd.current = null;
    const move = (ev: PointerEvent) => {
      const ms = msAt(ev.clientX);
      if (which === "head") return seek(ms);
      const [s, en] = rangeRef.current;
      const next: [number, number] =
        which === "start" ? [Math.min(ms, en - MIN_MS), en] : [s, Math.max(ms, s + MIN_MS)];
      rangeRef.current = next;
      setRange(next);
      if (!isGif) seek(which === "start" ? next[0] : next[1]);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    move(e.nativeEvent);
  };

  const playSelection = () => {
    const v = video.current;
    if (!v) return;
    v.currentTime = realStart / 1000;
    playToEnd.current = range[1];
    void v.play();
  };

  const save = async (replace: boolean) => {
    setBusy(true);
    video.current?.pause();
    try {
      const next = await api.trimVideo(item.fileName, range[0], range[1], replace);
      const kept = (await api.mediaInfo(next.fileName).catch(() => null))?.durationMs ?? range[1] - realStart;
      setStatus({ ok: true, text: t("video.trimmed", { d: fmt(kept) }) });
      setTrimming(false);
      onOpen(next);
    } catch (e) {
      setStatus({ ok: false, text: t("video.trimFailed", { e: String(e) }) });
    } finally {
      setBusy(false);
    }
  };

  const pct = (ms: number) => (duration ? `${(ms / duration) * 100}%` : "0%");
  const changed = range[0] > 0 || range[1] < duration;

  return (
    <div className="editor video-view">
      <header className="ed-top">
        <button className="icon-btn" onClick={onBack} title={t("ed.back")}>
          <ArrowLeft size={18} />
        </button>
        <div className="ed-title">
          <span className="ed-name">{item.fileName.replace(/\.(mp4|gif)$/i, "")}</span>
          <span className="ed-dims">
            {isGif ? "GIF" : "MP4"}
            {item.width > 0 && ` · ${item.width} × ${item.height}`}
            {duration > 0 && ` · ${fmt(duration)}`}
          </span>
        </div>
        <div className="ed-actions">
          <button
            className={`btn ${trimming ? "active" : ""}`}
            onClick={() => setTrimming((v) => !v)}
            disabled={!info || busy}
          >
            <Scissors size={16} /> {t("video.trim")}
          </button>
          <button className="icon-btn" onClick={() => api.reveal(item.fileName)} title={t("common.showInFolder")}>
            <FolderOpen size={18} />
          </button>
          <button className="btn" onClick={() => api.open(item.fileName)}>
            <ExternalLink size={16} /> {t("video.openPlayer")}
          </button>
        </div>
      </header>
      <div className={`video-stage ${trimming ? "with-trim" : ""}`}>
        {isGif ? (
          <img src={src} alt={item.fileName} />
        ) : (
          <video ref={video} src={src} controls={!trimming} autoPlay={!trimming} />
        )}
      </div>

      {trimming && info && (
        <div className="trim-panel">
          <div className="trim-row">
            <span className="trim-time">{fmt(isGif ? range[0] : realStart)}</span>
            <div className="trim-track" ref={track} onPointerDown={isGif ? undefined : drag("head")}>
              <div className="trim-cuts">
                {!isGif &&
                  info.cutPointsMs.map((p) => <i key={p} style={{ left: pct(p) }} />)}
              </div>
              <div className="trim-shade" style={{ left: 0, width: pct(range[0]) }} />
              <div className="trim-shade" style={{ left: pct(range[1]), right: 0 }} />
              {!isGif && realStart < range[0] && (
                <div className="trim-snap" style={{ left: pct(realStart), width: `calc(${pct(range[0])} - ${pct(realStart)})` }} />
              )}
              <div className="trim-sel" style={{ left: pct(range[0]), width: `calc(${pct(range[1])} - ${pct(range[0])})` }} />
              <div className="trim-handle start" style={{ left: pct(range[0]) }} onPointerDown={drag("start")} />
              <div className="trim-handle end" style={{ left: pct(range[1]) }} onPointerDown={drag("end")} />
              {!isGif && <div className="trim-head" style={{ left: pct(playhead) }} />}
            </div>
            <span className="trim-time">{fmt(range[1])}</span>
          </div>
          <div className="trim-row actions">
            <span className="trim-hint">
              {t("video.keep", { d: fmt(range[1] - (isGif ? range[0] : realStart)) })}
              {" · "}
              {isGif ? t("video.trimHint") : t("video.keyframeNote")}
            </span>
            {!isGif && (
              <button className="btn" onClick={playSelection} disabled={busy}>
                <Play size={15} /> {t("video.playSelection")}
              </button>
            )}
            <button className="icon-btn" onClick={() => setRange([0, duration])} disabled={!changed || busy} title={t("video.reset")}>
              <RotateCcw size={16} />
            </button>
            <button className="btn" onClick={() => save(true)} disabled={!changed || busy}>
              {t("video.replace")}
            </button>
            <button className="btn primary" onClick={() => save(false)} disabled={!changed || busy}>
              {busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />}
              {busy ? t("video.trimming") : t("video.saveNew")}
            </button>
          </div>
        </div>
      )}

      {status && (
        <div className="toast">
          {status.ok ? <Check size={15} color="var(--ok)" /> : <X size={15} color="var(--danger, #f87171)" />} {status.text}
        </div>
      )}
    </div>
  );
}
