const STORAGE_KEY = "dropspot-reports-v1";
const SAVED_REPORTS_KEY = "dropspot-saved-reports-v1";
const FOLLOWED_AREAS_KEY = "dropspot-followed-areas-v1";
const CONFIRMED_KEY = "dropspot-confirmed-v1";
const REPORTS_PATH = "reports?select=id,type,status,area,title,details,created_at,is_demo&order=created_at.desc&limit=100";
const PAGE_SIZE = 8;
const STATUS_OPTIONS = ["new", "in-progress", "resolved"];
const STATUS_RANK = { new: 0, "in-progress": 1, resolved: 2 };
// Heuristic only: flags likely contact details or street addresses before posting.
const PII_PATTERN = /(\b[\w.+-]+@[\w-]+\.[\w.]+\b)|(\+?\d[\d\s().-]{7,}\d)|(\b\d{1,5}\s+[A-Za-z]+\s+(st|street|ave|avenue|rd|road|lane|ln|blvd|drive|dr)\b)/i;

const demoReportData = [
  {
    id: "demo-1",
    type: "leak",
    status: "new",
    area: "Cedar Park",
    title: "Water pooling beside the park entrance",
    details: "A steady trickle is coming from the sidewalk near the south gate.",
    minutesAgo: 20,
  },
  {
    id: "demo-2",
    type: "interruption",
    status: "in-progress",
    area: "Riverside",
    title: "Low water pressure on Maple Street",
    details: "Several neighbors on the block have noticed lower-than-usual pressure this morning.",
    minutesAgo: 180,
  },
  {
    id: "demo-3",
    type: "leak",
    status: "resolved",
    area: "Hillview",
    title: "Small leak reported near the community garden",
    details: "A neighbor added an update that the visible water flow has stopped.",
    minutesAgo: 24 * 60,
  },
  {
    id: "demo-4",
    type: "interruption",
    status: "resolved",
    area: "East Market",
    title: "Temporary service interruption on Oak Avenue",
    details: "Community update: water service appears to be back to normal.",
    minutesAgo: 2 * 24 * 60,
  },
];

function sampleReports() {
  return demoReportData.map((item) => ({
    id: item.id,
    type: item.type,
    status: item.status,
    area: item.area,
    title: item.title,
    details: item.details,
    createdAt: new Date(Date.now() - item.minutesAgo * 60 * 1000).toISOString(),
    isDemo: true,
  }));
}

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
const $ = (selector) => document.querySelector(selector);
const reportList = $("#report-list");
const emptyState = $("#empty-state");
const reportDialog = $("#report-dialog");
const reportForm = $("#report-form");
const toast = $("#toast");
const formError = $("#form-error");
const connectionBanner = $("#connection-banner");
const privacyNote = $("#report-privacy-note");
const heroModeNote = $("#hero-mode-note");
const footerNote = $("#footer-note");
const refreshButton = $("#refresh-button");
const submitButton = reportForm.querySelector('button[type="submit"]');
const searchInput = $("#search-input");
const typeFilter = $("#type-filter");
const sortSelect = $("#sort-select");
const loadMoreWrap = $("#load-more-wrap");
const loadMoreButton = $("#load-more");
const clearFiltersButton = $("#clear-filters");
const exportButton = $("#export-button");
const titleInput = $("#report-title");
const detailsInput = $("#report-details");
const areaInput = $("#report-area");

let reports = [];
let selectedStatus = "all";
let savedReportIds = new Set();
let followedAreas = new Set();
let confirmedReportIds = new Set();
let sourceMode = "local";
let visibleLimit = PAGE_SIZE;
let toastTimer;
let refreshTimer;
let isRefreshing = false;
const seenReportIds = new Set();
const shownNumbers = new Map();

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- connection state ---------- */

