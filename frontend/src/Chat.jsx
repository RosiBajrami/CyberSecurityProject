import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import sodium from "libsodium-wrappers";
import AttachmentModal from "./AttachmentModal";
import TwoFASetupModal from "./TwoFASetupModal";
import "./chat.css";

const API = "http://localhost:4000";
const token = localStorage.getItem("token");

const socket = io("http://localhost:4000", {
  auth: { token },
});

const DEMO_SHARED_KEY = "my-demo-shared-secret-32bytes!!";

function toB64(u8) {
  return btoa(String.fromCharCode(...u8));
}
function fromB64(b64) {
  return new Uint8Array(atob(b64).split("").map((c) => c.charCodeAt(0)));
}
function roomIdFor(a, b) {
  return [a, b].sort().join("__");
}

function parseFileText(text) {
  if (typeof text !== "string") return null;
  if (!text.startsWith("FILE: ")) return null;

  const raw = text.replace("FILE: ", "").trim();

  if (raw.startsWith("{")) {
    try {
      const obj = JSON.parse(raw);
      if (obj?.url) return obj;
    } catch {}
  }

  return { url: raw, name: "Encrypted file", size: null };
}

function prettySize(bytes) {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

async function downloadCipher(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.message || `Download failed (${res.status})`);
  }

  const nonceB64 = res.headers.get("X-Nonce-B64");
  const originalName = decodeURIComponent(res.headers.get("X-Original-Name") || "download.bin");

  const cipherBuf = await res.arrayBuffer();
  return { nonceB64, originalName, cipherU8: new Uint8Array(cipherBuf) };
}

