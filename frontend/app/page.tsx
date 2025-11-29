"use client";

import { useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

type UserItem = {
  username: string;
  socketId?: string | null;
};

export default function Home() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("Please log in");
  const [isCalling, setIsCalling] = useState(false);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [remoteUsername, setRemoteUsername] = useState<string | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  // Create socket connection after login
  useEffect(() => {
    if (!currentUser) return;

    const s = io(BACKEND_URL);
    setSocket(s);

    s.on("connect", () => {
      setStatus(`Connected as ${currentUser}`);
      s.emit("register", { username: currentUser });
      refreshUsers();
    });

    s.on("incoming-call", async ({ fromUsername, offer }) => {
      setStatus(`Incoming call from ${fromUsername}`);
      setRemoteUsername(fromUsername);
      await ensurePeerConnection(fromUsername);

      if (!pcRef.current) return;

      await pcRef.current.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pcRef.current.createAnswer();
      await pcRef.current.setLocalDescription(answer);

      s.emit("answer-call", { callerUsername: fromUsername, answer, fromUsername: currentUser });
      setStatus("Call answered");
      setIsCalling(true);
    });

    s.on("call-answered", async ({ fromUsername, answer }) => {
      setStatus(`Call answered by ${fromUsername}`);
      if (!pcRef.current) return;
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
      setIsCalling(true);
    });

    s.on("ice-candidate", async ({ fromUsername, candidate }) => {
      if (!pcRef.current || !candidate) return;
      try {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("Error adding received ice candidate", err);
      }
    });

    s.on("call-error", ({ message }) => {
      setStatus(`Call error: ${message}`);
      setIsCalling(false);
    });

    return () => {
      s.disconnect();
      setSocket(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  const refreshUsers = async () => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/users`);
      const data = await res.json();
      if (data.users) {
        setUsers(data.users.filter((u: UserItem) => u.username !== currentUser));
      }
    } catch (err) {
      console.error("Failed to load users", err);
    }
  };

  const ensurePeerConnection = async (targetUsername: string | null) => {
    if (pcRef.current) return;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });

    pc.onicecandidate = (event) => {
      if (event.candidate && socket && targetUsername && currentUser) {
        socket.emit("ice-candidate", {
          targetUsername,
          candidate: event.candidate,
          fromUsername: currentUser
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = event.streams[0];
      }
    };

    // Get user media
    if (!localStreamRef.current) {
      localStreamRef.current = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true
      });
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
    }

    localStreamRef.current.getTracks().forEach((track) => {
      localStreamRef.current && pc.addTrack(track, localStreamRef.current);
    });

    pcRef.current = pc;
  };

  const handleAuth = async (mode: "login" | "register") => {
    if (!username || !password) {
      setStatus("Enter username and password");
      return;
    }
    try {
      const res = await fetch(`${BACKEND_URL}/api/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(data.error || `${mode} failed`);
        return;
      }
      setCurrentUser(username);
      setStatus(`${mode === "login" ? "Logged in" : "Registered"} as ${username}`);
      setUsername("");
      setPassword("");
      await refreshUsers();
    } catch (err) {
      console.error(`${mode} error`, err);
      setStatus(`${mode} error`);
    }
  };

  const startCall = async (callee: string) => {
    if (!socket || !currentUser) {
      setStatus("You must be logged in to call");
      return;
    }
    setRemoteUsername(callee);
    setIsCalling(true);
    await ensurePeerConnection(callee);
    if (!pcRef.current) return;

    const offer = await pcRef.current.createOffer();
    await pcRef.current.setLocalDescription(offer);

    socket.emit("call-user", {
      calleeUsername: callee,
      offer,
      fromUsername: currentUser
    });
    setStatus(`Calling ${callee}...`);
  };

  const hangUp = () => {
    setIsCalling(false);
    setStatus("Call ended");
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-start",
        padding: "2rem",
        gap: "1.5rem"
      }}
    >
      <h1 style={{ fontSize: "2rem", fontWeight: 700 }}>WebRTC Call with Login</h1>

      {/* Auth section */}
      <section
        style={{
          width: "100%",
          maxWidth: "480px",
          background: "#020617",
          borderRadius: "0.75rem",
          padding: "1rem",
          border: "1px solid "#1f2937",
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem"
        }}
      >
        <p style={{ fontWeight: 600, marginBottom: "0.25rem" }}>Login or Register</p>
        <input
          type="text"
          placeholder="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          style={{
            padding: "0.5rem 0.75rem",
            borderRadius: "0.5rem",
            border: "1px solid "#4b5563",
            background: "#020617",
            color: "#e5e7eb"
          }}
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{
            padding: "0.5rem 0.75rem",
            borderRadius: "0.5rem",
            border: "1px solid "#4b5563",
            background: "#020617",
            color: "#e5e7eb"
          }}
        />
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <button
            onClick={() => handleAuth("login")}
            style={{
              flex: 1,
              padding: "0.6rem 1rem",
              borderRadius: "999px",
              border: "none",
              background: "#22c55e",
              color: "#020617",
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Login
          </button>
          <button
            onClick={() => handleAuth("register")}
            style={{
              flex: 1,
              padding: "0.6rem 1rem",
              borderRadius: "999px",
              border: "1px solid "#3b82f6",
              background: "transparent",
              color: "#3b82f6",
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Register
          </button>
        </div>
        <p style={{ fontSize: "0.8rem", color: "#9ca3af" }}>
          Demo users (already in database): <strong>alice</strong>, <strong>bob</strong>,{" "}
          <strong>charlie</strong> (password: <strong>password123</strong>).
        </p>
      </section>

      {currentUser && (
        <p style={{ color: "#9ca3af" }}>
          Logged in as <span style={{ color: "#22c55e" }}>{currentUser}</span>
        </p>
      )}

      <p style={{ color: "#e5e7eb" }}>Status: {status}</p>

      {/* Users list and call controls */}
      {currentUser && (
        <section
          style={{
            width: "100%",
            maxWidth: "480px",
            background: "#020617",
            borderRadius: "0.75rem",
            padding: "1rem",
            border: "1px solid "#1f2937",
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem"
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "0.25rem"
            }}
          >
            <p style={{ fontWeight: 600 }}>Online users</p>
            <button
              onClick={refreshUsers}
              style={{
                padding: "0.3rem 0.8rem",
                borderRadius: "999px",
                border: "1px solid "#4b5563",
                background: "transparent",
                color: "#e5e7eb",
                fontSize: "0.8rem",
                cursor: "pointer"
              }}
            >
              Refresh
            </button>
          </div>
          {users.length === 0 && (
            <p style={{ fontSize: "0.85rem", color: "#9ca3af" }}>
              No other users loaded yet. Open another browser window and log in as a different user.
            </p>
          )}
          {users.map((u) => (
            <div
              key={u.username}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "0.4rem 0",
                borderBottom: "1px solid #111827"
              }}
            >
              <span>
                {u.username}
                {u.socketId ? (
                  <span style={{ color: "#22c55e", marginLeft: "0.4rem", fontSize: "0.75rem" }}>
                    online
                  </span>
                ) : (
                  <span style={{ color: "#9ca3af", marginLeft: "0.4rem", fontSize: "0.75rem" }}>
                    offline
                  </span>
                )}
              </span>
              <button
                onClick={() => startCall(u.username)}
                disabled={!u.socketId || isCalling}
                style={{
                  padding: "0.3rem 0.9rem",
                  borderRadius: "999px",
                  border: "none",
                  background: !u.socketId || isCalling ? "#4b5563" : "#22c55e",
                  color: "#020617",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  cursor: !u.socketId || isCalling ? "not-allowed" : "pointer"
                }}
              >
                Call
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Video section */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: "1rem",
          width: "100%",
          maxWidth: "800px"
        }}
      >
        <div
          style={{
            background: "#020617",
            borderRadius: "0.75rem",
            padding: "0.75rem",
            border: "1px solid "#1f2937"
          }}
        >
          <p style={{ marginBottom: "0.5rem", fontWeight: 600 }}>Local Video</p>
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            style={{ width: "100%", borderRadius: "0.5rem", backgroundColor: "#000" }}
          />
        </div>
        <div
          style={{
            background: "#020617",
            borderRadius: "0.75rem",
            padding: "0.75rem",
            border: "1px solid "#1f2937"
          }}
        >
          <p style={{ marginBottom: "0.5rem", fontWeight: 600 }}>
            Remote Video {remoteUsername ? `(${remoteUsername})` : ""}
          </p>
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            style={{ width: "100%", borderRadius: "0.5rem", backgroundColor: "#000" }}
          />
        </div>
      </div>

      <button
        onClick={hangUp}
        style={{
          marginTop: "0.75rem",
          padding: "0.6rem 1.4rem",
          borderRadius: "999px",
          border: "1px solid "#ef4444",
          background: "transparent",
          color: "#ef4444",
          fontWeight: 600,
          cursor: "pointer"
        }}
      >
        Hang Up
      </button>
    </main>
  );
}


