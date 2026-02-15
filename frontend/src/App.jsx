import { useEffect, useState } from "react";
import Auth from "./Auth";
import Chat from "./Chat";
import { me } from "./api";

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [user, setUser] = useState(null);

  useEffect(() => {
    const run = async () => {
      if (!token) return;
      const r = await me(token);
      if (r.ok) setUser(r.user);
      else {
        localStorage.removeItem("token");
        setToken("");
        setUser(null);
      }
    };
    run();
  }, [token]);

  const logout = () => {
    localStorage.removeItem("token");
    setToken("");
    setUser(null);
  };

  if (!user) return <Auth onAuth={(t) => setToken(t)} />;

  return <Chat meUserProp={user} onLogout={logout} />;
}
