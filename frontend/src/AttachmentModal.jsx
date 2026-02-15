import { useEffect, useRef } from "react";
import FileShare from "./FileShare";

export default function AttachmentModal({ open, onClose, roomId, onUploaded }) {
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;

    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);

    setTimeout(() => boxRef.current?.focus?.(), 0);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="amOverlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="amModal" role="dialog" aria-modal="true" tabIndex={-1} ref={boxRef}>
        <div className="amHead">
          <div>
            <div className="amTitle">Attach a file</div>
            <div className="amSub">The file is encrypted in your browser before upload.</div>
          </div>

          <button className="amClose" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="amBody">
          <FileShare
            roomId={roomId}
            mode="upload"
            onUploaded={onUploaded}
          />
        </div>
      </div>
    </div>
  );
}
