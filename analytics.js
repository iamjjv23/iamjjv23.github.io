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

  // 3. Section-Wise Visibility & Active Time Tracker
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
    // Log time spent reading the About Me CSS :target popup separately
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

  // 4. Click Tracking (links, buttons, [data-track], and Swiper pagination dots)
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

  // 5. Sync Engine (apikey-only header works with both sb_publishable_ and legacy anon keys)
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

  fetchGeo().finally(() => syncToSupabase());
  setInterval(syncToSupabase, SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") syncToSupabase();
  });
  window.addEventListener("pagehide", syncToSupabase);
})();