export default function Chat({ meUserProp, onLogout }) {
  const [ready, setReady] = useState(false);
  const [search, setSearch] = useState("");

  const [users, setUsers] = useState([]);
  const [meUser, setMeUser] = useState(null);
  const [partner, setPartner] = useState(null);

  const [msg, setMsg] = useState("");
  const [messages, setMessages] = useState([]);

  const [attachOpen, setAttachOpen] = useState(false);

  const [busyDecryptUrl, setBusyDecryptUrl] = useState("");
  const [toast, setToast] = useState("");

  const [twoFAOpen, setTwoFAOpen] = useState(false);

  const listRef = useRef(null);

  useEffect(() => {
    if (meUserProp) setMeUser(meUserProp);
  }, [meUserProp]);

  const roomId = useMemo(() => {
    if (!meUser || !partner) return "";
    return roomIdFor(meUser.userId, partner.id);
  }, [meUser, partner]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (users || [])
      .filter((u) => u.id !== meUser?.userId)
      .filter((u) => {
        if (!q) return true;
        const name = (u.username || "").toLowerCase();
        const email = (u.email || "").toLowerCase();
        return name.includes(q) || email.includes(q);
      });
  }, [users, meUser?.userId, search]);

  useEffect(() => {
    (async () => {
      await sodium.ready;
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    const load = async () => {
      const rMe = await fetch(`${API}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((x) => x.json());

      if (rMe.ok) setMeUser(rMe.user);

      const rUsers = await fetch(`${API}/api/users`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((x) => x.json());

      if (rUsers.ok) setUsers(rUsers.users || []);
    };

    load();
  }, []);

  useEffect(() => {
    if (!roomId || !ready) return;

    const loadHistory = async () => {
      setMessages([]);
      socket.emit("join_room", { roomId });

      const r = await fetch(`${API}/api/messages/${roomId}`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then((x) => x.json());

      if (!r?.ok) return;

      const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);

      const decoded = (r.messages || []).map((m) => {
        try {
          const nonce = fromB64(m.nonce);
          const cipher = fromB64(m.cipher);
          const plainU8 = sodium.crypto_secretbox_open_easy(cipher, nonce, key);
          const plain = new TextDecoder().decode(plainU8);
          return { text: plain, time: m.time, from: m.from?.username || "unknown", status: "delivered" };
        } catch {
          return { text: "[Decrypt failed]", time: m.time, from: m.from?.username || "unknown", status: "delivered" };
        }
      });

      setMessages(decoded);
    };

    loadHistory();
  }, [roomId, ready]);

  useEffect(() => {
    if (!ready) return;

    const handler = (payload) => {
      try {
        const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);
        const nonce = fromB64(payload.nonce);
        const cipher = fromB64(payload.cipher);

        const plainU8 = sodium.crypto_secretbox_open_easy(cipher, nonce, key);
        const plain = new TextDecoder().decode(plainU8);

        const fromName = payload.from?.username || "unknown";
        const t = payload.time;

        setMessages((prev) => {
          const isMeEcho = fromName === meUser?.username;
          if (isMeEcho) {
            const idx = prev.findIndex((m) => m.from === fromName && m.time === t);
            if (idx !== -1) {
              const copy = [...prev];
              copy[idx] = { ...copy[idx], status: "delivered" };
              return copy;
            }
          }
          return [...prev, { text: plain, time: t, from: fromName, status: "delivered" }];
        });
      } catch {
        setMessages((prev) => [
          ...prev,
          { text: "[Decrypt failed]", time: payload.time, from: payload.from?.username || "unknown", status: "delivered" },
        ]);
      }
    };

    socket.on("private_message", handler);
    return () => socket.off("private_message", handler);
  }, [ready, meUser?.username]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, partner?.id]);

  const send = () => {
    if (!ready || !msg.trim() || !roomId) return;

    const clientTime = new Date().toISOString();

    const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);
    const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);

    const plainU8 = new TextEncoder().encode(msg);
    const cipher = sodium.crypto_secretbox_easy(plainU8, nonce, key);

    setMessages((prev) => [...prev, { text: msg, time: clientTime, from: meUser?.username || "me", status: "sent" }]);

    socket.emit("private_message", {
      roomId,
      nonce: toB64(nonce),
      cipher: toB64(cipher),
      time: clientTime,
    });

    setMsg("");
  };

  const emitEncryptedText = (text) => {
    if (!ready || !roomId) return;

    const clientTime = new Date().toISOString();

    const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);
    const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);

    const plainU8 = new TextEncoder().encode(text);
    const cipher = sodium.crypto_secretbox_easy(plainU8, nonce, key);

    setMessages((prev) => [...prev, { text, time: clientTime, from: meUser?.username || "me", status: "sent" }]);

    socket.emit("private_message", {
      roomId,
      nonce: toB64(nonce),
      cipher: toB64(cipher),
      time: clientTime,
    });
  };

  const decryptAndDownload = async (url) => {
    try {
      if (!ready) return;
      setBusyDecryptUrl(url);
      setToast("");

      const { nonceB64, originalName, cipherU8 } = await downloadCipher(url);

      const key = sodium.crypto_generichash(32, DEMO_SHARED_KEY);
      const nonce = sodium.from_base64(nonceB64, sodium.base64_variants.ORIGINAL);

      const plainU8 = sodium.crypto_secretbox_open_easy(cipherU8, nonce, key);

      const blob = new Blob([plainU8], { type: "application/octet-stream" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = originalName;
      a.click();
      URL.revokeObjectURL(a.href);

      setToast("Downloaded & decrypted ✅ (link used once).");
      setTimeout(() => setToast(""), 2500);
    } catch (e) {
      setToast(e?.message || "Decrypt error");
      setTimeout(() => setToast(""), 3500);
    } finally {
      setBusyDecryptUrl("");
    }
  };

  return (
    <div className="chatPage">
      <div className="sc-card">
        <div className="sc-inner">
          <aside className="sc-sidebar">
            <div className="sc-brandRow">
              <div>
                <div className="sc-brand">SecureChat</div>
              </div>

              <button className="sc-btn" style={{ padding: "10px 12px" }} onClick={onLogout} title="Logout">
                Logout
              </button>
            </div>

            <button
              className="sc-btn sc-btnPrimary"
              style={{ padding: "10px 12px", width: "100%", marginTop: 10 }}
              onClick={() => setTwoFAOpen(true)}
              title="Enable 2FA"
            >
              2FA
            </button>

            <div className="sc-meRow">
              <div className="sc-avatar">👤</div>
              <div className="sc-meInfo">
                <div className="sc-meName">{meUser?.username || "..."}</div>
                <div className="sc-meMeta">Profile</div>
              </div>
            </div>

            <div className="sc-search">
              <input placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>

            <div className="sc-contacts">
              {filteredUsers.map((u) => (
                <button
                  key={u.id}
                  onClick={() => {
                    setPartner(u);
                    setSearch("");
                  }}
                  className={`sc-userBtn ${partner?.id === u.id ? "sc-userBtnActive" : ""}`}
                >
                  <div className="sc-avatar">{u.username?.[0]?.toUpperCase() || "U"}</div>
                  <div className="sc-userMeta">
                    <div className="sc-userName">{u.username}</div>
                    <div className="sc-userEmail">{u.email}</div>
                  </div>
                </button>
              ))}
            </div>
          </aside>

          <main className="sc-main">
            <div className="sc-topbar">
              <div className="sc-chatHeader">
                <div className="sc-chatName">{partner ? partner.username : "Select a user"}</div>
                <div className={`sc-status ${partner ? "online" : ""}`}>{partner ? "Online" : "No chat selected"}</div>
              </div>
            </div>

            <div className="sc-messages" ref={listRef}>
              {!ready && <div className="sc-sub">Loading crypto...</div>}

              {toast && (
                <div style={{ marginBottom: 12 }}>
                  <div className={`sc-fsMsg ${toast.includes("✅") ? "ok" : "err"}`}>{toast}</div>
                </div>
              )}

              {messages.map((m, i) => {
                const isMe = m.from === meUser?.username;
                const file = parseFileText(m.text);
                const isFile = !!file;

                return (
                  <div key={i} className={`sc-row ${isMe ? "sc-right" : "sc-left"}`}>
                    <div className={`sc-bubble ${isMe ? "sc-bubbleMe" : ""}`}>
                      <div className="sc-from">{m.from}</div>

                      {isFile ? (
                        <div className="sc-text">
                          <div style={{ fontWeight: 900, marginBottom: 6 }}>{file.name || "Encrypted file"}</div>

                          {file.size != null && (
                            <div className="sc-sub" style={{ marginBottom: 10 }}>
                              {prettySize(file.size)} • Encrypted
                            </div>
                          )}

                          <button
                            className="sc-btn sc-btnPrimary"
                            style={{ padding: "10px 14px" }}
                            disabled={!ready || busyDecryptUrl === file.url}
                            onClick={() => decryptAndDownload(file.url)}
                          >
                            {busyDecryptUrl === file.url ? "Decrypting..." : "Decrypt & Download"}
                          </button>
                        </div>
                      ) : (
                        <div className="sc-text">{m.text}</div>
                      )}

                      <div className="sc-time" style={{ display: "flex", gap: 10, justifyContent: "flex-end", alignItems: "center" }}>
                        <span>
                          {(() => {
                            const d = new Date(m.time);
                            const dd = String(d.getDate()).padStart(2, "0");
                            const mm = String(d.getMonth() + 1).padStart(2, "0");
                            const yyyy = d.getFullYear();
                            const hh = String(d.getHours()).padStart(2, "0");
                            const min = String(d.getMinutes()).padStart(2, "0");
                            return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
                          })()}
                        </span>

                        {isMe && <span style={{ opacity: 0.75, fontWeight: 900 }}>{m.status === "delivered" ? "✓✓" : "✓"}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="sc-bottom">
              <div className="sc-composer" style={{ gridTemplateColumns: "auto 1fr auto", gap: 10 }}>
                <button className="iconBtn" onClick={() => setAttachOpen(true)} disabled={!roomId || !ready} title="Attach file">
                  📎
                </button>

                <input
                  className="sc-input"
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                  placeholder={roomId ? "Type a message..." : "Select a user first..."}
                  disabled={!roomId}
                />

                <button className="sc-btn" onClick={send} disabled={!ready || !roomId}>
                  Send
                </button>
              </div>
            </div>
          </main>
        </div>
      </div>

      {attachOpen && (
        <AttachmentModal
          open={attachOpen}
          onClose={() => setAttachOpen(false)}
          roomId={roomId}
          onUploaded={({ url, name, size }) => {
            emitEncryptedText(`FILE: ${JSON.stringify({ url, name, size })}`);
            setAttachOpen(false);
          }}
        />
      )}

      {twoFAOpen && (
        <TwoFASetupModal open={twoFAOpen} onClose={() => setTwoFAOpen(false)} token={token} />
      )}
    </div>
  );
}
