import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Circle, GripVertical, LoaderCircle, Mic, MicOff, Pause, Play, Square, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { useT } from "../lib/i18n";
import { useAppState } from "../lib/settings";
import "./recorder.css";

type Format = "mp4" | "gif";
type Status = {
  state: "idle" | "ready" | "recording" | "paused" | "saving";
  elapsedMs: number;
  width: number;
  height: number;
  format: Format;
  audio: string[];
};

function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** The small always-on-top bar that starts, pauses and stops a recording. */
export default function RecorderBar() {
  const t = useT();
  const { settings } = useAppState();
  const [status, setStatus] = useState<Status | null>(null);
  const [format, setFormat] = useState<Format>("mp4");
  const [systemAudio, setSystemAudio] = useState(true);
  const [mic, setMic] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Elapsed time ticks locally between status updates.
  const base = useRef({ ms: 0, at: performance.now() });
  const [, force] = useState(0);
  const initialised = useRef(false);

  useEffect(() => {
    document.documentElement.classList.add("is-recorder");
  }, []);

  // Start from the last choices.
  useEffect(() => {
    if (!settings || initialised.current) return;
    initialised.current = true;
    setFormat(settings.videoFormat);
    setSystemAudio(settings.recordSystemAudio);
    setMic(settings.recordMicrophone);
  }, [settings]);

  const apply = useCallback((s: Status) => {
    base.current = { ms: s.elapsedMs, at: performance.now() };
    setStatus(s);
  }, []);

  useEffect(() => {
    invoke<Status>("recorder_status").then(apply).catch(() => {});
    const un = listen<Status>("recorder-changed", (e) => apply(e.payload));
    return () => {
      un.then((f) => f());
    };
  }, [apply]);

  useEffect(() => {
    if (status?.state !== "recording") return;
    const id = window.setInterval(() => force((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [status?.state]);

  const begin = async () => {
    setError(null);
    for (let n = 3; n > 0; n--) {
      setCountdown(n);
      await new Promise((r) => setTimeout(r, 700));
    }
    setCountdown(null);
    try {
      await invoke("recorder_start", {
        options: { format, systemAudio: format === "mp4" && systemAudio, microphone: format === "mp4" && mic },
      });
    } catch (e) {
      setError(String(e));
    }
  };

  const cancel = () => invoke("recorder_cancel");
  const stop = () => invoke("recorder_stop").catch((e) => setError(String(e)));
  const pause = (paused: boolean) => invoke("recorder_pause", { paused });

  // Esc backs out before recording starts.
  useEffect(() => {
    if (status?.state !== "ready") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
      if (e.key === "Enter" && countdown === null) begin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const elapsed =
    status?.state === "recording" ? base.current.ms + (performance.now() - base.current.at) : status?.elapsedMs ?? 0;

  if (!status) return <div className="rec-bar" />;

  return (
    <div className="rec-bar" data-state={status.state}>
      <span className="grip" data-tauri-drag-region title={t("rec.move")}>
        <GripVertical size={16} data-tauri-drag-region />
      </span>

      {status.state === "ready" && countdown === null && (
        <>
          <button className="rec-go" onClick={begin} title={`${t("rec.start")} (Enter)`}>
            <Circle size={12} fill="currentColor" /> {t("rec.start")}
          </button>
          <div className="seg">
            {(["mp4", "gif"] as const).map((f) => (
              <button key={f} className={format === f ? "on" : ""} onClick={() => setFormat(f)}>
                {f.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            className={`toggle ${format === "mp4" && systemAudio ? "on" : ""}`}
            disabled={format === "gif"}
            onClick={() => setSystemAudio((v) => !v)}
            title={format === "gif" ? t("rec.gifNoAudio") : t("rec.systemAudio")}
          >
            {format === "mp4" && systemAudio ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>
          <button
            className={`toggle ${format === "mp4" && mic ? "on" : ""}`}
            disabled={format === "gif"}
            onClick={() => setMic((v) => !v)}
            title={format === "gif" ? t("rec.gifNoAudio") : t("rec.microphone")}
          >
            {format === "mp4" && mic ? <Mic size={17} /> : <MicOff size={17} />}
          </button>
          <span className="dims" data-tauri-drag-region>
            {status.width} × {status.height}
          </span>
          <button className="icon" onClick={cancel} title={`${t("common.cancel")} (Esc)`}>
            <X size={18} />
          </button>
        </>
      )}

      {countdown !== null && (
        <span className="countdown" data-tauri-drag-region>
          {t("rec.startsIn")} <b>{countdown}</b>
        </span>
      )}

      {(status.state === "recording" || status.state === "paused") && (
        <>
          <span className={`dot ${status.state}`} />
          <span className="time" data-tauri-drag-region>
            {clock(elapsed)}
          </span>
          <span className="sources" data-tauri-drag-region>
            {status.audio.includes("system") && <Volume2 size={15} />}
            {status.audio.includes("microphone") && <Mic size={15} />}
            <span>{status.format.toUpperCase()}</span>
          </span>
          {status.state === "recording" ? (
            <button className="icon" onClick={() => pause(true)} title={t("rec.pause")}>
              <Pause size={18} fill="currentColor" />
            </button>
          ) : (
            <button className="icon" onClick={() => pause(false)} title={t("rec.resume")}>
              <Play size={18} fill="currentColor" />
            </button>
          )}
          <button className="rec-stop" onClick={stop} title={t("rec.stop")}>
            <Square size={13} fill="currentColor" /> {t("rec.stop")}
          </button>
          <button className="icon" onClick={cancel} title={t("rec.discard")}>
            <Trash2 size={17} />
          </button>
        </>
      )}

      {status.state === "saving" && (
        <span className="saving">
          <LoaderCircle size={16} className="spin" /> {t("rec.saving")}
        </span>
      )}

      {error && (
        <span className="rec-error" title={error}>
          {error}
        </span>
      )}
    </div>
  );
}

/** Coloured border drawn around the area being recorded (click-through). */
export function RecFrame() {
  const [state, setState] = useState("ready");
  useEffect(() => {
    document.documentElement.classList.add("is-recorder");
    invoke<Status>("recorder_status")
      .then((s) => setState(s.state))
      .catch(() => {});
    const un = listen<Status>("recorder-changed", (e) => setState(e.payload.state));
    return () => {
      un.then((f) => f());
    };
  }, []);
  return <div className="rec-frame" data-state={state} />;
}
