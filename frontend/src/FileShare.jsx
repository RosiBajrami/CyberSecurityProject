import { useEffect, useMemo, useRef, useState } from "react";
import sodium from "libsodium-wrappers";

const API = "http://localhost:4000";
const DEMO_SHARED_KEY = "my-demo-shared-secret-32bytes!!";

function toB64(u8) {
  return btoa(String.fromCharCode(...u8));
}

async function uploadEncryptedFile(file, nonceB64, cipherU8) {
  const token = localStorage.getItem("token");

  const form = new FormData();
  form.append("cipher", new Blob([cipherU8], { type: "application/octet-stream" }), "cipher.bin");
  form.append("originalName", file.name);
  form.append("nonceB64", nonceB64);
  form.append("mimeType", file.type || "application/octet-stream");
  form.append("expiresMinutes", "10");

  const res = await fetch(`${API}/api/files/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  return res.json();
}

export default function FileShare({ roomId, mode = "upload", onUploaded }) {
  const [fileToUpload, setFileToUpload] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef(null);

  const meta = useMemo(() => {
    if (!fileToUpload) return null;
    return { name: fileToUpload.name, size: fileToUpload.size };
  }, [fileToUpload]);

  useEffect(() => {
    setMsg("");
  }, [fileToUpload, roomId]);

  if (mode !== "upload") return null;

  const pick = () => fileInputRef.current?.click?.();

  const upload = async () => {
    try {
      setMsg("");
      if (!roomId) return setMsg("Select a user/room first.");
      if (!fileToUpload) return setMsg("Choose a file first.");

      setBusy(true);
      await sodium.ready;

      const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);
      const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);

      const plainBuf = await fileToUpload.arrayBuffer();
      const plainU8 = new Uint8Array(plainBuf);
      const cipherU8 = sodium.crypto_secretbox_easy(plainU8, nonce, key);

      const r = await uploadEncryptedFile(fileToUpload, toB64(nonce), cipherU8);
      if (!r.ok) return setMsg(r.message || "Upload failed");

      setMsg("Uploaded ✅ One-time link sent in chat.");
      onUploaded?.({ 
  url: r.download.url, 
  name: fileToUpload.name, 
  size: fileToUpload.size 
});

      setFileToUpload(null);
    } catch (e) {
      setMsg(e?.message || "Upload error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sc-fs">
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: "none" }}
        onChange={(e) => setFileToUpload(e.target.files?.[0] || null)}
      />

      <div className={`sc-fsDrop ${fileToUpload ? "hasFile" : ""}`} onClick={pick}>
        <div className="sc-fsDropTitle">Selected file</div>
        <div className="sc-fsDropMeta">
          {meta ? (
            <>
              <span className="sc-fsFileName">{meta.name}</span>
              <span className="sc-fsDot">•</span>
              <span>{meta.size} B</span>
            </>
          ) : (
            <span style={{ opacity: 0.75 }}>No file selected</span>
          )}
        </div>
      </div>

      <div className="amActions" style={{ padding: 0, borderTop: "none" }}>
        <button className="sc-btn" type="button" onClick={() => setFileToUpload(null)} style={{ padding: "10px 14px" }}>
          Cancel
        </button>

        <button
          className="sc-btn sc-btnPrimary"
          type="button"
          onClick={upload}
          disabled={!fileToUpload || busy || !roomId}
          style={{ padding: "10px 14px" }}
        >
          {busy ? "Uploading..." : "Upload Encrypted"}
        </button>
      </div>

      {msg && <div className={`sc-fsMsg ${msg.includes("✅") ? "ok" : "err"}`}>{msg}</div>}
    </div>
  );
}
