const STORAGE_KEY = "dropspot-reports-v1";
const SAVED_REPORTS_KEY = "dropspot-saved-reports-v1";
const FOLLOWED_AREAS_KEY = "dropspot-followed-areas-v1";
const REPORTS_PATH = "reports?select=id,type,status,area,title,details,created_at,is_demo&order=created_at.desc&limit=100";
const demoReports = [
  {
    id: "demo-1",
    type: "leak",
    status: "new",
    area: "Cedar Park",
    title: "Water pooling beside the park entrance",
    details: "A steady trickle is coming from the sidewalk near the south gate.",
    createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
    isDemo: true,
  },
  {
    id: "demo-2",
    type: "interruption",
    status: "in-progress",
    area: "Riverside",
    title: "Low water pressure on Maple Street",
    details: "Several neighbors on the block have noticed lower-than-usual pressure this morning.",
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    isDemo: true,
  },
  {
    id: "demo-3",
    type: "leak",
    status: "resolved",
    area: "Hillview",
    title: "Small leak reported near the community garden",
    details: "A neighbor added an update that the visible water flow has stopped.",
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    isDemo: true,
  },
  {
    id: "demo-4",
    type: "interruption",
    status: "resolved",
    area: "East Market",
    title: "Temporary service interruption on Oak Avenue",
    details: "Community update: water service appears to be back to normal.",
    createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
    isDemo: true,
  },
];

const config = window.DROPSPOT_CONFIG || {};
const configuredUrl = typeof config.supabaseUrl === "string" ? config.supabaseUrl.trim().replace(/\/+$/, "") : "";
const supabaseKey = typeof config.supabasePublishableKey === "string" ? config.supabasePublishableKey.trim() : "";
const hasSupabaseSettings = Boolean(configuredUrl || supabaseKey);
const supabaseConfigured = Boolean(configuredUrl && supabaseKey);
let supabaseUrlIsValid = false;

if (supabaseConfigured) {
  try {
    const parsedUrl = new URL(configuredUrl);
    supabaseUrlIsValid = parsedUrl.protocol === "https:" && parsedUrl.hostname.endsWith(".supabase.co");
  } catch (error) {
    console.error("The DropSpot Supabase URL is invalid.", error);
  }
}

const areaColors = ["", "marker-green", "marker-blue", "marker-lilac"];
const reportList = document.querySelector("#report-list");
const emptyState = document.querySelector("#empty-state");
const reportDialog = document.querySelector("#report-dialog");
const reportForm = document.querySelector("#report-form");
const toast = document.querySelector("#toast");
const formError = document.querySelector("#form-error");
const connectionBanner = document.querySelector("#connection-banner");
const privacyNote = document.querySelector("#report-privacy-note");
const heroModeNote = document.querySelector("#hero-mode-note");
const footerNote = document.querySelector("#footer-note");
const refreshButton = document.querySelector("#refresh-button");
const submitButton = reportForm.querySelector('button[type="submit"]');
let reports = [];
let selectedStatus = "all";
let savedReportIds = new Set();
let followedAreas = new Set();
let sourceMode = "local";
let toastTimer;
let refreshTimer;
let isRefreshing = false;

