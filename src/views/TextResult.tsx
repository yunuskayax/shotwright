import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { AlertTriangle, Check, Copy, ScanText, X } from "lucide-react";
import { useT } from "../lib/i18n";

interface TextEvent {
  text: string;
  error: string | null;
}

/** Shows the text read from the screen (already on the clipboard) for a quick fix-up. */
export default function TextResult() {
  const t = useT();
  const [result, setResult] = useState<TextEvent | null>(null);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const un = listen<TextEvent>("text-captured", ({ payload }) => {
      setResult(payload);
      setText(payload.text);
      setCopied(!!payload.text);
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  useEffect(() => {
    if (!result) return;
    area.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setResult(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result]);

  if (!result) return null;

  const copy = async () => {
    await api.copyText(text);
    setCopied(true);
  };
  const lines = text ? text.split("\n").length : 0;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setResult(null)}>
      <div className="modal text-result" role="dialog" aria-label={t("ocr.title")}>
        <header>
          <span className="card-icon">
            <ScanText size={18} />
          </span>
          <div className="modal-title">
            <strong>{t("ocr.title")}</strong>
            <span>
              {result.error
                ? t("ocr.failed")
                : text
                  ? copied
                    ? t("ocr.copied", { n: lines })
                    : t("ocr.edited")
                  : t("ocr.none")}
            </span>
          </div>
          <button className="icon-btn" onClick={() => setResult(null)} title={t("common.close")}>
            <X size={18} />
          </button>
        </header>
        {result.error ? (
          <p className="ocr-error">
            <AlertTriangle size={16} /> {result.error}
          </p>
        ) : (
          <textarea
            ref={area}
            value={text}
            spellCheck={false}
            placeholder={t("ocr.none")}
            onChange={(e) => {
              setText(e.target.value);
              setCopied(false);
            }}
          />
        )}
        <footer>
          <span className="row-hint">{t("ocr.hint")}</span>
          {!result.error && (
            <button className="btn primary" onClick={copy} disabled={!text || copied}>
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t("ocr.done") : t("ocr.copy")}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
