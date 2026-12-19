(() => {
  // ── CONTROL PANEL ─────────────────────────────────────────
  const SUPABASE_URL = "https://zvhjebxyxtverelhvpvr.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Gl0xesCkYDokYxuErzk12g_1Xhh8ZwP";
  const SYNC_INTERVAL_MS = 10000; // Sends updates every 10 seconds
  // ──────────────────────────────────────────────────────────



  // 1. Resilient Device ID (localStorage + Cookie backup) & Reopen Counter
  function readCookie(name) {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }
  function writeCookie(name, value) {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=31536000; path=/; SameSite=Lax`;
  }

  let deviceId = localStorage.getItem("analytics_device_id") || readCookie("analytics_device_id");
  const visitNumber = parseInt(localStorage.getItem("analytics_visit_count") || "0", 10) + 1;
  if (!deviceId) {
    deviceId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  }
  try {
    localStorage.setItem("analytics_device_id", deviceId);
    localStorage.setItem("analytics_visit_count", String(visitNumber));
  } catch { /* Private mode fallback */ }
  writeCookie("analytics_device_id", deviceId);

  // 2. Capture URL Share Tag (?g=, ?ref=, ?guest=, ?tag=, ?from=, ?utm_source=)
  function captureUrlTag() {
    const params = new URLSearchParams(location.search);
    const keys = ["g", "ref", "guest", "tag", "from", "utm_source"];
    let found = "";
    for (const k of keys) {
      const v = (params.get(k) || "").trim();
      if (v) {
        found = v.slice(0, 40);
        break;
      }
    }
    if (found) {
      try { localStorage.setItem("analytics_url_tag", found); } catch {}
      writeCookie("analytics_url_tag", found);
      return found;
    }
    return localStorage.getItem("analytics_url_tag") || readCookie("analytics_url_tag") || "";
  }

  const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const state = {
    p_session_id: sessionId,
    p_device_id: deviceId,
    p_visit_number: visitNumber,
    p_page: location.pathname,
    p_referrer: document.referrer || "Direct",
    p_user_agent: navigator.userAgent,
    p_screen: `${window.innerWidth}x${window.innerHeight}`,
    p_ip: "Unknown",
    p_city: "Unknown",
    p_region: "Unknown",
    p_country: "Unknown",
    p_total_seconds: 0,
    p_section_seconds: {},
    p_clicks: [],
    p_device_model: "Unknown",
    p_fingerprint_id: "Unknown",
    p_url_tag: captureUrlTag(),
  };

  let dirty = true;

  // 3. Lightweight Hardware Fingerprint (WebGL GPU + Canvas + Screen + DPR + CPU + Timezone)
  function getWebGLSignature() {
    try {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
      if (!gl) return "no-webgl";
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const vendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
      const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      return `${vendor || ""}|${renderer || ""}`;
    } catch {
      return "webgl-err";
    }
  }

  function getCanvasSignature() {
    try {
      const c = document.createElement("canvas");
      c.width = 220;
      c.height = 48;
      const ctx = c.getContext("2d");
      if (!ctx) return "no-2d";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#f0e6d2";
      ctx.fillRect(0, 0, 220, 48);
      ctx.fillStyle = "#2b4c7e";
      ctx.font = "15px 'Arial', sans-serif";
      ctx.fillText("fp-sig-2026 ✦ 123", 8, 8);
      ctx.strokeStyle = "rgba(180, 60, 90, 0.7)";
      ctx.beginPath();
      ctx.arc(170, 24, 16, 0, Math.PI * 1.5);
      ctx.stroke();
      return c.toDataURL().slice(-64);
    } catch {
      return "canvas-err";
    }
  }

  async function hashShort(str) {
    try {
      if (crypto?.subtle) {
        const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
        return [...new Uint8Array(buf)]
          .slice(0, 6)
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      }
    } catch {}
    // Deterministic fallback for non-HTTPS local testing
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")).slice(0, 12);
  }

  async function computeFingerprint() {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || String(new Date().getTimezoneOffset());
      const raw = [
        getWebGLSignature(),
        getCanvasSignature(),
        `${screen.width}x${screen.height}x${screen.colorDepth || 0}`,
        String(Math.round((window.devicePixelRatio || 1) * 100)),
        String(navigator.hardwareConcurrency || 0),
        String(navigator.deviceMemory || 0),
        String(navigator.maxTouchPoints || 0),
        tz,
        navigator.platform || "",
      ].join("||");
      state.p_fingerprint_id = await hashShort(raw);
      dirty = true;
    } catch {}
  }

  // 4. Fetch IP & Geographical Area
  async function fetchGeo() {
    try {
      const res = await fetch("https://ipwho.is/");
      const data = await res.json();
      if (data && data.success !== false) {
        state.p_ip = data.ip || "Unknown";
        state.p_city = data.city || "Unknown";
        state.p_region = data.region || "Unknown";
        state.p_country = data.country || "Unknown";
        dirty = true;
      }
    } catch {}
  }

  // 5. Detect Device Model & Browser
  async function detectDeviceModel() {
    const ua = navigator.userAgent || "";
    const browser =
      /WhatsApp/i.test(ua) ? "WhatsApp" :
      /Instagram/i.test(ua) ? "Instagram" :
      /FBAN|FBAV/i.test(ua) ? "Facebook" :
      /Edg\//i.test(ua) ? "Edge" :
      /SamsungBrowser/i.test(ua) ? "Samsung Browser" :
      /OPR|Opera/i.test(ua) ? "Opera" :
      /Firefox|FxiOS/i.test(ua) ? "Firefox" :
      /CriOS|Chrome/i.test(ua) ? "Chrome" :
      /Safari/i.test(ua) ? "Safari" : "Browser";

    if (navigator.userAgentData?.getHighEntropyValues) {
      try {
        const hints = await navigator.userAgentData.getHighEntropyValues([
          "model",
          "platform",
          "platformVersion",
        ]);
        const platform = hints.platform || (navigator.userAgentData.mobile ? "Mobile" : "Desktop");
        const majorVer = hints.platformVersion ? hints.platformVersion.split(".")[0] : "";
        if (hints.model) {
          state.p_device_model = `${hints.model} (${platform}${majorVer && majorVer !== "0" ? ` ${majorVer}` : ""} · ${browser})`;
          dirty = true;
          return;
        }
        if (platform && platform !== "Unknown") {
          state.p_device_model = `${platform} · ${browser}`;
          dirty = true;
          return;
        }
      } catch {}
    }

    if (/iPhone/i.test(ua)) {
      state.p_device_model = `iPhone (${browser})`;
    } else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) {
      state.p_device_model = `iPad (${browser})`;
    } else if (/Android/i.test(ua)) {
      const m = ua.match(/Android\s[\d.]+;\s([^;)]+?)(?:\sBuild\/|[;)])/i);
      const model = m && m[1] && m[1].trim() !== "K" ? m[1].trim() : "Android Phone";
      state.p_device_model = `${model} (${browser})`;
    } else if (/Macintosh|Mac OS X/i.test(ua)) {
      state.p_device_model = `Mac (${browser})`;
    } else if (/Windows/i.test(ua)) {
      state.p_device_model = `Windows PC (${browser})`;
    } else if (/Linux/i.test(ua)) {
      state.p_device_model = `Linux (${browser})`;
    }
    dirty = true;
  }

  // 6. Section-Wise Visibility & Active Time Tracker
  const visibilityMap = new Map();
  let activeSection = "hero-parallax";

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        visibilityMap.set(entry.target.dataset.section, entry.intersectionRatio);
      }
      let bestSection = activeSection;
      let maxRatio = 0;
      for (const [name, ratio] of visibilityMap.entries()) {
        if (ratio > maxRatio) {
          maxRatio = ratio;
          bestSection = name;
        }
      }
      if (maxRatio > 0) activeSection = bestSection;
    },
    { threshold: [0, 0.15, 0.3, 0.5, 0.75, 1] }
  );

  document.querySelectorAll("[data-section]").forEach((el) => observer.observe(el));

  function getEffectiveSection() {
    if (location.hash === "#popup1") return "about-me-popup";
    return activeSection;
  }

  setInterval(() => {
    if (document.visibilityState === "visible") {
      const sec = getEffectiveSection();
      state.p_total_seconds += 1;
      state.p_section_seconds[sec] = (state.p_section_seconds[sec] || 0) + 1;
      dirty = true;
    }
  }, 1000);

  // 7. Click Tracking
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-track], a, button, .swiper-pagination-bullet");
    if (!el || state.p_clicks.length >= 50) return;

    let label =
      el.dataset.track ||
      el.getAttribute("aria-label") ||
      (el.innerText || "").trim().slice(0, 40) ||
      el.tagName;

    if (el.classList.contains("swiper-pagination-bullet")) {
      const dots = [...document.querySelectorAll(".swiper-pagination-bullet")];
      const idx = dots.indexOf(el);
      label = idx >= 0 ? `Blog Slider Dot #${idx + 1}` : "Blog Slider Dot";
    }

    state.p_clicks.push({
      label,
      section: getEffectiveSection(),
      atSec: state.p_total_seconds,
    });
    dirty = true;
    syncToSupabase();
  });

  // 8. Sync Engine
  function syncToSupabase() {
    if (!dirty) return;
    dirty = false;
    fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/log_analytics_session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify(state),
      keepalive: true,
    }).catch(() => {
      dirty = true;
    });
  }

  Promise.allSettled([fetchGeo(), detectDeviceModel(), computeFingerprint()]).finally(() => syncToSupabase());
  setInterval(syncToSupabase, SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") syncToSupabase();
  });
  window.addEventListener("pagehide", syncToSupabase);
})();