function setConnectionStatus(state, message) {
  sourceMode = state;
  connectionBanner.dataset.state = state;
  connectionBanner.textContent = message;
  refreshButton.disabled = !supabaseConfigured || !supabaseUrlIsValid;
  document.querySelector("#board-mode").textContent = state === "remote"
    ? "Live board"
    : state === "loading"
      ? "Connecting"
      : state === "error"
        ? "Offline demo"
        : "Local demo";
  heroModeNote.textContent = state === "remote"
    ? "Community reports sync across visitors."
    : state === "error" || state === "loading"
      ? "The shared board is unavailable; new posts are paused."
      : "Prototype mode: reports are saved only in this browser.";
  footerNote.textContent = state === "remote"
    ? "Community reports are unverified"
    : state === "error"
      ? "Database connection unavailable"
      : "Browser-only prototype";

  privacyNote.textContent = state === "remote"
    ? "Reports are public to DropSpot visitors. Avoid personal or precise location details."
    : state === "error" || state === "loading"
      ? "Posting is paused until the database is connected. Avoid personal or precise location details."
      : "This preview saves reports only in this browser. Avoid personal or precise location details.";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function normalizeLocalReport(report) {
  if (!report || typeof report !== "object"
    || !["leak", "interruption"].includes(report.type)
    || !["new", "in-progress", "resolved"].includes(report.status)
    || typeof report.area !== "string"
    || typeof report.title !== "string"
    || typeof report.createdAt !== "string"
    || Number.isNaN(new Date(report.createdAt).getTime())) {
    throw new TypeError("Saved report has an invalid shape.");
  }

  return {
    id: String(report.id || ""),
    type: report.type,
    status: report.status,
    area: report.area,
    title: report.title,
    details: typeof report.details === "string" ? report.details : "",
    createdAt: report.createdAt,
    isDemo: report.isDemo === true,
  };
}

function loadLocalReports() {
  try {
    const savedReports = localStorage.getItem(STORAGE_KEY);
    if (savedReports === null) {
      reports = demoReports;
      saveLocalReports();
      return;
    }

    const parsedReports = JSON.parse(savedReports);
    if (!Array.isArray(parsedReports)) {
      throw new TypeError("Saved reports must be a list.");
    }
    reports = parsedReports.map(normalizeLocalReport);
  } catch (error) {
    console.error("Could not load DropSpot reports from browser storage.", error);
    reports = demoReports;
    showToast("Saved browser data could not be read. Showing fictional demo reports.");
  }
}

function saveLocalReports() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
    return true;
  } catch (error) {
    console.error("Could not save DropSpot reports in browser storage.", error);
    return false;
  }
}

function loadBrowserSet(key) {
  try {
    const storedValue = localStorage.getItem(key);
    if (storedValue === null) return new Set();

    const values = JSON.parse(storedValue);
    if (!Array.isArray(values) || values.some((value) => typeof value !== "string")) {
      throw new TypeError("Saved preference data must be a list of strings.");
    }
    return new Set(values.filter((value) => value.length > 0));
  } catch (error) {
    console.error(`Could not load DropSpot browser preferences (${key}).`, error);
    showToast("Saved reports or followed areas could not be loaded from this browser.");
    return new Set();
  }
}

function saveBrowserSet(key, values) {
  try {
    localStorage.setItem(key, JSON.stringify([...values]));
    return true;
  } catch (error) {
    console.error(`Could not save DropSpot browser preferences (${key}).`, error);
    showToast("This browser could not save that preference.");
    return false;
  }
}

function getStatusLabel(status) {
  if (status === "resolved") return "Marked resolved";
  if (status === "in-progress") return "Being checked";
  return "Needs attention";
}

function getStatusClass(status) {
  if (status === "resolved") return "status-resolved";
  if (status === "in-progress") return "status-progress";
  return "status-new";
}

function getTypeLabel(type) {
  return type === "interruption" ? "Service interruption" : "Leak or water main";
}