function setConnectionStatus(state, message) {
  sourceMode = state;
  connectionBanner.dataset.state = state;
  connectionBanner.textContent = message;
  refreshButton.disabled = !supabaseConfigured || !supabaseUrlIsValid;
  $("#board-mode").textContent = state === "remote"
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

/* ---------- helpers ---------- */

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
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
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function timeAgo(dateString) {
  const diff = Date.now() - new Date(dateString).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function reportIcon(type) {
  if (type === "interruption") {
    return '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 6.5h12M6 4v5m8-5v5M5 10.5h10v5H5z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 13h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  }
  return '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 2.5c-1.8 2.7-4.5 5.2-4.5 8.1a4.5 4.5 0 0 0 9 0c0-2.9-2.7-5.4-4.5-8.1Z" stroke="currentColor" stroke-width="1.4"/><path d="M8 11a2 2 0 0 0 2 2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
}

function animateNumber(element, key, target) {
  const from = shownNumbers.get(key) ?? 0;
  shownNumbers.set(key, target);
  if (from === target || prefersReducedMotion()) {
    element.textContent = String(target);
    return;
  }
  const start = performance.now();
  const duration = 550;
  const step = (now) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    element.textContent = String(Math.round(from + (target - from) * eased));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- storage ---------- */

function normalizeLocalReport(report) {
  if (!report || typeof report !== "object"
    || !["leak", "interruption"].includes(report.type)
    || !STATUS_OPTIONS.includes(report.status)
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
      reports = sampleReports();
      saveLocalReports();
      return;
    }
    const parsedReports = JSON.parse(savedReports);
    if (!Array.isArray(parsedReports)) throw new TypeError("Saved reports must be a list.");
    reports = parsedReports.map(normalizeLocalReport);
  } catch (error) {
    console.error("Could not load DropSpot reports from browser storage.", error);
    reports = sampleReports();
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
    showToast("Saved preferences could not be loaded from this browser.");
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

/* ---------- remote ---------- */

function normalizeRemoteReport(row) {
  if (!row || typeof row !== "object"
    || !["leak", "interruption"].includes(row.type)
    || !STATUS_OPTIONS.includes(row.status)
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
  refreshButton.classList.add("is-spinning");
  try {
    const result = await supabaseRequest(REPORTS_PATH);
    if (!Array.isArray(result)) throw new TypeError("Supabase returned an unexpected reports response.");
    reports = result.map(normalizeRemoteReport);
    setConnectionStatus("remote", "Live community board connected — reports sync across visitors.");
    render();
    if (showFeedback) showToast("Community reports refreshed.");
    return true;
  } catch (error) {
    console.error("Could not load DropSpot reports from Supabase.", error);
    reports = sampleReports();
    setConnectionStatus("error", "Can’t connect to Supabase. Showing fictional samples; report posting is paused. Check config.js and Supabase setup.");
    render();
    if (showFeedback) showToast("Could not refresh reports. Check the connection message above the feed.");
    return false;
  } finally {
    isRefreshing = false;
    refreshButton.classList.remove("is-spinning");
    refreshButton.disabled = !supabaseConfigured || !supabaseUrlIsValid;
  }
}

/* ---------- filtering, sorting, rendering ---------- */

function hasActiveFilters() {
  return searchInput.value.trim() !== ""
    || typeFilter.value !== "all"
    || selectedStatus !== "all"
    || sortSelect.value !== "newest";
}

function getVisibleReports() {
  const query = searchInput.value.trim().toLowerCase();
  const selectedType = typeFilter.value;
  const sortMode = sortSelect.value;

  return reports
    .filter((report) => {
      const matchesStatus = selectedStatus === "all"
        || (selectedStatus === "resolved" && report.status === "resolved")
        || (selectedStatus === "open" && report.status !== "resolved")
        || (selectedStatus === "saved" && savedReportIds.has(report.id))
        || (selectedStatus === "following" && followedAreas.has(report.area))
        || (selectedStatus === "confirmed" && confirmedReportIds.has(report.id));
      const matchesType = selectedType === "all" || report.type === selectedType;
      const searchableText = `${report.title} ${report.area} ${report.details || ""}`.toLowerCase();
      return matchesStatus && matchesType && searchableText.includes(query);
    })
    .sort((left, right) => {
      if (sortMode === "open-first" && STATUS_RANK[left.status] !== STATUS_RANK[right.status]) {
        return STATUS_RANK[left.status] - STATUS_RANK[right.status];
      }
      const diff = new Date(left.createdAt) - new Date(right.createdAt);
      return sortMode === "oldest" ? diff : -diff;
    });
}

function renderReport(report, index) {
  const details = report.details ? `<p class="report-details">${escapeHtml(report.details)}</p>` : "";
  const sourceLabel = report.isDemo ? "Demo sample" : "Community report";
  const isSaved = savedReportIds.has(report.id);
  const isConfirmed = confirmedReportIds.has(report.id);
  const isNew = !seenReportIds.has(report.id);
  seenReportIds.add(report.id);
  const title = escapeHtml(report.title);
  const id = escapeHtml(report.id);

  const statusControl = sourceMode === "local"
    ? `<label class="status-control"><span class="visually-hidden">Update status for ${title}</span>
         <select data-status-change="${id}">
           ${STATUS_OPTIONS.map((status) => `<option value="${status}" ${status === report.status ? "selected" : ""}>${getStatusLabel(status)}</option>`).join("")}
         </select></label>`
    : "";

  return `
    <article class="report-card ${isNew ? "report-enter" : ""}" data-report-id="${id}" style="--i:${Math.min(index, 8)}">
      <div class="report-card-top">
        <span class="report-type">${reportIcon(report.type)}${getTypeLabel(report.type)}</span>
        <span class="report-status ${getStatusClass(report.status)}">${getStatusLabel(report.status)}</span>
      </div>
      <h3>${title}</h3>
      ${details}
      <div class="report-meta">
        <span>
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 6.7c0 3.5-5 7-5 7s-5-3.5-5-7a5 5 0 1 1 10 0Z" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="6.5" r="1.5" stroke="currentColor" stroke-width="1.3"/></svg>
          ${escapeHtml(report.area)}
        </span>
        <span title="${formatDate(report.createdAt)}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.3"/><path d="M8 4.5V8l2.2 1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${timeAgo(report.createdAt)}
        </span>
        <span class="report-community">${sourceLabel}</span>
      </div>
      <div class="report-actions">
        ${statusControl}
        <button class="report-action ${isConfirmed ? "report-action-active" : ""}" type="button" data-confirm-report="${id}" aria-pressed="${isConfirmed}" aria-label="${isConfirmed ? "Remove my confirmation" : "I'm affected too"}: ${title}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          ${isConfirmed ? "Affected" : "Me too"}
        </button>
        <button class="report-action ${isSaved ? "report-action-active" : ""}" type="button" data-save-report="${id}" aria-pressed="${isSaved}" aria-label="${isSaved ? "Remove saved report" : "Save report"}: ${title}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2.5h8v11l-4-2.7-4 2.7v-11Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" ${isSaved ? 'fill="currentColor"' : ""}/></svg>
          ${isSaved ? "Saved" : "Save"}
        </button>
        <button class="report-action" type="button" data-share-report="${id}" aria-label="Share report: ${title}">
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
    .slice(0, 6);
  const areaList = $("#area-list");

  if (areas.length === 0) {
    areaList.innerHTML = '<p class="small-note">No areas have reports yet.</p>';
    return;
  }

  areaList.innerHTML = areas.map(([area, count], index) => {
    const isFollowed = followedAreas.has(area);
    const label = escapeHtml(area);
    return `
      <div class="area-row-group">
        <button class="area-row" type="button" data-area-filter="${label}" aria-label="Show reports for ${label}">
          <span class="area-marker ${areaColors[index % areaColors.length]}" aria-hidden="true"></span>
          <span class="area-name">${label}</span>
          <span class="area-count">${count} ${count === 1 ? "update" : "updates"}</span>
        </button>
        <button class="area-follow ${isFollowed ? "area-follow-active" : ""}" type="button" data-follow-area="${label}" aria-pressed="${isFollowed}" aria-label="${isFollowed ? "Unfollow" : "Follow"} ${label}" title="${isFollowed ? "Unfollow" : "Follow"} ${label}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m8 1.8 1.9 3.8 4.2.6-3 3 .7 4.2L8 11.4l-3.8 2 .7-4.2-3-3 4.2-.6L8 1.8Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" ${isFollowed ? 'fill="currentColor"' : ""}/></svg>
        </button>
      </div>
    `;
  }).join("");
}

function render() {
  const visibleReports = getVisibleReports();
  const shown = visibleReports.slice(0, visibleLimit);
  reportList.innerHTML = shown.map(renderReport).join("");
  reportList.hidden = visibleReports.length === 0;
  emptyState.hidden = visibleReports.length !== 0;

  const remaining = visibleReports.length - shown.length;
  loadMoreWrap.hidden = remaining <= 0;
  loadMoreButton.textContent = `Show ${Math.min(PAGE_SIZE, remaining)} more · ${remaining} left`;
  clearFiltersButton.hidden = !hasActiveFilters();
  exportButton.disabled = visibleReports.length === 0;

  const openCount = reports.filter((report) => report.status !== "resolved").length;
  const resolvedCount = reports.length - openCount;
  const neighborhoods = new Set(reports.map((report) => report.area));
  animateNumber($("#open-count"), "open", openCount);
  animateNumber($("#resolved-count"), "resolved", resolvedCount);
  animateNumber($("#area-count"), "areas", neighborhoods.size);

  const reportIds = new Set(reports.map((report) => report.id));
  const savedCount = [...savedReportIds].filter((id) => reportIds.has(id)).length;
  const followedReportCount = reports.filter((report) => followedAreas.has(report.area)).length;
  const confirmedCount = [...confirmedReportIds].filter((id) => reportIds.has(id)).length;
  $("#all-tab-count").textContent = String(reports.length);
  $("#saved-tab-count").textContent = String(savedCount);
  $("#following-tab-count").textContent = String(followedReportCount);
  $("#confirmed-tab-count").textContent = String(confirmedCount);

  const emptyTitle = $("#empty-state h3");
  const emptyDescription = $("#empty-state p");
  if (selectedStatus === "saved") {
    emptyTitle.textContent = savedCount === 0 ? "No saved reports yet" : "No saved reports match";
    emptyDescription.textContent = savedCount === 0
      ? "Save a report to keep it handy in this browser."
      : "Try clearing the search or changing the issue type filter.";
  } else if (selectedStatus === "following") {
    emptyTitle.textContent = followedAreas.size === 0 ? "You’re not following an area yet" : followedReportCount === 0 ? "No reports in followed areas" : "No followed reports match";
    emptyDescription.textContent = followedAreas.size === 0
      ? "Choose the star beside an area to follow it and see its reports here."
      : followedReportCount === 0
        ? "New reports from your followed areas will appear here."
        : "Try clearing the search or changing the issue type filter.";
  } else if (selectedStatus === "confirmed") {
    emptyTitle.textContent = "No reports you’ve confirmed";
    emptyDescription.textContent = "Tap “Me too” on a report that affects you to track it here.";
  } else {
    emptyTitle.textContent = "No matching updates";
    emptyDescription.textContent = "Try a different search or filter, or share the first report for this area.";
  }
  renderAreas();
}

function onFilterChange() {
  visibleLimit = PAGE_SIZE;
  render();
}

function highlightReport(reportId) {
  const card = [...reportList.querySelectorAll(".report-card")].find((item) => item.dataset.reportId === reportId);
  if (!card) return;
  card.classList.add("report-card-highlighted");
  card.scrollIntoView({ behavior: "smooth", block: "center" });
  window.setTimeout(() => card.classList.remove("report-card-highlighted"), 3200);
}

/* ---------- sharing, export, feedback ---------- */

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
      await navigator.share({ title: report.title, text: `${getTypeLabel(report.type)} in ${report.area}`, url });
      return;
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error("Clipboard unavailable.");
    await navigator.clipboard.writeText(url);
    showToast("Direct link copied. Share it with your neighbors.");
  } catch (error) {
    window.prompt("Copy this direct link to share the report:", url);
  }
}

function exportCsv() {
  const rows = getVisibleReports();
  if (rows.length === 0) {
    showToast("No reports to export.");
    return;
  }
  const safeCell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`; // blocks spreadsheet formula injection
    return `"${text.replace(/"/g, '""')}"`;
  };
  const header = ["id", "type", "status", "area", "title", "details", "created_at", "source"];
  const lines = rows.map((r) => [r.id, r.type, r.status, r.area, r.title, r.details, r.createdAt, r.isDemo ? "demo" : "community"].map(safeCell).join(","));
  const csv = [header.join(","), ...lines].join("\r\n");
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `dropspot-reports-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`Exported ${rows.length} report${rows.length === 1 ? "" : "s"}.`);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3800);
}

/* ---------- dialog & form ---------- */

function openReportDialog() {
  formError.hidden = true;
  formError.textContent = "";
  updateFormHints();
  reportDialog.showModal();
  $("#issue-type").focus();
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
  searchInput.value = "";
  typeFilter.value = "all";
  sortSelect.value = "newest";
  visibleLimit = PAGE_SIZE;
}

function addCounter(input, max) {
  const counter = document.createElement("span");
  counter.className = "char-count";
  counter.setAttribute("aria-live", "off");
  input.insertAdjacentElement("afterend", counter);
  const update = () => {
    counter.textContent = `${input.value.length}/${max}`;
    counter.classList.toggle("char-count-near", input.value.length > max * 0.9);
  };
  input.addEventListener("input", update);
  update();
  return update;
}

const piiHint = document.createElement("div");
piiHint.className = "pii-hint";
piiHint.hidden = true;
piiHint.textContent = "This looks like a phone number, email, or street address. Please remove personal details before posting.";
formError.before(piiHint);

const titleCounter = addCounter(titleInput, 80);
const detailsCounter = addCounter(detailsInput, 280);

function updateFormHints() {
  titleCounter();
  detailsCounter();
  const text = `${titleInput.value} ${detailsInput.value} ${areaInput.value}`;
  piiHint.hidden = !PII_PATTERN.test(text);
}

[titleInput, detailsInput, areaInput].forEach((input) => input.addEventListener("input", updateFormHints));

/* ---------- initialisation ---------- */

async function initializeReports() {
  const sharedId = new URLSearchParams(window.location.search).get("report");

  if (!hasSupabaseSettings) {
    loadLocalReports();
    setConnectionStatus("local", "Local preview — reports are saved only in this browser. Configure Supabase to share reports.");
    render();
    if (sharedId) focusSharedReport(sharedId);
    return;
  }

  if (!supabaseConfigured || !supabaseUrlIsValid) {
    reports = sampleReports();
    setConnectionStatus("error", "Supabase setup is incomplete. Add a valid project URL and publishable key in config.js.");
    render();
    return;
  }

  setConnectionStatus("loading", "Connecting to the DropSpot community board…");
  render();
  await refreshReports(false);
  if (sharedId) focusSharedReport(sharedId);
  refreshTimer = window.setInterval(() => {
    if (!document.hidden) refreshReports(false);
  }, 30000);
}

function focusSharedReport(sharedId) {
  if (!reports.some((report) => report.id === sharedId)) return;
  resetReportFilters();
  render();
  highlightReport(sharedId);
}

/* ---------- events ---------- */

document.querySelectorAll("[data-open-report]").forEach((button) => button.addEventListener("click", openReportDialog));
document.querySelectorAll("[data-close-report]").forEach((button) => button.addEventListener("click", closeReportDialog));

document.querySelectorAll("[data-status-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedStatus = button.dataset.statusFilter;
    document.querySelectorAll("[data-status-filter]").forEach((tab) => {
      const isActive = tab === button;
      tab.classList.toggle("active", isActive);
      tab.setAttribute("aria-pressed", String(isActive));
    });
    onFilterChange();
  });
});

searchInput.addEventListener("input", onFilterChange);
typeFilter.addEventListener("change", onFilterChange);
sortSelect.addEventListener("change", onFilterChange);
loadMoreButton.addEventListener("click", () => {
  visibleLimit += PAGE_SIZE;
  render();
});
clearFiltersButton.addEventListener("click", () => {
  resetReportFilters();
  render();
});
exportButton.addEventListener("click", exportCsv);
refreshButton.addEventListener("click", () => refreshReports(true));
window.addEventListener("online", () => {
  if (supabaseConfigured && supabaseUrlIsValid) refreshReports(false);
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || reportDialog.open) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  event.preventDefault();
  searchInput.focus();
});

reportList.addEventListener("change", (event) => {
  const select = event.target.closest("[data-status-change]");
  if (!select || sourceMode !== "local") return;
  const report = reports.find((item) => item.id === select.dataset.statusChange);
  if (!report) return;
  const previous = report.status;
  report.status = select.value;
  if (!saveLocalReports()) {
    report.status = previous;
    showToast("This browser could not save the status change.");
  } else {
    showToast(`Status updated to “${getStatusLabel(report.status)}”.`);
  }
  render();
});

reportList.addEventListener("click", (event) => {
  const saveButton = event.target.closest("[data-save-report]");
  if (saveButton) {
    const reportId = saveButton.dataset.saveReport;
    const wasSaved = savedReportIds.has(reportId);
    wasSaved ? savedReportIds.delete(reportId) : savedReportIds.add(reportId);
    if (!saveBrowserSet(SAVED_REPORTS_KEY, savedReportIds)) {
      wasSaved ? savedReportIds.add(reportId) : savedReportIds.delete(reportId);
    } else {
      showToast(wasSaved ? "Report removed from your saved list." : "Report saved in this browser.");
    }
    render();
    return;
  }

  const confirmButton = event.target.closest("[data-confirm-report]");
  if (confirmButton) {
    const reportId = confirmButton.dataset.confirmReport;
    const wasConfirmed = confirmedReportIds.has(reportId);
    wasConfirmed ? confirmedReportIds.delete(reportId) : confirmedReportIds.add(reportId);
    if (!saveBrowserSet(CONFIRMED_KEY, confirmedReportIds)) {
      wasConfirmed ? confirmedReportIds.add(reportId) : confirmedReportIds.delete(reportId);
    } else {
      showToast(wasConfirmed ? "Confirmation removed." : "Thanks — marked as affecting you too.");
    }
    render();
    return;
  }

  const shareButton = event.target.closest("[data-share-report]");
  if (shareButton) shareReport(shareButton.dataset.shareReport);
});

$("#area-list").addEventListener("click", (event) => {
  const followButton = event.target.closest("[data-follow-area]");
  if (followButton) {
    const area = followButton.dataset.followArea;
    const wasFollowed = followedAreas.has(area);
    wasFollowed ? followedAreas.delete(area) : followedAreas.add(area);
    if (!saveBrowserSet(FOLLOWED_AREAS_KEY, followedAreas)) {
      wasFollowed ? followedAreas.add(area) : followedAreas.delete(area);
    } else {
      showToast(wasFollowed ? `You’re no longer following ${area}.` : `You’re now following ${area}.`);
    }
    render();
    return;
  }

  const areaButton = event.target.closest("[data-area-filter]");
  if (!areaButton) return;
  searchInput.value = areaButton.dataset.areaFilter;
  $("#reports").scrollIntoView({ behavior: "smooth", block: "start" });
  onFilterChange();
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
        body: { type: newReport.type, area: newReport.area, title: newReport.title, details: newReport.details },
      });
      resetReportFilters();
      reportForm.reset();
      updateFormHints();
      closeReportDialog();
      await refreshReports(false);
      showToast("Your report is now on the shared community board.");
      return;
    }

    newReport.id = window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : `report-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    reports.unshift(newReport);
    const saved = saveLocalReports();
    reportForm.reset();
    updateFormHints();
    closeReportDialog();
    resetReportFilters();
    render();
    highlightReport(newReport.id);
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
confirmedReportIds = loadBrowserSet(CONFIRMED_KEY);
initializeReports();
