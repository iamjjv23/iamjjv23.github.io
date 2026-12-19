(() => {
  // ── CONTROL PANEL ─────────────────────────────────────────
  const SUPABASE_URL = "https://zvhjebxyxtverelhvpvr.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Gl0xesCkYDokYxuErzk12g_1Xhh8ZwP";
  const SYNC_INTERVAL_MS = 10000; // Sends updates every 10 seconds
  // ──────────────────────────────────────────────────────────


  // 1. Persistent Device ID & Reopen Counter
  let deviceId = localStorage.getItem("analytics_device_id");
  const visitNumber = parseInt(localStorage.getItem("analytics_visit_count") || "0", 10) + 1;
  if (!deviceId) {
    deviceId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
    localStorage.setItem("analytics_device_id", deviceId);
  }
  localStorage.setItem("analytics_visit_count", String(visitNumber));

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
  };

  let dirty = true;

  // 2. Fetch IP & Geographical Area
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
    } catch {
      // Blocked by ad-blocker or offline; time & click tracking still runs
    }
  }

  // 3. Detect Device Model & Browser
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

    // High-entropy Client Hints (Android Chrome/Edge/Samsung/Opera)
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
      } catch {
        // Fall through to UA parsing
      }
    }

    // Fallback UA parsing (iPhone/iPad, Firefox, Android in-app WebViews)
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

  // 4. Section-Wise Visibility & Active Time Tracker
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

  // 5. Click Tracking (links, buttons, [data-track], and Swiper pagination dots)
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

  // 6. Sync Engine (apikey-only header works with both sb_publishable_ and legacy anon keys)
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

  Promise.allSettled([fetchGeo(), detectDeviceModel()]).finally(() => syncToSupabase());
  setInterval(syncToSupabase, SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") syncToSupabase();
  });
  window.addEventListener("pagehide", syncToSupabase);
})();