function formatDate(dateString) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "Date unavailable";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function reportIcon(type) {
  if (type === "interruption") {
    return '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 6.5h12M6 4v5m8-5v5M5 10.5h10v5H5z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 13h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  }
  return '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5c-1.8 2.7-4.5 5.2-4.5 8.1a4.5 4.5 0 0 0 9 0c0-2.9-2.7-5.4-4.5-8.1Z" stroke="currentColor" stroke-width="1.4"/><path d="M8 11a2 2 0 0 0 2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
}

function normalizeRemoteReport(row) {
  if (!row || typeof row !== "object"
    || !["leak", "interruption"].includes(row.type)
    || !["new", "in-progress", "resolved"].includes(row.status)
    || typeof row.area !== "string"
    || typeof row.title !== "string"
    || typeof row.created_at !== "string") {
    throw new TypeError("Supabase returned a report with an invalid shape.");
  }

  return {
    id: String(row.id),
    type: row.type,
    status: row.status,
    area: row.area,
    title: row.title,
    details: typeof row.details === "string" ? row.details : "",
    createdAt: row.created_at,
    isDemo: row.is_demo === true,
  };
}

async function supabaseRequest(path, options) {
  const requestOptions = options || {};
  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    Accept: "application/json",
  };

  if (requestOptions.body) {
    headers["Content-Type"] = "application/json";
    headers.Prefer = "return=minimal";
  }

  let response;
  try {
    response = await fetch(`${configuredUrl}/rest/v1/${path}`, {
      method: requestOptions.method || "GET",
      headers,
      body: requestOptions.body ? JSON.stringify(requestOptions.body) : undefined,
    });
  } catch (error) {
    throw new Error("Could not reach Supabase. Check the URL, connection, and project status.", { cause: error });
  }

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${details.slice(0, 300)}`);
  }

  const responseText = await response.text();
  if (!responseText) return null;

  try {
    return JSON.parse(responseText);
  } catch (error) {
    throw new Error("Supabase returned an invalid JSON response.", { cause: error });
  }
}

async function refreshReports(showFeedback) {
  if (!supabaseConfigured || !supabaseUrlIsValid || isRefreshing) return false;

  isRefreshing = true;
  refreshButton.disabled = true;
  refreshButton.setAttribute("aria-busy", "true");
  try {
    const result = await supabaseRequest(REPORTS_PATH);
    if (!Array.isArray(result)) {
      throw new TypeError("Supabase returned an unexpected reports response.");
    }
    reports = result.map(normalizeRemoteReport);
    setConnectionStatus("remote", "Live community board connected — reports sync across visitors.");
    render();
    if (showFeedback) showToast("Community reports refreshed.");
    return true;
  } catch (error) {
    console.error("Could not load DropSpot reports from Supabase.", error);
    reports = demoReports;
    setConnectionStatus("error", "Can’t connect to Supabase. Showing fictional samples; report posting is paused. Check config.js and Supabase setup.");
    render();
    if (showFeedback) showToast("Could not refresh reports. Check the connection message above the feed.");
    return false;
  } finally {
    isRefreshing = false;
    refreshButton.removeAttribute("aria-busy");
    refreshButton.disabled = !supabaseConfigured || !supabaseUrlIsValid;
  }
}

function getVisibleReports() {
  const query = document.querySelector("#search-input").value.trim().toLowerCase();
  const selectedType = document.querySelector("#type-filter").value;

  return [...reports]
    .filter((report) => {
      const matchesStatus = selectedStatus === "all"
        || (selectedStatus === "resolved" && report.status === "resolved")
        || (selectedStatus === "open" && report.status !== "resolved")
        || (selectedStatus === "saved" && savedReportIds.has(report.id))
        || (selectedStatus === "following" && followedAreas.has(report.area));
      const matchesType = selectedType === "all" || report.type === selectedType;
      const searchableText = `${report.title} ${report.area} ${report.details || ""}`.toLowerCase();
      return matchesStatus && matchesType && searchableText.includes(query);
    })
    .sort((left, right) => new Date(right.createdAt) - new Date(left.createdAt));
}

function renderReport(report) {
  const details = report.details
    ? `<p class="report-details">${escapeHtml(report.details)}</p>`
    : "";
  const sourceLabel = report.isDemo ? "Demo sample" : "Community report";
  const isSaved = savedReportIds.has(report.id);
  return `
    <article class="report-card" data-report-id="${escapeHtml(report.id)}">
      <div class="report-card-top">
        <span class="report-type">${reportIcon(report.type)}${getTypeLabel(report.type)}</span>
        <span class="report-status ${getStatusClass(report.status)}">${getStatusLabel(report.status)}</span>
      </div>
      <h3>${escapeHtml(report.title)}</h3>
      ${details}
      <div class="report-meta">
        <span>
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 6.7c0 3.5-5 7-5 7s-5-3.5-5-7a5 5 0 1 1 10 0Z" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="6.5" r="1.5" stroke="currentColor" stroke-width="1.3"/></svg>
          ${escapeHtml(report.area)}
        </span>
        <span>
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.5V8l2.2 1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${formatDate(report.createdAt)}
        </span>
        <span class="report-community">${sourceLabel}</span>
      </div>
      <div class="report-actions">
        <button class="report-action ${isSaved ? "report-action-active" : ""}" type="button" data-save-report="${escapeHtml(report.id)}" aria-pressed="${isSaved}" aria-label="${isSaved ? "Remove saved report" : "Save report"}: ${escapeHtml(report.title)}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.5h8v11l-4-2.7-4 2.7v-11Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" ${isSaved ? 'fill="currentColor"' : ""}/></svg>
          ${isSaved ? "Saved" : "Save"}
        </button>
        <button class="report-action" type="button" data-share-report="${escapeHtml(report.id)}" aria-label="Share report: ${escapeHtml(report.title)}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 4.5 9.5 2 13 4.5M9.5 2v8.5a3 3 0 0 1-3 3H3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          Share
        </button>
      </div>
    </article>
  `;
}

function renderAreas() {
  const areaCounts = reports.reduce((counts, report) => {
    counts.set(report.area, (counts.get(report.area) || 0) + 1);
    return counts;
  }, new Map());
  const areas = [...areaCounts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 5);
  const areaList = document.querySelector("#area-list");

  if (areas.length === 0) {
    areaList.innerHTML = '<p class="small-note">No areas have reports yet.</p>';
    return;
  }

  areaList.innerHTML = areas.map(([area, count], index) => {
    const isFollowed = followedAreas.has(area);
    return `
      <div class="area-row-group">
        <button class="area-row" type="button" data-area-filter="${escapeHtml(area)}" aria-label="Show reports for ${escapeHtml(area)}">
          <span class="area-marker ${areaColors[index % areaColors.length]}" aria-hidden="true"></span>
          <span class="area-name">${escapeHtml(area)}</span>
          <span class="area-count">${count} ${count === 1 ? "update" : "updates"}</span>
        </button>
        <button class="area-follow ${isFollowed ? "area-follow-active" : ""}" type="button" data-follow-area="${escapeHtml(area)}" aria-pressed="${isFollowed}" aria-label="${isFollowed ? "Unfollow" : "Follow"} ${escapeHtml(area)}" title="${isFollowed ? "Unfollow" : "Follow"} ${escapeHtml(area)}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m8 1.8 1.9 3.8 4.2.6-3 3 .7 4.2L8 11.4l-3.8 2 .7-4.2-3-3 4.2-.6L8 1.8Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" ${isFollowed ? 'fill="currentColor"' : ""}/></svg>
        </button>
      </div>
    `;
  }).join("");
}

function render() {
  const visibleReports = getVisibleReports();
  reportList.innerHTML = visibleReports.map(renderReport).join("");
  reportList.hidden = visibleReports.length === 0;
  emptyState.hidden = visibleReports.length !== 0;

  const openCount = reports.filter((report) => report.status !== "resolved").length;
  const resolvedCount = reports.length - openCount;
  const neighborhoods = new Set(reports.map((report) => report.area));
  document.querySelector("#open-count").textContent = String(openCount);
  document.querySelector("#resolved-count").textContent = String(resolvedCount);
  document.querySelector("#area-count").textContent = String(neighborhoods.size);
  document.querySelector("#all-tab-count").textContent = String(reports.length);
  const reportIds = new Set(reports.map((report) => report.id));
  const savedCount = [...savedReportIds].filter((id) => reportIds.has(id)).length;
  const followedReportCount = reports.filter((report) => followedAreas.has(report.area)).length;
  document.querySelector("#saved-tab-count").textContent = String(savedCount);
  document.querySelector("#following-tab-count").textContent = String(followedReportCount);
  const emptyTitle = document.querySelector("#empty-state h3");
  const emptyDescription = document.querySelector("#empty-state p");
  if (selectedStatus === "saved") {
    emptyTitle.textContent = savedCount === 0 ? "No saved reports yet" : "No saved reports match";
    emptyDescription.textContent = savedCount === 0
      ? "Save a report to keep it handy in this browser."
      : "Try clearing the search or changing the issue type filter.";
  } else if (selectedStatus === "following") {
    emptyTitle.textContent = followedAreas.size === 0
      ? "You’re not following an area yet"
      : followedReportCount === 0
        ? "No reports in followed areas"
        : "No followed reports match";
    emptyDescription.textContent = followedAreas.size === 0
      ? "Choose the star beside an area to follow it and see its reports here."
      : followedReportCount === 0
        ? "New reports from your followed areas will appear here."
        : "Try clearing the search or changing the issue type filter.";
  } else {
    emptyTitle.textContent = "No matching updates";
    emptyDescription.textContent = "Try a different search or filter, or share the first report for this area.";
  }
  renderAreas();
}

function reportShareUrl(reportId) {
  const shareUrl = new URL(window.location.href);
  shareUrl.searchParams.set("report", reportId);
  shareUrl.hash = "reports";
  return shareUrl.toString();
}

async function shareReport(reportId) {
  const report = reports.find((item) => item.id === reportId);
  if (!report) {
    showToast("That report is no longer available.");
    return;
  }

  const url = reportShareUrl(reportId);
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({
        title: report.title,
        text: `${getTypeLabel(report.type)} in ${report.area}`,
        url,
      });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
      console.error("Could not share the DropSpot report.", error);
    }
  }

  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      throw new Error("Clipboard access is unavailable.");
    }
    await navigator.clipboard.writeText(url);
    showToast("Direct link copied. Share it with your neighbors.");
  } catch (error) {
    console.error("Could not copy the DropSpot report link.", error);
    window.prompt("Copy this direct link to share the report:", url);
  }
}

function highlightLinkedReport() {
  const sharedId = new URLSearchParams(window.location.search).get("report");
  if (!sharedId) return;

  const reportCard = [...reportList.querySelectorAll(".report-card")]
    .find((card) => card.dataset.reportId === sharedId);
  if (!reportCard) return;

  reportCard.classList.add("report-card-highlighted");
  reportCard.scrollIntoView({ behavior: "smooth", block: "center" });
  window.setTimeout(() => reportCard.classList.remove("report-card-highlighted"), 3200);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3800);
}

function openReportDialog() {
  formError.hidden = true;
  formError.textContent = "";
  reportDialog.showModal();
  document.querySelector("#issue-type").focus();
}

function closeReportDialog() {
  reportDialog.close();
}

function resetReportFilters() {
  selectedStatus = "all";
  document.querySelectorAll("[data-status-filter]").forEach((tab) => {
    const isActive = tab.dataset.statusFilter === "all";
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-pressed", String(isActive));
  });
  document.querySelector("#search-input").value = "";
  document.querySelector("#type-filter").value = "all";
}

async function initializeReports() {
  if (!hasSupabaseSettings) {
    loadLocalReports();
    setConnectionStatus("local", "Local preview — reports are saved only in this browser. Configure Supabase to share reports.");
    render();
    highlightLinkedReport();
    return;
  }

  if (!supabaseConfigured || !supabaseUrlIsValid) {
    reports = demoReports;
    setConnectionStatus("error", "Supabase setup is incomplete. Add a valid project URL and publishable key in config.js.");
    render();
    return;
  }

  setConnectionStatus("loading", "Connecting to the DropSpot community board…");
  render();
  await refreshReports(false);
  highlightLinkedReport();
  refreshTimer = window.setInterval(() => {
    if (!document.hidden) refreshReports(false);
  }, 30000);
}

document.querySelectorAll("[data-open-report]").forEach((button) => {
  button.addEventListener("click", openReportDialog);
});

document.querySelectorAll("[data-close-report]").forEach((button) => {
  button.addEventListener("click", closeReportDialog);
});

document.querySelectorAll("[data-status-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedStatus = button.dataset.statusFilter;
    document.querySelectorAll("[data-status-filter]").forEach((tab) => {
      const isActive = tab === button;
      tab.classList.toggle("active", isActive);
      tab.setAttribute("aria-pressed", String(isActive));
    });
    render();
  });
});

document.querySelector("#search-input").addEventListener("input", render);
document.querySelector("#type-filter").addEventListener("change", render);
refreshButton.addEventListener("click", () => refreshReports(true));

reportList.addEventListener("click", (event) => {
  const saveButton = event.target.closest("[data-save-report]");
  if (saveButton) {
    const reportId = saveButton.dataset.saveReport;
    const wasSaved = savedReportIds.has(reportId);
    if (wasSaved) {
      savedReportIds.delete(reportId);
    } else {
      savedReportIds.add(reportId);
    }

    if (!saveBrowserSet(SAVED_REPORTS_KEY, savedReportIds)) {
      if (wasSaved) savedReportIds.add(reportId);
      else savedReportIds.delete(reportId);
    } else {
      showToast(wasSaved ? "Report removed from your saved list." : "Report saved in this browser.");
    }
    render();
    return;
  }

  const shareButton = event.target.closest("[data-share-report]");
  if (shareButton) shareReport(shareButton.dataset.shareReport);
});

document.querySelector("#area-list").addEventListener("click", (event) => {
  const followButton = event.target.closest("[data-follow-area]");
  if (followButton) {
    const area = followButton.dataset.followArea;
    const wasFollowed = followedAreas.has(area);
    if (wasFollowed) {
      followedAreas.delete(area);
    } else {
      followedAreas.add(area);
    }

    if (!saveBrowserSet(FOLLOWED_AREAS_KEY, followedAreas)) {
      if (wasFollowed) followedAreas.add(area);
      else followedAreas.delete(area);
    } else {
      showToast(wasFollowed ? `You’re no longer following ${area}.` : `You’re now following ${area}.`);
    }
    render();
    return;
  }

  const areaButton = event.target.closest("[data-area-filter]");
  if (!areaButton) return;

  document.querySelector("#search-input").value = areaButton.dataset.areaFilter;
  document.querySelector("#reports").scrollIntoView({ behavior: "smooth", block: "start" });
  render();
});

reportForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!reportForm.reportValidity()) return;

  const formData = new FormData(reportForm);
  const newReport = {
    type: String(formData.get("type")),
    status: "new",
    area: String(formData.get("area")).trim(),
    title: String(formData.get("title")).trim(),
    details: String(formData.get("details")).trim(),
    createdAt: new Date().toISOString(),
    isDemo: false,
  };

  if (!newReport.area || !newReport.title) {
    formError.textContent = "Add an area and short description before posting.";
    formError.hidden = false;
    return;
  }

  if (sourceMode !== "remote" && sourceMode !== "local") {
    formError.textContent = "The community board is not connected yet. Check the connection notice and try again.";
    formError.hidden = false;
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "Posting…";
  formError.hidden = true;
  try {
    if (sourceMode === "remote") {
      await supabaseRequest("reports", {
        method: "POST",
        body: {
          type: newReport.type,
          area: newReport.area,
          title: newReport.title,
          details: newReport.details,
        },
      });
      resetReportFilters();
      reportForm.reset();
      closeReportDialog();
      await refreshReports(false);
      showToast(sourceMode === "remote"
        ? "Your report is now on the shared community board."
        : "Your report was sent. Refresh the board when the connection is restored.");
      return;
    }

    newReport.id = window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : `report-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    reports.unshift(newReport);
    const saved = saveLocalReports();
    reportForm.reset();
    closeReportDialog();
    resetReportFilters();
    render();
    showToast(saved
      ? "Your report was added to this browser’s preview."
      : "Your report is visible for this session, but could not be saved in this browser.");
  } catch (error) {
    console.error("Could not submit DropSpot report.", error);
    formError.textContent = "We couldn’t submit this report. Check your connection and try again.";
    formError.hidden = false;
    setConnectionStatus("error", "Could not submit the report to Supabase. Check the project connection and try again.");
  } finally {
    submitButton.disabled = false;
    submitButton.innerHTML = 'Post report <span aria-hidden="true">→</span>';
  }
});

reportDialog.addEventListener("click", (event) => {
  if (event.target === reportDialog) closeReportDialog();
});

window.addEventListener("beforeunload", () => window.clearInterval(refreshTimer));

savedReportIds = loadBrowserSet(SAVED_REPORTS_KEY);
followedAreas = loadBrowserSet(FOLLOWED_AREAS_KEY);
initializeReports();
