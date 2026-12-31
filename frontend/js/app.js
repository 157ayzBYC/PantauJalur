/**
 * PantauJalur Frontend Logic
 * Terhubung langsung ke backend Laravel API sesuai hasil audit:
 * - GET    /api/tags
 * - GET    /api/cameras?region_id&status
 * - GET    /api/cameras/{camera}
 * - GET    /api/reports?region_id&status&severity&tag&search&page
 * - GET    /api/reports/{report}
 * - POST   /api/reports              (auth:api, multipart/form-data)
 * - DELETE /api/reports/{report}     (auth:api, owner/moderator/admin)
 * - POST   /api/reports/{report}/confirm (auth:api, 409 jika sudah konfirmasi)
 * - POST   /api/auth/login           (throttle:5,1)
 * - POST   /api/auth/register        (throttle:10,1)
 * - GET    /api/auth/me              (auth:api)
 * - POST   /api/auth/logout          (auth:api)
 * - GET    /api/moderation/reports   (moderator/admin)
 * - PATCH  /api/moderation/reports/{id}/status (moderator/admin)
 * - GET    /api/moderation/audit-logs (admin)
 * - POST/PATCH/DELETE /api/cameras  (admin)
 */
(function () {
  const cfg = window.APP_CONFIG;
  const api = window.PantauApi;

  function getInitialBasemap() {
    try {
      const savedBasemap = localStorage.getItem(cfg.STORAGE_KEYS.BASEMAP);
      return Object.prototype.hasOwnProperty.call(cfg.BASEMAPS, savedBasemap)
        ? savedBasemap
        : cfg.DEFAULT_BASEMAP;
    } catch (error) {
      console.warn('Pilihan layer peta tidak dapat dibaca dari penyimpanan lokal.', error);
      return cfg.DEFAULT_BASEMAP;
    }
  }

  const state = {
    user: api.getStoredUser(),
    basemapId: getInitialBasemap(),
    regionId: '',
    search: '',
    status: '',
    severity: '',
    tag: '',
    cameraStatus: '',
    page: 1,
    lastPage: 1,
    totalReports: 0,
    reports: [],
    cameras: [],
    moderationReports: [],
    moderationPage: 1,
    moderationLastPage: 1,
    auditLogs: [],
    auditPage: 1,
    auditLastPage: 1,
    adminCameras: [],
    moderationTab: 'reports',
    moderationPreviousFocus: null,
    tags: [],
    activeTab: 'reports',
    showReportsLayer: true,
    showCamerasLayer: true,
    sidebarOpen: window.innerWidth >= 768,
    selectedItem: null, // { type: 'report'|'camera', id }
    confirmedIds: new Set(),
    isPickingLocation: false,
    locationPickTarget: null,
    draftLatLng: null,
    cameraDraftLatLng: null,
    hlsInstance: null,
    searchDebounce: null,
  };

  let map;
  let basemapLayer = null;
  let basemapControlElement = null;
  let reportsLayerGroup;
  let camerasLayerGroup;
  let draftMarker = null;
  let cameraDraftMarker = null;
  const reportMarkers = new Map();
  const cameraMarkers = new Map();

  // ---- DOM helpers ----
  const $ = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function relativeTime(iso) {
    if (!iso) return '';
    const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (Number.isNaN(diffSec) || diffSec < 0) return 'baru saja';
    if (diffSec < 60) return `${diffSec} dtk lalu`;
    const min = Math.floor(diffSec / 60);
    if (min < 60) return `${min} mnt lalu`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} jam lalu`;
    return `${Math.floor(hr / 24)} hr lalu`;
  }

  function isSafeUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url, window.location.href);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  // ---- Toast notifications ----
  function showToast(message, type = 'info', duration = 4500) {
    const container = $('toast-container');
    if (!container) return;

    const styles = {
      success: 'border-emerald-400/35 bg-emerald-950/85 text-emerald-100',
      error: 'border-rose-400/35 bg-rose-950/85 text-rose-100',
      warning: 'border-amber-400/35 bg-amber-950/85 text-amber-100',
      info: 'border-sky-400/35 bg-slate-900/90 text-slate-100',
    };
    const dotColors = {
      success: 'bg-emerald-400',
      error: 'bg-rose-400',
      warning: 'bg-amber-400',
      info: 'bg-sky-400',
    };

    const toast = document.createElement('div');
    toast.className = `toast-item pointer-events-auto glass-panel-strong rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 text-xs shadow-2xl ${styles[type] || styles.info}`;
    toast.innerHTML = `
      <span class="h-2 w-2 rounded-full mt-1 shrink-0 ${dotColors[type] || dotColors.info}"></span>
      <span class="flex-1 leading-relaxed">${escapeHtml(message)}</span>
      <button type="button" class="text-slate-400 hover:text-white leading-none text-sm" aria-label="Tutup">&times;</button>
    `;

    toast.querySelector('button').addEventListener('click', () => toast.remove());
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-6px)';
      toast.style.transition = 'all 0.2s ease';
      setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  function handleApiError(err, fallbackMessage) {
    if (err instanceof api.ApiError) {
      if (err.isNetworkError) {
        showToast(err.message, 'error', 6500);
        return;
      }
      if (err.status === 422 && err.errors) {
        const firstField = Object.keys(err.errors)[0];
        const firstMsg = firstField ? err.errors[firstField][0] : err.message;
        showToast(firstMsg || err.message, 'warning', 5500);
        return;
      }
      if (err.status === 409) {
        showToast(err.message, 'warning');
        return;
      }
      if (err.status === 401 || err.status === 403) {
        showToast(err.message, 'error', 5000);
        return;
      }
      showToast(err.message || fallbackMessage, 'error');
      return;
    }
    showToast(fallbackMessage || 'Terjadi kesalahan yang tidak terduga.', 'error');
  }

  // ---- Badge helpers ----
  function severityMeta(severity) {
    switch (severity) {
      case 'berat':
        return { label: 'Berat', color: '#ef4444', badgeClass: 'bg-rose-500/20 text-rose-200 border-rose-400/35' };
      case 'sedang':
        return { label: 'Sedang', color: '#f59e0b', badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/35' };
      default:
        return { label: 'Ringan', color: '#10b981', badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' };
    }
  }

  function statusMeta(status) {
    switch (status) {
      case 'verified':
        return { label: 'Terverifikasi', badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/35', active: true };
      case 'resolved':
        return { label: 'Selesai', badgeClass: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35', active: false };
      case 'rejected':
        return { label: 'Ditolak', badgeClass: 'bg-slate-600/30 text-slate-300 border-slate-500/35', active: false };
      case 'expired':
        return { label: 'Kedaluwarsa', badgeClass: 'bg-slate-700/40 text-slate-400 border-slate-500/30', active: false };
      default:
        return { label: 'Pending', badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/30', active: true };
    }
  }

  function cameraStatusMeta(status) {
    switch (status) {
      case 'online':
        return { label: 'Online', color: '#38bdf8', badgeClass: 'bg-sky-500/20 text-sky-200 border-sky-400/35', dot: 'bg-sky-400' };
      case 'maintenance':
        return { label: 'Maintenance', color: '#f59e0b', badgeClass: 'bg-amber-500/20 text-amber-200 border-amber-400/35', dot: 'bg-amber-400' };
      default:
        return { label: 'Offline', color: '#64748b', badgeClass: 'bg-slate-600/30 text-slate-300 border-slate-500/35', dot: 'bg-slate-400' };
    }
  }

  // ---- Map Init & Markers ----
  function initMap() {
    map = L.map('map', {
      center: cfg.MAP_CENTER,
      zoom: cfg.MAP_ZOOM,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const basemapControl = L.control({ position: 'topright' });
    basemapControl.onAdd = () => {
      basemapControlElement = $('basemap-switcher-template').content.firstElementChild.cloneNode(true);
      L.DomEvent.disableClickPropagation(basemapControlElement);
      L.DomEvent.disableScrollPropagation(basemapControlElement);
      basemapControlElement.querySelectorAll('[data-basemap]').forEach((button) => {
        button.addEventListener('click', () => setBasemap(button.dataset.basemap));
      });
      return basemapControlElement;
    };
    basemapControl.addTo(map);
    setBasemap(state.basemapId, false);

    reportsLayerGroup = L.layerGroup().addTo(map);
    camerasLayerGroup = L.layerGroup().addTo(map);

    map.on('click', onMapClick);
  }

  function setBasemap(basemapId, persist = true) {
    const basemap = cfg.BASEMAPS[basemapId];
    if (!basemap) {
      console.error(`Layer peta tidak dikenal: ${basemapId}`);
      return;
    }

    const nextLayer = L.tileLayer(basemap.url, {
      attribution: basemap.attribution,
      maxZoom: 22,
      maxNativeZoom: basemap.maxNativeZoom,
      subdomains: basemap.subdomains || 'abc',
    }).addTo(map);

    if (basemapLayer) {
      map.removeLayer(basemapLayer);
    }
    basemapLayer = nextLayer;
    state.basemapId = basemapId;
    $('map').classList.toggle('dark-basemap', basemap.darkMode);

    if (persist) {
      try {
        localStorage.setItem(cfg.STORAGE_KEYS.BASEMAP, basemapId);
      } catch (error) {
        console.warn('Pilihan layer peta tidak dapat disimpan.', error);
      }
    }

    if (basemapControlElement) {
      basemapControlElement.querySelectorAll('[data-basemap]').forEach((button) => {
        const selected = button.dataset.basemap === basemapId;
        button.setAttribute('aria-pressed', String(selected));
      });
    }
  }

  function createReportIcon(report) {
    const sev = severityMeta(report.severity);
    const st = statusMeta(report.status);
    const mutedClass = st.active ? '' : 'pj-marker-muted';
    const bg = st.active ? sev.color : '#475569';

    return L.divIcon({
      className: '',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      popupAnchor: [0, -16],
      html: `
        <div class="pj-marker ${mutedClass}">
          <span class="pj-marker-pulse" style="background:${bg}"></span>
          <div class="pj-marker-core" style="background:${bg}">
            <svg class="w-3.5 h-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 9v4M12 17h.01" />
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            </svg>
          </div>
        </div>
      `,
    });
  }

  function createCameraIcon(camera) {
    const st = cameraStatusMeta(camera.status);
    const mutedClass = camera.status === 'online' ? '' : 'pj-marker-muted';

    return L.divIcon({
      className: '',
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      popupAnchor: [0, -16],
      html: `
        <div class="pj-marker pj-marker-cam ${mutedClass}">
          <span class="pj-marker-pulse" style="background:${st.color}"></span>
          <div class="pj-marker-core" style="background:${st.color}">
            <svg class="w-3.5 h-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
              <path d="m22 8-6 4 6 4V8Z" />
              <rect x="2" y="6" width="14" height="12" rx="2" />
            </svg>
          </div>
        </div>
      `,
    });
  }

  function renderReportMarkers() {
    reportsLayerGroup.clearLayers();
    reportMarkers.clear();

    if (!state.showReportsLayer) return;

    state.reports.forEach((report) => {
      const lat = parseFloat(report.latitude);
      const lng = parseFloat(report.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      const sev = severityMeta(report.severity);
      const st = statusMeta(report.status);
      const marker = L.marker([lat, lng], { icon: createReportIcon(report) });

      marker.bindPopup(`
        <div class="space-y-1.5">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${sev.badgeClass}">${escapeHtml(sev.label)}</span>
            <span class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${st.badgeClass}">${escapeHtml(st.label)}</span>
          </div>
          <p class="text-xs font-bold text-white leading-snug">${escapeHtml(report.title)}</p>
          <p class="text-[11px] text-slate-400">${escapeHtml(report.address_text || report.region?.name || '-')}</p>
          <button type="button" data-open-report="${report.id}" class="mt-1 w-full py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 text-[11px] font-semibold transition">
            Lihat Detail &amp; Konfirmasi
          </button>
        </div>
      `);

      marker.on('popupopen', (e) => {
        const btn = e.popup.getElement()?.querySelector(`[data-open-report="${report.id}"]`);
        if (btn) btn.addEventListener('click', () => openReportDetail(report.id));
      });

      marker.on('click', () => {
        if (!state.isPickingLocation) {
          openReportDetail(report.id, false);
        }
      });

      reportsLayerGroup.addLayer(marker);
      reportMarkers.set(Number(report.id), marker);
    });
  }

  function renderCameraMarkers() {
    camerasLayerGroup.clearLayers();
    cameraMarkers.clear();

    if (!state.showCamerasLayer) return;

    state.cameras.forEach((camera) => {
      const lat = parseFloat(camera.latitude);
      const lng = parseFloat(camera.longitude);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      const st = cameraStatusMeta(camera.status);
      const marker = L.marker([lat, lng], { icon: createCameraIcon(camera) });

      marker.bindPopup(`
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${st.badgeClass}">${escapeHtml(st.label)}</span>
            <span class="font-mono-tech text-[10px] uppercase text-slate-400">${escapeHtml(camera.stream_type || '-')}</span>
          </div>
          <p class="text-xs font-bold text-white leading-snug">${escapeHtml(camera.name)}</p>
          <p class="text-[11px] text-slate-400">${escapeHtml(camera.location_hint || '-')} &middot; ${escapeHtml(camera.region?.name || '-')}</p>
          <button type="button" data-open-camera="${camera.id}" class="mt-1 w-full py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/35 text-sky-200 text-[11px] font-semibold transition">
            Buka Preview CCTV
          </button>
        </div>
      `);

      marker.on('popupopen', (e) => {
        const btn = e.popup.getElement()?.querySelector(`[data-open-camera="${camera.id}"]`);
        if (btn) btn.addEventListener('click', () => openCameraDetail(camera.id));
      });

      marker.on('click', () => {
        if (!state.isPickingLocation) {
          openCameraDetail(camera.id, false);
        }
      });

      camerasLayerGroup.addLayer(marker);
      cameraMarkers.set(Number(camera.id), marker);
    });
  }

  function updateDraftMarker(lat, lng) {
    if (draftMarker) {
      map.removeLayer(draftMarker);
      draftMarker = null;
    }
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;

    draftMarker = L.marker([lat, lng], {
      icon: L.divIcon({
        className: '',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
        html: `
          <div class="pj-marker pj-marker-draft">
            <span class="pj-marker-pulse"></span>
            <div class="pj-marker-core">
              <svg class="w-3 h-3 text-slate-950" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="12" cy="12" r="6" />
              </svg>
            </div>
          </div>
        `,
      }),
    }).addTo(map);
  }

  function clearCameraDraftMarker() {
    if (cameraDraftMarker) {
      map.removeLayer(cameraDraftMarker);
      cameraDraftMarker = null;
    }
    state.cameraDraftLatLng = null;
  }

  function updateCameraDraftMarker(lat, lng) {
    clearCameraDraftMarker();
    if (Number.isNaN(lat) || Number.isNaN(lng)) return;

    state.cameraDraftLatLng = [lat, lng];
    cameraDraftMarker = L.marker([lat, lng], {
      icon: createCameraIcon({ status: 'online' }),
      interactive: false,
      keyboard: false,
      title: 'Preview lokasi CCTV',
      zIndexOffset: 1000,
    }).addTo(map);
  }

  function onMapClick(e) {
    if (!state.isPickingLocation) return;

    if (state.locationPickTarget === 'camera') {
      const lat = Number(e.latlng.lat.toFixed(7));
      const lng = Number(e.latlng.lng.toFixed(7));
      $('camera-latitude').value = lat.toFixed(7);
      $('camera-longitude').value = lng.toFixed(7);
      updateCameraDraftMarker(lat, lng);

      stopPickLocation(true);
      showToast(`Lokasi CCTV dipilih: ${lat.toFixed(7)}, ${lng.toFixed(7)}`, 'success', 3000);
      return;
    }

    const lat = Number(e.latlng.lat.toFixed(6));
    const lng = Number(e.latlng.lng.toFixed(6));
    state.draftLatLng = [lat, lng];

    $('rep-lat').value = String(lat);
    $('rep-lng').value = String(lng);
    updateDraftMarker(lat, lng);

    stopPickLocation(true);
    showToast(`Lokasi dipilih: ${lat}, ${lng}`, 'success', 3000);
  }

  function startPickLocation(target = 'report') {
    state.locationPickTarget = target === 'camera' ? 'camera' : 'report';
    state.isPickingLocation = true;
    $('map').classList.add('pick-mode');
    if (state.locationPickTarget === 'camera') {
      $('modal-moderation').classList.add('hidden');
      $('modal-moderation').classList.remove('is-flex');
      $('modal-moderation').setAttribute('aria-hidden', 'true');
      $('pick-location-instruction').textContent = 'Klik lokasi CCTV di peta, tekan Batal atau ESC untuk kembali';
    } else {
      $('modal-report').classList.add('hidden');
      $('modal-report').classList.remove('is-flex');
      $('pick-location-instruction').textContent = 'Klik titik pada peta untuk menentukan lokasi laporan';
    }
    $('pick-location-banner').classList.remove('hidden');
    $('pick-location-banner').classList.add('is-flex');
  }

  function stopPickLocation(reopenModal = true) {
    const target = state.locationPickTarget;
    state.isPickingLocation = false;
    state.locationPickTarget = null;
    $('map').classList.remove('pick-mode');
    $('pick-location-banner').classList.add('hidden');
    $('pick-location-banner').classList.remove('is-flex');
    $('pick-location-instruction').textContent = 'Klik titik pada peta untuk menentukan lokasi laporan';
    if (reopenModal) {
      if (target === 'camera') {
        openModerationPanel('cameras');
      } else {
        $('modal-report').classList.remove('hidden');
        $('modal-report').classList.add('is-flex');
      }
    }
  }

  // ---- Data Loading ----
  async function loadTags() {
    try {
      const res = await api.getTags();
      state.tags = Array.isArray(res?.data) ? res.data : [];
      renderTagFilters();
      renderFormTags();
    } catch (err) {
      handleApiError(err, 'Gagal memuat daftar tag.');
    }
  }

  async function loadReports() {
    const listEl = $('reports-list');
    if (listEl) {
      listEl.innerHTML = '<div class="text-center py-8 text-xs text-slate-400">Memuat laporan...</div>';
    }

    try {
      const res = await api.getReports({
        region_id: state.regionId,
        status: state.status,
        severity: state.severity,
        tag: state.tag,
        search: state.search,
        page: state.page,
      });

      const paginator = res?.data;
      state.reports = Array.isArray(paginator?.data) ? paginator.data : [];
      state.page = Number(paginator?.current_page || 1);
      state.lastPage = Number(paginator?.last_page || 1);
      state.totalReports = Number(paginator?.total ?? state.reports.length);

      updateStats();
      renderReportsList();
      renderReportMarkers();
    } catch (err) {
      if (listEl) {
        listEl.innerHTML = `
          <div class="rounded-xl border border-rose-400/25 bg-rose-950/30 p-4 text-center space-y-2">
            <p class="text-xs font-semibold text-rose-200">Gagal memuat laporan</p>
            <p class="text-[11px] text-rose-300/80">${escapeHtml(err.message)}</p>
          </div>
        `;
      }
      handleApiError(err, 'Gagal mengambil daftar laporan.');
    }
  }

  async function loadCameras() {
    const listEl = $('cameras-list');
    if (listEl) {
      listEl.innerHTML = '<div class="text-center py-8 text-xs text-slate-400">Memuat daftar CCTV...</div>';
    }

    try {
      const res = await api.getCameras({
        region_id: state.regionId,
        status: state.cameraStatus,
      });
      state.cameras = Array.isArray(res?.data) ? res.data : [];

      updateStats();
      renderCamerasList();
      renderCameraMarkers();
    } catch (err) {
      if (listEl) {
        listEl.innerHTML = `
          <div class="rounded-xl border border-rose-400/25 bg-rose-950/30 p-4 text-center space-y-2">
            <p class="text-xs font-semibold text-rose-200">Gagal memuat daftar CCTV</p>
            <p class="text-[11px] text-rose-300/80">${escapeHtml(err.message)}</p>
          </div>
        `;
      }
      handleApiError(err, 'Gagal mengambil daftar kamera CCTV.');
    }
  }

  function isAdmin() {
    return state.user?.role === 'admin';
  }

  function canModerate() {
    return ['moderator', 'admin'].includes(state.user?.role);
  }

  function setModerationTab(tab) {
    if (tab !== 'reports' && !isAdmin()) {
      tab = 'reports';
    }

    state.moderationTab = tab;
    document.querySelectorAll('[data-moderation-tab]').forEach((button) => {
      const selected = button.dataset.moderationTab === tab;
      const allowed = button.dataset.moderationTab === 'reports' || isAdmin();
      button.setAttribute('aria-selected', String(selected));
      button.className = selected
        ? 'moderation-tab py-2 px-3 rounded-xl text-xs font-semibold bg-sky-500/20 text-sky-100 border border-sky-400/25 transition'
        : 'moderation-tab py-2 px-3 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-white/5 border border-transparent transition';
      button.classList.toggle('hidden', !allowed);
    });

    ['reports', 'audit', 'cameras'].forEach((panel) => {
      const section = $(`moderation-panel-${panel}`);
      const selected = panel === tab;
      section.classList.toggle('hidden', !selected);
      section.classList.toggle('is-flex', selected);
    });

    if (tab === 'reports') loadModerationReports();
    if (tab === 'audit') loadAuditLogs();
    if (tab === 'cameras') loadAdminCameras();
  }

  function openModerationPanel(tab = 'reports') {
    if (!canModerate()) {
      showToast('Panel ini hanya tersedia untuk moderator dan admin.', 'warning');
      return;
    }

    state.moderationPreviousFocus = document.activeElement;
    $('modal-moderation').classList.remove('hidden');
    $('modal-moderation').classList.add('is-flex');
    $('modal-moderation').setAttribute('aria-hidden', 'false');
    setModerationTab(tab);
    $('modal-moderation').querySelector('[data-close-modal="modal-moderation"]').focus();
  }

  function setPagination(wrapId, pageId, prevId, nextId, page, lastPage) {
    const wrap = $(wrapId);
    wrap.classList.toggle('hidden', lastPage <= 1);
    wrap.classList.toggle('is-flex', lastPage > 1);
    $(pageId).textContent = `Halaman ${page} / ${lastPage}`;
    $(prevId).disabled = page <= 1;
    $(nextId).disabled = page >= lastPage;
  }

  function renderModerationReports() {
    const list = $('moderation-reports-list');

    if (state.moderationReports.length === 0) {
      list.innerHTML = '<div class="py-12 text-center"><p class="text-sm font-semibold text-slate-200">Antrean sedang kosong</p><p class="mt-1 text-xs text-slate-400">Laporan yang perlu ditinjau akan muncul di sini.</p></div>';
      return;
    }

    list.innerHTML = state.moderationReports.map((report) => {
      const severity = severityMeta(report.severity);
      const status = statusMeta(report.status);

      return `
        <article data-moderation-report-card="${Number(report.id)}" class="rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 sm:p-4">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="min-w-0">
              <p class="text-sm font-semibold text-white leading-snug">${escapeHtml(report.title)}</p>
              <p class="mt-1 text-[11px] text-slate-400">${escapeHtml(report.region?.name || 'Wilayah tidak diketahui')} · ${escapeHtml(report.address_text || 'Lokasi tidak dicantumkan')}</p>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <span class="px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${severity.badgeClass}">${escapeHtml(severity.label)}</span>
              <span class="px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${status.badgeClass}">${escapeHtml(status.label)}</span>
            </div>
          </div>
          <p class="mt-2 text-xs text-slate-300 leading-relaxed whitespace-pre-line">${escapeHtml(report.description || '')}</p>
          <div class="mt-3 pt-3 border-t border-white/[0.08] grid sm:grid-cols-[minmax(120px,0.65fr)_minmax(180px,1fr)_auto] gap-2.5 items-end">
            <div>
              <label for="moderation-status-${Number(report.id)}" class="block text-[10px] font-semibold text-slate-400 mb-1">Status baru</label>
              <select id="moderation-status-${Number(report.id)}" data-moderation-status class="w-full px-2.5 py-2 rounded-xl bg-slate-900/80 border border-white/10 focus:border-sky-400/70 focus:outline-none text-xs text-white">
                <option value="verified">Terverifikasi</option>
                <option value="resolved">Selesai</option>
                <option value="rejected">Ditolak</option>
                <option value="expired">Kedaluwarsa</option>
              </select>
            </div>
            <div>
              <label for="moderation-note-${Number(report.id)}" class="block text-[10px] font-semibold text-slate-400 mb-1">Catatan (opsional)</label>
              <input id="moderation-note-${Number(report.id)}" data-moderation-note type="text" maxlength="1000" placeholder="Alasan atau tindak lanjut" class="w-full px-2.5 py-2 rounded-xl bg-slate-900/80 border border-white/10 focus:border-sky-400/70 focus:outline-none text-xs text-white placeholder:text-slate-500" />
            </div>
            <button type="button" data-save-moderation-report class="px-3 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-xs font-semibold text-sky-100 disabled:opacity-50 disabled:pointer-events-none transition">
              Simpan status
            </button>
          </div>
          <p class="mt-2 text-[10px] text-slate-500">Pelapor: ${escapeHtml(report.user?.name || 'Pengguna')} · ${escapeHtml(formatDate(report.created_at))}</p>
        </article>
      `;
    }).join('');
  }

  async function loadModerationReports() {
    if (!canModerate()) return;

    const list = $('moderation-reports-list');
    list.innerHTML = '<div class="text-center py-10 text-xs text-slate-400">Memuat antrean laporan...</div>';

    try {
      const response = await api.getModerationReports({ page: state.moderationPage });
      const paginator = response?.data;
      state.moderationReports = Array.isArray(paginator?.data) ? paginator.data : [];
      state.moderationPage = Number(paginator?.current_page || 1);
      state.moderationLastPage = Number(paginator?.last_page || 1);
      renderModerationReports();
      setPagination(
        'moderation-reports-pagination',
        'moderation-reports-page',
        'btn-moderation-reports-prev',
        'btn-moderation-reports-next',
        state.moderationPage,
        state.moderationLastPage
      );
    } catch (err) {
      list.innerHTML = `
        <div class="rounded-xl border border-rose-400/25 bg-rose-950/30 p-4 text-center space-y-2">
          <p class="text-xs font-semibold text-rose-200">Antrean laporan gagal dimuat</p>
          <p class="text-[11px] text-rose-300/80">${escapeHtml(err.message)}</p>
        </div>
      `;
      handleApiError(err, 'Gagal mengambil antrean laporan.');
    }
  }

  async function exportModerationReportsCsv() {
    if (!canModerate()) {
      showToast('Fitur ekspor CSV hanya tersedia untuk moderator dan admin.', 'warning');
      return;
    }

    const button = $('btn-export-reports-csv');
    const originalHtml = button ? button.innerHTML : '';
    if (button) {
      button.disabled = true;
      button.textContent = 'Mengekspor...';
    }

    try {
      const { blob, filename } = await api.exportReportsCsv();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename || 'laporan-pantaujalur.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(`File ${link.download} berhasil diunduh.`, 'success');
    } catch (err) {
      handleApiError(err, 'Gagal mengekspor laporan ke CSV.');
    } finally {
      if (button) {
        button.disabled = false;
        button.innerHTML = originalHtml;
      }
    }
  }

  async function saveModerationReport(button) {
    const card = button.closest('[data-moderation-report-card]');
    const reportId = Number(card?.dataset.moderationReportCard);
    const status = card?.querySelector('[data-moderation-status]')?.value;
    const note = card?.querySelector('[data-moderation-note]')?.value.trim() || '';
    if (!reportId || !status) return;

    button.disabled = true;
    button.textContent = 'Menyimpan...';

    try {
      const response = await api.updateModerationReportStatus(reportId, { status, note });
      showToast(response?.message || 'Status laporan berhasil diperbarui.', 'success');
      await Promise.all([loadModerationReports(), refreshAll()]);
      if (isAdmin() && state.moderationTab === 'audit') {
        await loadAuditLogs();
      }
    } catch (err) {
      handleApiError(err, 'Gagal memperbarui status laporan.');
    } finally {
      button.disabled = false;
      button.textContent = 'Simpan status';
    }
  }

  function renderAuditLogs() {
    const list = $('audit-logs-list');

    if (state.auditLogs.length === 0) {
      list.innerHTML = '<div class="py-12 text-center"><p class="text-sm font-semibold text-slate-200">Belum ada riwayat perubahan</p><p class="mt-1 text-xs text-slate-400">Perubahan status laporan akan tercatat di sini.</p></div>';
      return;
    }

    const rows = state.auditLogs.map((entry) => `
      <tr class="border-b border-white/[0.07] last:border-0 align-top">
        <td class="whitespace-nowrap px-3 py-3 text-[11px] text-slate-400">${escapeHtml(formatDate(entry.created_at))}</td>
        <td class="px-3 py-3 text-xs text-slate-200">${escapeHtml(entry.user?.name || 'Pengguna')}</td>
        <td class="px-3 py-3">
          <p class="text-xs font-semibold text-white">${escapeHtml(entry.action || 'Perubahan')}</p>
          <p class="mt-1 text-[11px] text-slate-400">Laporan #${escapeHtml(entry.target_id)} · ${escapeHtml(entry.old_status || '-')} → ${escapeHtml(entry.new_status || '-')}</p>
        </td>
        <td class="min-w-[180px] px-3 py-3 text-xs text-slate-300">${escapeHtml(entry.note || '—')}</td>
      </tr>
    `).join('');

    list.innerHTML = `
      <div class="overflow-x-auto rounded-xl border border-white/10">
        <table class="w-full min-w-[680px] text-left">
          <thead class="bg-white/[0.04] text-[10px] uppercase tracking-wide text-slate-400">
            <tr>
              <th class="px-3 py-2.5 font-semibold">Waktu</th>
              <th class="px-3 py-2.5 font-semibold">Pelaku</th>
              <th class="px-3 py-2.5 font-semibold">Perubahan</th>
              <th class="px-3 py-2.5 font-semibold">Catatan</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  async function loadAuditLogs() {
    if (!isAdmin()) return;

    const list = $('audit-logs-list');
    list.innerHTML = '<div class="text-center py-10 text-xs text-slate-400">Memuat audit log...</div>';

    try {
      const response = await api.getAuditLogs({ page: state.auditPage });
      const paginator = response?.data;
      state.auditLogs = Array.isArray(paginator?.data) ? paginator.data : [];
      state.auditPage = Number(paginator?.current_page || 1);
      state.auditLastPage = Number(paginator?.last_page || 1);
      renderAuditLogs();
      setPagination(
        'audit-logs-pagination',
        'audit-logs-page',
        'btn-audit-logs-prev',
        'btn-audit-logs-next',
        state.auditPage,
        state.auditLastPage
      );
    } catch (err) {
      list.innerHTML = `
        <div class="rounded-xl border border-rose-400/25 bg-rose-950/30 p-4 text-center space-y-2">
          <p class="text-xs font-semibold text-rose-200">Audit log gagal dimuat</p>
          <p class="text-[11px] text-rose-300/80">${escapeHtml(err.message)}</p>
        </div>
      `;
      handleApiError(err, 'Gagal mengambil audit log.');
    }
  }

  function renderAdminCameras() {
    const list = $('admin-cameras-list');

    if (state.adminCameras.length === 0) {
      list.innerHTML = '<div class="py-10 text-center"><p class="text-sm font-semibold text-slate-200">Belum ada kamera</p><p class="mt-1 text-xs text-slate-400">Tambahkan kamera untuk menampilkannya di peta.</p></div>';
      return;
    }

    list.innerHTML = state.adminCameras.map((camera) => {
      const status = cameraStatusMeta(camera.status);
      return `
        <article data-admin-camera="${Number(camera.id)}" class="rounded-xl border border-white/10 bg-white/[0.035] p-3.5">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="text-xs font-semibold text-white truncate">${escapeHtml(camera.name)}</p>
              <p class="mt-1 text-[11px] text-slate-400">${escapeHtml(camera.region?.name || `Wilayah #${camera.region_id}`)} · ${escapeHtml(camera.location_hint || 'Lokasi tidak dicantumkan')}</p>
              <p class="mt-1 text-[10px] text-slate-500">${escapeHtml(camera.stream_type || '')} · ${escapeHtml(camera.latitude)}, ${escapeHtml(camera.longitude)}</p>
            </div>
            <span class="shrink-0 px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${status.badgeClass}">${escapeHtml(status.label)}</span>
          </div>
          <div class="mt-3 flex items-center justify-end gap-2 border-t border-white/[0.07] pt-2.5">
            <button type="button" data-edit-admin-camera="${Number(camera.id)}" class="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] font-semibold text-slate-200 transition">Ubah</button>
            <button type="button" data-delete-admin-camera="${Number(camera.id)}" class="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 text-[10px] font-semibold text-rose-200 transition">Hapus</button>
          </div>
        </article>
      `;
    }).join('');
  }

  async function loadAdminCameras() {
    if (!isAdmin()) return;

    const list = $('admin-cameras-list');
    list.innerHTML = '<div class="text-center py-10 text-xs text-slate-400">Memuat daftar kamera...</div>';

    try {
      const response = await api.getCameras();
      state.adminCameras = Array.isArray(response?.data) ? response.data : [];
      renderAdminCameras();
    } catch (err) {
      list.innerHTML = `
        <div class="rounded-xl border border-rose-400/25 bg-rose-950/30 p-4 text-center space-y-2">
          <p class="text-xs font-semibold text-rose-200">Kamera gagal dimuat</p>
          <p class="text-[11px] text-rose-300/80">${escapeHtml(err.message)}</p>
        </div>
      `;
      handleApiError(err, 'Gagal mengambil daftar kamera.');
    }
  }

  function resetCameraForm() {
    const form = $('form-admin-camera');
    clearCameraDraftMarker();
    form.reset();
    form.classList.add('hidden');
    $('moderation-camera-grid').classList.remove('camera-editor-open');
    $('camera-edit-id').value = '';
    $('camera-form-title').textContent = 'Tambah kamera';
    $('btn-save-camera').textContent = 'Simpan kamera';
    $('camera-form-error').classList.add('hidden');
    $('camera-form-error').textContent = '';
  }

  function openCameraForm(camera = null) {
    const form = $('form-admin-camera');
    clearCameraDraftMarker();
    form.reset();
    $('camera-edit-id').value = camera ? String(camera.id) : '';
    $('camera-form-title').textContent = camera ? 'Ubah kamera' : 'Tambah kamera';
    $('btn-save-camera').textContent = camera ? 'Simpan perubahan' : 'Simpan kamera';
    $('camera-region').value = String(camera?.region_id || state.regionId || 1);
    $('camera-name').value = camera?.name || '';
    $('camera-location').value = camera?.location_hint || '';
    $('camera-latitude').value = camera?.latitude ?? '';
    $('camera-longitude').value = camera?.longitude ?? '';
    $('camera-stream-url').value = camera?.stream_url || '';
    $('camera-stream-type').value = camera?.stream_type || 'hls';
    $('camera-status').value = camera?.status || 'online';
    $('camera-form-error').classList.add('hidden');
    $('camera-form-error').textContent = '';
    form.classList.remove('hidden');
    $('moderation-camera-grid').classList.add('camera-editor-open');
    $('camera-name').focus();
  }

  async function deleteAdminCamera(cameraId, button) {
    if (!window.confirm('Hapus kamera CCTV ini?')) return;

    button.disabled = true;
    try {
      const response = await api.deleteCamera(cameraId);
      showToast(response?.message || 'Kamera berhasil dihapus.', 'success');
      await Promise.all([loadAdminCameras(), refreshAll()]);
    } catch (err) {
      handleApiError(err, 'Gagal menghapus kamera.');
      button.disabled = false;
    }
  }

  async function saveAdminCamera(event) {
    event.preventDefault();
    const button = $('btn-save-camera');
    const errorEl = $('camera-form-error');
    const cameraId = $('camera-edit-id').value;
    const payload = {
      region_id: Number($('camera-region').value),
      name: $('camera-name').value.trim(),
      location_hint: $('camera-location').value.trim(),
      latitude: Number($('camera-latitude').value),
      longitude: Number($('camera-longitude').value),
      stream_url: $('camera-stream-url').value.trim(),
      stream_type: $('camera-stream-type').value,
      status: $('camera-status').value,
    };

    errorEl.classList.add('hidden');
    button.disabled = true;
    button.textContent = cameraId ? 'Menyimpan...' : 'Menambahkan...';

    try {
      const response = cameraId
        ? await api.updateCamera(cameraId, payload)
        : await api.createCamera(payload);
      showToast(response?.message || (cameraId ? 'Kamera berhasil diperbarui.' : 'Kamera berhasil dibuat.'), 'success');
      resetCameraForm();
      await Promise.all([loadAdminCameras(), refreshAll()]);
    } catch (err) {
      const firstError = err.errors ? Object.values(err.errors)[0]?.[0] : null;
      errorEl.textContent = firstError || err.message || 'Kamera gagal disimpan.';
      errorEl.classList.remove('hidden');
      handleApiError(err, 'Gagal menyimpan kamera.');
    } finally {
      button.disabled = false;
      button.textContent = $('camera-edit-id').value ? 'Simpan perubahan' : 'Simpan kamera';
    }
  }

  async function refreshAll() {
    const icon = $('icon-refresh');
    if (icon) icon.classList.add('animate-spin');
    await Promise.all([loadReports(), loadCameras()]);
    if (icon) icon.classList.remove('animate-spin');
  }

  function updateStats() {
    $('badge-count-reports').textContent = String(state.totalReports);
    $('badge-count-cameras').textContent = String(state.cameras.length);
    $('stat-reports-total').textContent = String(state.totalReports);
    $('stat-reports-heavy').textContent = String(state.reports.filter((r) => r.severity === 'berat').length);
    $('stat-cameras-online').textContent = String(state.cameras.filter((c) => c.status === 'online').length);
  }

  // ---- Render Lists ----
  function renderTagFilters() {
    const wrap = $('filter-tags');
    if (!wrap) return;

    const allBtn = `
      <button type="button" data-tag="" class="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
        state.tag === ''
          ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
          : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
      }">Semua Tag</button>
    `;

    const tagBtns = state.tags
      .map((t) => {
        const active = state.tag === t.slug;
        return `
          <button type="button" data-tag="${escapeHtml(t.slug)}" class="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
            active
              ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
              : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
          }">${escapeHtml(t.name)}</button>
        `;
      })
      .join('');

    wrap.innerHTML = allBtn + tagBtns;
    wrap.querySelectorAll('[data-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tag = btn.dataset.tag || '';
        state.page = 1;
        renderTagFilters();
        loadReports();
      });
    });
  }

  function renderFormTags() {
    const wrap = $('rep-tags-container');
    if (!wrap) return;

    if (state.tags.length === 0) {
      wrap.innerHTML = '<span class="text-[11px] text-slate-500">Belum ada tag tersedia.</span>';
      return;
    }

    wrap.innerHTML = state.tags
      .map(
        (t) => `
        <label class="cursor-pointer select-none">
          <input type="checkbox" name="tag_ids[]" value="${t.id}" class="peer sr-only" />
          <span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-semibold border border-white/10 bg-white/5 text-slate-300 peer-checked:bg-sky-500/25 peer-checked:text-sky-200 peer-checked:border-sky-400/50 transition">
            ${escapeHtml(t.name)}
          </span>
        </label>
      `
      )
      .join('');
  }

  function renderReportsList() {
    const listEl = $('reports-list');
    const pagWrap = $('reports-pagination');
    if (!listEl) return;

    if (state.reports.length === 0) {
      listEl.innerHTML = `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center space-y-1">
          <p class="text-xs font-semibold text-slate-300">Tidak ada laporan ditemukan</p>
          <p class="text-[11px] text-slate-500">Coba ubah filter wilayah, status, atau kata kunci pencarian.</p>
        </div>
      `;
      pagWrap.classList.add('hidden');
      return;
    }

    listEl.innerHTML = state.reports
      .map((r) => {
        const sev = severityMeta(r.severity);
        const st = statusMeta(r.status);
        const selected = state.selectedItem?.type === 'report' && state.selectedItem?.id === Number(r.id);
        const confirms = r.votes_count ?? r.confirm_count ?? 0;

        return `
          <article data-report-card="${r.id}" class="cursor-pointer rounded-xl p-3 border transition ${
            selected
              ? 'bg-sky-500/10 border-sky-400/45'
              : 'bg-white/[0.03] hover:bg-white/[0.06] border-white/10'
          }">
            <div class="flex items-start justify-between gap-2 mb-1.5">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${sev.badgeClass}">${escapeHtml(sev.label)}</span>
                <span class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold border ${st.badgeClass}">${escapeHtml(st.label)}</span>
              </div>
              <span class="text-[10px] text-slate-500 shrink-0">${escapeHtml(relativeTime(r.created_at))}</span>
            </div>
            <h3 class="text-xs font-bold text-white leading-snug line-clamp-2">${escapeHtml(r.title)}</h3>
            <p class="text-[11px] text-slate-400 mt-1 line-clamp-1">${escapeHtml(r.address_text || r.description || '-')}</p>
            <div class="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-white/5 text-[10px] text-slate-400">
              <span>${escapeHtml(r.region?.name || 'Malang Raya')}</span>
              <span class="flex items-center gap-1 font-mono-tech text-slate-300">
                <svg class="w-3 h-3 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
                </svg>
                ${confirms}
              </span>
            </div>
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-report-card]').forEach((card) => {
      card.addEventListener('click', () => {
        openReportDetail(Number(card.dataset.reportCard), true);
      });
    });

    if (state.lastPage > 1) {
      pagWrap.classList.remove('hidden');
      $('pagination-info').textContent = `Hal ${state.page} / ${state.lastPage} (${state.totalReports})`;
      $('btn-prev-page').disabled = state.page <= 1;
      $('btn-next-page').disabled = state.page >= state.lastPage;
    } else {
      pagWrap.classList.add('hidden');
    }
  }

  function renderCamerasList() {
    const listEl = $('cameras-list');
    if (!listEl) return;

    if (state.cameras.length === 0) {
      listEl.innerHTML = `
        <div class="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center space-y-1">
          <p class="text-xs font-semibold text-slate-300">Tidak ada kamera ditemukan</p>
          <p class="text-[11px] text-slate-500">Coba pilih wilayah atau status kamera lain.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = state.cameras
      .map((c) => {
        const st = cameraStatusMeta(c.status);
        const selected = state.selectedItem?.type === 'camera' && state.selectedItem?.id === Number(c.id);

        return `
          <article data-camera-card="${c.id}" class="cursor-pointer rounded-xl p-3 border transition ${
            selected
              ? 'bg-sky-500/10 border-sky-400/45'
              : 'bg-white/[0.03] hover:bg-white/[0.06] border-white/10'
          }">
            <div class="flex items-center justify-between gap-2 mb-1.5">
              <span class="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${st.badgeClass}">
                <span class="h-1.5 w-1.5 rounded-full ${st.dot}"></span>
                ${escapeHtml(st.label)}
              </span>
              <span class="font-mono-tech text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/5 text-slate-400">${escapeHtml(c.stream_type || '-')}</span>
            </div>
            <h3 class="text-xs font-bold text-white leading-snug">${escapeHtml(c.name)}</h3>
            <p class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(c.location_hint || '-')}</p>
            <p class="text-[10px] text-slate-500 mt-1.5">${escapeHtml(c.region?.name || '-')}</p>
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-camera-card]').forEach((card) => {
      card.addEventListener('click', () => {
        openCameraDetail(Number(card.dataset.cameraCard), true);
      });
    });
  }

  // ---- Detail Drawer ----
  function destroyHls() {
    if (state.hlsInstance) {
      try {
        state.hlsInstance.destroy();
      } catch {
        // ignore
      }
      state.hlsInstance = null;
    }
  }

  function showDrawer(heading) {
    $('drawer-heading').textContent = heading;
    const drawer = $('detail-drawer');
    drawer.classList.remove('translate-x-[120%]', 'opacity-0', 'pointer-events-none');
  }

  function closeDrawer() {
    destroyHls();
    state.selectedItem = null;
    const drawer = $('detail-drawer');
    drawer.classList.add('translate-x-[120%]', 'opacity-0', 'pointer-events-none');
    renderReportsList();
    renderCamerasList();
  }

  async function openReportDetail(id, fly = true) {
    destroyHls();
    state.selectedItem = { type: 'report', id: Number(id) };
    renderReportsList();
    showDrawer('Detail Laporan');

    const localReport = state.reports.find((r) => Number(r.id) === Number(id));
    if (localReport) {
      renderReportDetail(localReport);
      if (fly) {
        const lat = parseFloat(localReport.latitude);
        const lng = parseFloat(localReport.longitude);
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.65 });
        }
      }
    } else {
      $('drawer-body').innerHTML = '<div class="py-10 text-center text-xs text-slate-400">Memuat detail laporan...</div>';
    }

    try {
      const res = await api.getReport(id);
      if (res?.data && state.selectedItem?.type === 'report' && state.selectedItem?.id === Number(id)) {
        renderReportDetail(res.data);
      }
    } catch (err) {
      if (!localReport) {
        handleApiError(err, 'Gagal memuat detail laporan.');
        closeDrawer();
      }
    }
  }

  function renderReportDetail(report) {
    const sev = severityMeta(report.severity);
    const st = statusMeta(report.status);
    const confirms = report.votes_count ?? report.confirm_count ?? 0;
    const alreadyConfirmed = state.confirmedIds.has(Number(report.id));
    const canDelete =
      state.user &&
      (Number(state.user.id) === Number(report.user_id) ||
        state.user.role === 'moderator' ||
        state.user.role === 'admin');

    const photoHtml =
      report.photo_url && isSafeUrl(report.photo_url)
        ? `
        <div class="rounded-xl overflow-hidden border border-white/10 bg-black/40">
          <img
            src="${escapeHtml(report.photo_url)}"
            alt="Foto laporan ${escapeHtml(report.title)}"
            class="w-full max-h-56 object-cover"
            onerror="this.parentElement.innerHTML='<div class=&quot;p-6 text-center text-xs text-slate-400&quot;>Foto tidak dapat dimuat</div>'"
          />
        </div>
      `
        : '';

    const tagsHtml =
      Array.isArray(report.tags) && report.tags.length > 0
        ? `
        <div class="flex flex-wrap gap-1.5">
          ${report.tags
            .map(
              (t) => `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/5 border border-white/10 text-slate-300">#${escapeHtml(t.name)}</span>`
            )
            .join('')}
        </div>
      `
        : '';

    $('drawer-body').innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold border ${sev.badgeClass}">${escapeHtml(sev.label)}</span>
          <span class="px-2 py-0.5 rounded-md text-[11px] font-semibold border ${st.badgeClass}">${escapeHtml(st.label)}</span>
          <span class="px-2 py-0.5 rounded-md text-[11px] bg-white/5 border border-white/10 text-slate-300">${escapeHtml(report.region?.name || '-')}</span>
        </div>

        <div>
          <h3 class="text-base font-bold text-white leading-snug">${escapeHtml(report.title)}</h3>
          <p class="text-xs text-slate-400 mt-1">${escapeHtml(report.address_text || 'Alamat tidak dicantumkan')}</p>
        </div>

        ${photoHtml}

        <div class="rounded-xl bg-white/[0.03] border border-white/10 p-3">
          <p class="text-[10px] uppercase tracking-wider text-slate-400 font-semibold mb-1">Deskripsi</p>
          <p class="text-xs text-slate-200 leading-relaxed whitespace-pre-line">${escapeHtml(report.description)}</p>
        </div>

        ${tagsHtml}

        <div class="grid grid-cols-2 gap-2 text-[11px]">
          <div class="rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
            <p class="text-slate-500 text-[10px]">Pelapor</p>
            <p class="text-slate-200 font-semibold mt-0.5 truncate">${escapeHtml(report.user?.name || '-')}</p>
          </div>
          <div class="rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
            <p class="text-slate-500 text-[10px]">Waktu Lapor</p>
            <p class="text-slate-200 font-semibold mt-0.5">${escapeHtml(formatDate(report.created_at))}</p>
          </div>
        </div>

        <div class="rounded-xl bg-white/[0.03] border border-white/10 px-3 py-2 flex items-center justify-between text-[11px]">
          <span class="text-slate-400">Koordinat</span>
          <span class="font-mono-tech text-slate-200">${escapeHtml(report.latitude)}, ${escapeHtml(report.longitude)}</span>
        </div>

        <!-- Konfirmasi "Masih Terjadi" -->
        <div class="rounded-xl bg-amber-500/[0.08] border border-amber-400/25 p-3 space-y-2.5">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-amber-100">Konfirmasi Warga</span>
            <span id="detail-confirm-count" class="font-mono-tech text-sm font-bold text-amber-300">${confirms}</span>
          </div>
          <button
            id="btn-confirm-report"
            type="button"
            ${alreadyConfirmed ? 'disabled' : ''}
            class="w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              alreadyConfirmed
                ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 cursor-not-allowed'
                : 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20'
            }"
          >
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
            </svg>
            ${alreadyConfirmed ? 'Sudah Dikonfirmasi' : 'Masih Terjadi'}
          </button>
          ${
            !state.user
              ? '<p class="text-[10px] text-amber-200/70 text-center">Perlu login untuk mengonfirmasi laporan ini.</p>'
              : ''
          }
        </div>

        ${
          canDelete
            ? `
            <button id="btn-delete-report" type="button" class="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 text-xs font-semibold transition">
              Hapus Laporan Ini
            </button>
          `
            : ''
        }
      </div>
    `;

    const confirmBtn = $('btn-confirm-report');
    if (confirmBtn && !alreadyConfirmed) {
      confirmBtn.addEventListener('click', () => handleConfirmReport(report.id));
    }

    const deleteBtn = $('btn-delete-report');
    if (deleteBtn) {
      deleteBtn.addEventListener('click', () => handleDeleteReport(report.id));
    }
  }

  async function handleConfirmReport(reportId) {
    if (!state.user) {
      showToast('Silakan masuk terlebih dahulu untuk mengonfirmasi laporan.', 'warning');
      openAuthModal('login');
      return;
    }

    const btn = $('btn-confirm-report');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Mengirim...';
    }

    try {
      const res = await api.confirmReport(reportId);
      const newCount = res?.data?.votes_count;
      state.confirmedIds.add(Number(reportId));

      const report = state.reports.find((r) => Number(r.id) === Number(reportId));
      if (report && typeof newCount === 'number') {
        report.confirm_count = newCount;
        report.votes_count = newCount;
      }

      if ($('detail-confirm-count') && typeof newCount === 'number') {
        $('detail-confirm-count').textContent = String(newCount);
      }

      if (btn) {
        btn.className = 'w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 cursor-not-allowed';
        btn.textContent = 'Sudah Dikonfirmasi';
      }

      renderReportsList();
      showToast(res?.message || 'Konfirmasi laporan berhasil.', 'success');
    } catch (err) {
      if (err instanceof api.ApiError && err.status === 409) {
        state.confirmedIds.add(Number(reportId));
        if (btn) {
          btn.className = 'w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 cursor-not-allowed';
          btn.textContent = 'Sudah Dikonfirmasi';
        }
      } else if (btn) {
        btn.disabled = false;
        btn.textContent = 'Masih Terjadi';
      }
      handleApiError(err, 'Gagal mengonfirmasi laporan.');
    }
  }

  async function handleDeleteReport(reportId) {
    if (!window.confirm('Yakin ingin menghapus laporan ini secara permanen?')) return;

    try {
      await api.deleteReport(reportId);
      showToast('Laporan berhasil dihapus.', 'success');
      closeDrawer();
      await loadReports();
    } catch (err) {
      handleApiError(err, 'Gagal menghapus laporan.');
    }
  }

  async function openCameraDetail(id, fly = true) {
    destroyHls();
    state.selectedItem = { type: 'camera', id: Number(id) };
    renderCamerasList();
    showDrawer('Detail Kamera CCTV');

    const localCam = state.cameras.find((c) => Number(c.id) === Number(id));
    if (localCam) {
      renderCameraDetail(localCam);
      if (fly) {
        const lat = parseFloat(localCam.latitude);
        const lng = parseFloat(localCam.longitude);
        if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
          map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.65 });
        }
      }
    } else {
      $('drawer-body').innerHTML = '<div class="py-10 text-center text-xs text-slate-400">Memuat detail kamera...</div>';
      try {
        const res = await api.getCamera(id);
        if (res?.data) renderCameraDetail(res.data);
      } catch (err) {
        handleApiError(err, 'Gagal memuat detail kamera.');
        closeDrawer();
      }
    }
  }

  function renderCameraFallback(container, camera, reason) {
    if (!container) return;
    const st = cameraStatusMeta(camera.status);
    container.innerHTML = `
      <div class="h-52 w-full flex flex-col items-center justify-center p-5 text-center bg-slate-950/80 gap-2">
        <div class="h-11 w-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-slate-400">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="m2 2 20 20" />
            <path d="M16 16v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h1" />
            <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l1 1L22 8v8" />
          </svg>
        </div>
        <p class="text-xs font-bold text-slate-200">Preview Stream Tidak Tersedia</p>
        <p class="text-[11px] text-slate-400 max-w-[260px]">${escapeHtml(reason || `Status kamera saat ini: ${st.label}.`)}</p>
      </div>
    `;
  }

  function renderCameraDetail(camera) {
    const st = cameraStatusMeta(camera.status);
    const hasSafeStream = isSafeUrl(camera.stream_url);

    $('drawer-body').innerHTML = `
      <div class="space-y-4">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border ${st.badgeClass}">
            <span class="h-1.5 w-1.5 rounded-full ${st.dot}"></span>
            ${escapeHtml(st.label)}
          </span>
          <span class="font-mono-tech text-[10px] uppercase px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-slate-300">${escapeHtml(camera.stream_type || '-')}</span>
          <span class="px-2 py-0.5 rounded-md text-[11px] bg-white/5 border border-white/10 text-slate-300">${escapeHtml(camera.region?.name || '-')}</span>
        </div>

        <div>
          <h3 class="text-base font-bold text-white leading-snug">${escapeHtml(camera.name)}</h3>
          <p class="text-xs text-slate-400 mt-1">${escapeHtml(camera.location_hint || '-')}</p>
        </div>

        <!-- Stream Preview Box -->
        <div id="camera-preview-box" class="rounded-xl overflow-hidden border border-white/10 bg-black/50 min-h-[208px]"></div>

        <div class="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2 text-[11px]">
          <div class="flex items-center justify-between">
            <span class="text-slate-400">Koordinat</span>
            <span class="font-mono-tech text-slate-200">${escapeHtml(camera.latitude)}, ${escapeHtml(camera.longitude)}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-slate-400 shrink-0">Sumber Stream</span>
            <span class="font-mono-tech text-slate-300 truncate max-w-[210px]" title="${escapeHtml(camera.stream_url)}">${escapeHtml(camera.stream_url || '-')}</span>
          </div>
        </div>

        ${
          hasSafeStream
            ? `
            <a href="${escapeHtml(camera.stream_url)}" target="_blank" rel="noopener noreferrer" class="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition">
              Buka Stream di Tab Baru
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            </a>
          `
            : ''
        }
      </div>
    `;

    const previewBox = $('camera-preview-box');
    if (camera.status !== 'online' || !hasSafeStream) {
      const reason =
        camera.status === 'maintenance'
          ? 'Kamera sedang dalam pemeliharaan (maintenance).'
          : camera.status === 'offline'
            ? 'Kamera sedang offline dan belum mengirim tayangan.'
            : 'URL stream kamera tidak tersedia.';
      renderCameraFallback(previewBox, camera, reason);
      return;
    }

    if (camera.stream_type === 'snapshot') {
      const img = document.createElement('img');
      img.src = camera.stream_url;
      img.alt = `Snapshot CCTV ${camera.name}`;
      img.className = 'w-full h-52 object-cover';
      img.onerror = () => renderCameraFallback(previewBox, camera, 'Gagal memuat gambar snapshot dari sumber stream.');
      previewBox.innerHTML = '';
      previewBox.appendChild(img);
    } else if (camera.stream_type === 'embed') {
      previewBox.innerHTML = `
        <iframe
          src="${escapeHtml(camera.stream_url)}"
          title="CCTV ${escapeHtml(camera.name)}"
          class="w-full h-52 border-0 bg-slate-950"
          loading="lazy"
          referrerpolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin"
        ></iframe>
        <p class="px-3 py-1.5 text-[10px] text-slate-400 border-t border-white/5 bg-black/40">
          Jika iframe kosong/gagal dimuat, sumber CCTV mungkin membatasi embed atau sedang tidak aktif.
        </p>
      `;
    } else if (camera.stream_type === 'hls') {
      const video = document.createElement('video');
      video.controls = true;
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.className = 'w-full h-52 bg-black object-cover';
      previewBox.innerHTML = '';
      previewBox.appendChild(video);

      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({ enableWorker: true });
        state.hlsInstance = hls;
        hls.loadSource(camera.stream_url);
        hls.attachMedia(video);
        hls.on(window.Hls.Events.ERROR, (_event, data) => {
          if (data?.fatal) {
            destroyHls();
            renderCameraFallback(previewBox, camera, 'Stream HLS (.m3u8) gagal dimuat atau sumber tidak dapat dijangkau.');
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = camera.stream_url;
        video.onerror = () => renderCameraFallback(previewBox, camera, 'Stream HLS tidak dapat diputar di browser ini.');
      } else {
        renderCameraFallback(previewBox, camera, 'Browser tidak mendukung pemutaran HLS.');
      }
    } else {
      renderCameraFallback(previewBox, camera, `Tipe stream "${camera.stream_type}" belum didukung.`);
    }
  }

  // ---- Auth UI & Actions ----
  function updateAuthUI() {
    if (state.user) {
      $('auth-guest-area').classList.add('hidden');
      $('auth-user-area').classList.remove('hidden');
      $('auth-user-area').classList.add('is-flex');
      $('auth-user-name').textContent = state.user.name || state.user.email || 'Pengguna';
      $('auth-user-role').textContent = state.user.role || 'warga';
    } else {
      $('auth-guest-area').classList.remove('hidden');
      $('auth-user-area').classList.add('hidden');
      $('auth-user-area').classList.remove('is-flex');
    }

    const hasModerationAccess = ['moderator', 'admin'].includes(state.user?.role);
    $('btn-open-moderation').classList.toggle('hidden', !hasModerationAccess);
    $('btn-open-moderation').classList.toggle('is-flex', hasModerationAccess);
    $('moderation-tab-audit').classList.toggle('hidden', state.user?.role !== 'admin');
    $('moderation-tab-cameras').classList.toggle('hidden', state.user?.role !== 'admin');

    if (!hasModerationAccess && !$('modal-moderation').classList.contains('hidden')) {
      closeModal('modal-moderation');
    }
  }

  function clearFormErrors(form) {
    form.querySelectorAll('[data-error-for]').forEach((el) => {
      el.textContent = '';
      el.classList.add('hidden');
    });
  }

  function showFormErrors(form, errors, prefix = '') {
    if (!errors) return;
    Object.entries(errors).forEach(([field, messages]) => {
      const target = form.querySelector(`[data-error-for="${prefix}${field}"]`) || form.querySelector(`[data-error-for="${field}"]`);
      if (target && Array.isArray(messages) && messages.length > 0) {
        target.textContent = messages[0];
        target.classList.remove('hidden');
      }
    });
  }

  function openAuthModal(tab = 'login') {
    switchAuthTab(tab);
    $('modal-auth').classList.remove('hidden');
    $('modal-auth').classList.add('is-flex');
  }

  function switchAuthTab(tab) {
    const isLogin = tab === 'login';
    $('form-login').classList.toggle('hidden', !isLogin);
    $('form-register').classList.toggle('hidden', isLogin);

    $('auth-tab-login').className = isLogin
      ? 'py-1.5 rounded-lg text-xs font-semibold bg-sky-500 text-white transition'
      : 'py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white transition';
    $('auth-tab-register').className = !isLogin
      ? 'py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-white transition'
      : 'py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white transition';
  }

  async function restoreSession() {
    if (!api.getToken()) {
      state.user = null;
      updateAuthUI();
      return;
    }

    try {
      const res = await api.me();
      if (res?.data) {
        state.user = res.data;
        api.setStoredUser(res.data);
      }
    } catch {
      state.user = null;
      api.clearSession();
    }
    updateAuthUI();
  }

  // ---- Modals & Events ----
  function openReportModal() {
    if (!state.user) {
      showToast('Masuk terlebih dahulu untuk mengirim laporan baru.', 'warning');
      openAuthModal('login');
      return;
    }
    if (state.regionId) {
      $('rep-region').value = state.regionId;
    }
    if (!$('rep-lat').value && !$('rep-lng').value) {
      const c = map.getCenter();
      $('rep-lat').value = c.lat.toFixed(6);
      $('rep-lng').value = c.lng.toFixed(6);
      updateDraftMarker(c.lat, c.lng);
    }
    $('modal-report').classList.remove('hidden');
    $('modal-report').classList.add('is-flex');
  }

  function closeModal(modalId) {
    $(modalId).classList.add('hidden');
    $(modalId).classList.remove('is-flex');
    if (modalId === 'modal-moderation') {
      $('modal-moderation').setAttribute('aria-hidden', 'true');
      const previousFocus = state.moderationPreviousFocus;
      state.moderationPreviousFocus = null;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && !previousFocus.closest('.hidden')) {
        previousFocus.focus();
      }
    }
    if (modalId === 'modal-report' && draftMarker && !state.isPickingLocation) {
      map.removeLayer(draftMarker);
      draftMarker = null;
    }
  }

  function applySidebarState() {
    const sb = $('sidebar');
    if (state.sidebarOpen) {
      sb.classList.remove('-translate-x-[120%]', 'opacity-0', 'pointer-events-none');
    } else {
      sb.classList.add('-translate-x-[120%]', 'opacity-0', 'pointer-events-none');
    }
  }

  function bindEvents() {
    api.setUnauthorizedHandler((msg) => {
      state.user = null;
      updateAuthUI();
      showToast(msg || 'Sesi kedaluwarsa. Silakan masuk kembali.', 'warning');
    });

    // Sidebar toggle
    $('btn-toggle-sidebar').addEventListener('click', () => {
      state.sidebarOpen = !state.sidebarOpen;
      applySidebarState();
    });

    // Sidebar tabs
    $('tab-reports').addEventListener('click', () => {
      state.activeTab = 'reports';
      $('panel-reports').classList.remove('hidden');
      $('panel-reports').classList.add('is-flex');
      $('panel-cameras').classList.add('hidden');
      $('panel-cameras').classList.remove('is-flex');
      $('tab-reports').className = 'sidebar-tab py-1.5 rounded-xl text-xs font-semibold transition bg-white/10 text-white';
      $('tab-cameras').className = 'sidebar-tab py-1.5 rounded-xl text-xs font-semibold transition text-slate-400 hover:text-white';
    });

    $('tab-cameras').addEventListener('click', () => {
      state.activeTab = 'cameras';
      $('panel-cameras').classList.remove('hidden');
      $('panel-cameras').classList.add('is-flex');
      $('panel-reports').classList.add('hidden');
      $('panel-reports').classList.remove('is-flex');
      $('tab-cameras').className = 'sidebar-tab py-1.5 rounded-xl text-xs font-semibold transition bg-white/10 text-white';
      $('tab-reports').className = 'sidebar-tab py-1.5 rounded-xl text-xs font-semibold transition text-slate-400 hover:text-white';
    });

    // Region filter buttons
    document.querySelectorAll('.region-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.regionId = btn.dataset.region || '';
        state.page = 1;

        document.querySelectorAll('.region-btn').forEach((b) => {
          const active = (b.dataset.region || '') === state.regionId;
          b.className = active
            ? 'region-btn px-3 py-1.5 rounded-xl text-xs font-semibold transition bg-sky-500 text-white shadow-sm shadow-sky-500/30'
            : 'region-btn px-3 py-1.5 rounded-xl text-xs font-semibold transition text-slate-300 hover:bg-white/10 hover:text-white';
        });

        const reg = state.regionId ? cfg.REGIONS[Number(state.regionId)] : null;
        if (reg) {
          map.flyTo(reg.center, reg.zoom, { duration: 0.8 });
        } else {
          map.flyTo(cfg.MAP_CENTER, cfg.MAP_ZOOM, { duration: 0.8 });
        }

        refreshAll();
      });
    });

    // Layer toggles
    $('toggle-layer-reports').addEventListener('click', () => {
      state.showReportsLayer = !state.showReportsLayer;
      $('toggle-layer-reports').className = state.showReportsLayer
        ? 'px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition bg-amber-500/15 text-amber-200 border border-amber-400/30'
        : 'px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition bg-white/5 text-slate-500 border border-white/10';
      renderReportMarkers();
    });

    $('toggle-layer-cameras').addEventListener('click', () => {
      state.showCamerasLayer = !state.showCamerasLayer;
      $('toggle-layer-cameras').className = state.showCamerasLayer
        ? 'px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition bg-sky-500/15 text-sky-200 border border-sky-400/30'
        : 'px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition bg-white/5 text-slate-500 border border-white/10';
      renderCameraMarkers();
    });

    // Refresh
    $('btn-refresh').addEventListener('click', () => {
      refreshAll();
      showToast('Data peta diperbarui.', 'info', 2200);
    });

    // Filters
    $('filter-search').addEventListener('input', (e) => {
      clearTimeout(state.searchDebounce);
      state.searchDebounce = setTimeout(() => {
        state.search = e.target.value.trim();
        state.page = 1;
        loadReports();
      }, 350);
    });

    $('filter-status').addEventListener('change', (e) => {
      state.status = e.target.value;
      state.page = 1;
      loadReports();
    });

    $('filter-severity').addEventListener('change', (e) => {
      state.severity = e.target.value;
      state.page = 1;
      loadReports();
    });

    $('filter-camera-status').addEventListener('change', (e) => {
      state.cameraStatus = e.target.value;
      loadCameras();
    });

    // Pagination
    $('btn-prev-page').addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        loadReports();
      }
    });

    $('btn-next-page').addEventListener('click', () => {
      if (state.page < state.lastPage) {
        state.page += 1;
        loadReports();
      }
    });

    // Drawer close
    $('btn-close-drawer').addEventListener('click', closeDrawer);

    // Modal triggers
    $('btn-open-login').addEventListener('click', () => openAuthModal('login'));
    $('btn-open-report-modal').addEventListener('click', openReportModal);
    $('btn-open-moderation').addEventListener('click', () => openModerationPanel());
    document.querySelectorAll('[data-moderation-tab]').forEach((button) => {
      button.addEventListener('click', () => setModerationTab(button.dataset.moderationTab));
    });
    $('modal-moderation').addEventListener('click', (event) => {
      if (event.target === $('modal-moderation')) closeModal('modal-moderation');
    });
    $('btn-export-reports-csv').addEventListener('click', exportModerationReportsCsv);
    $('btn-refresh-moderation-reports').addEventListener('click', loadModerationReports);
    $('moderation-reports-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-save-moderation-report]');
      if (button) saveModerationReport(button);
    });
    $('btn-moderation-reports-prev').addEventListener('click', () => {
      if (state.moderationPage > 1) {
        state.moderationPage -= 1;
        loadModerationReports();
      }
    });
    $('btn-moderation-reports-next').addEventListener('click', () => {
      if (state.moderationPage < state.moderationLastPage) {
        state.moderationPage += 1;
        loadModerationReports();
      }
    });
    $('btn-refresh-audit-logs').addEventListener('click', loadAuditLogs);
    $('btn-audit-logs-prev').addEventListener('click', () => {
      if (state.auditPage > 1) {
        state.auditPage -= 1;
        loadAuditLogs();
      }
    });
    $('btn-audit-logs-next').addEventListener('click', () => {
      if (state.auditPage < state.auditLastPage) {
        state.auditPage += 1;
        loadAuditLogs();
      }
    });
    $('btn-new-camera').addEventListener('click', () => openCameraForm());
    $('btn-cancel-camera-edit').addEventListener('click', resetCameraForm);
    $('btn-pick-camera-on-map').addEventListener('click', () => startPickLocation('camera'));
    $('btn-refresh-admin-cameras').addEventListener('click', loadAdminCameras);
    $('form-admin-camera').addEventListener('submit', saveAdminCamera);
    $('admin-cameras-list').addEventListener('click', (event) => {
      const editButton = event.target.closest('[data-edit-admin-camera]');
      if (editButton) {
        const camera = state.adminCameras.find((item) => Number(item.id) === Number(editButton.dataset.editAdminCamera));
        if (camera) openCameraForm(camera);
        return;
      }

      const deleteButton = event.target.closest('[data-delete-admin-camera]');
      if (deleteButton) {
        deleteAdminCamera(Number(deleteButton.dataset.deleteAdminCamera), deleteButton);
      }
    });
    $('auth-tab-login').addEventListener('click', () => switchAuthTab('login'));
    $('auth-tab-register').addEventListener('click', () => switchAuthTab('register'));

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    // Pick location
    $('btn-pick-on-map').addEventListener('click', startPickLocation);
    $('btn-cancel-pick').addEventListener('click', () => stopPickLocation(true));

    ['rep-lat', 'rep-lng'].forEach((id) => {
      $(id).addEventListener('change', () => {
        const lat = parseFloat($('rep-lat').value);
        const lng = parseFloat($('rep-lng').value);
        updateDraftMarker(lat, lng);
      });
    });

    // Photo preview & size guard
    $('rep-photo').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) {
        $('rep-photo-preview-wrap').classList.add('hidden');
        return;
      }
      if (file.size > cfg.MAX_PHOTO_SIZE_BYTES) {
        showToast('Ukuran foto maksimal 2 MB.', 'warning');
        e.target.value = '';
        $('rep-photo-preview-wrap').classList.add('hidden');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        $('rep-photo-preview').src = String(reader.result);
        $('rep-photo-preview-wrap').classList.remove('hidden');
      };
      reader.readAsDataURL(file);
    });

    $('btn-clear-photo').addEventListener('click', () => {
      $('rep-photo').value = '';
      $('rep-photo-preview').src = '';
      $('rep-photo-preview-wrap').classList.add('hidden');
    });

    // Login Submit
    $('form-login').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      clearFormErrors(form);

      const submitBtn = $('btn-submit-login');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memproses...';

      try {
        const res = await api.login({
          email: $('login-email').value.trim(),
          password: $('login-password').value,
        });

        const token = res?.data?.access_token;
        const user = res?.data?.user;
        if (token) api.setToken(token);
        if (user) {
          api.setStoredUser(user);
          state.user = user;
        }
        updateAuthUI();
        closeModal('modal-auth');
        form.reset();
        showToast(res?.message || 'Login berhasil.', 'success');
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 422) {
          showFormErrors(form, err.errors, 'login-');
        }
        handleApiError(err, 'Login gagal.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Masuk Sekarang';
      }
    });

    // Register Submit
    $('form-register').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      clearFormErrors(form);

      const submitBtn = $('btn-submit-register');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mendaftarkan...';

      const payload = {
        name: $('reg-name').value.trim(),
        email: $('reg-email').value.trim(),
        password: $('reg-password').value,
        password_confirmation: $('reg-password-confirm').value,
      };
      if ($('reg-region').value) {
        payload.region_id = Number($('reg-region').value);
      }

      try {
        const res = await api.register(payload);
        const token = res?.data?.access_token;
        const user = res?.data?.user;
        if (token) api.setToken(token);
        if (user) {
          api.setStoredUser(user);
          state.user = user;
        }
        updateAuthUI();
        closeModal('modal-auth');
        form.reset();
        showToast(res?.message || 'Registrasi berhasil.', 'success');
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 422) {
          showFormErrors(form, err.errors, 'reg-');
        }
        handleApiError(err, 'Registrasi gagal.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Daftar Akun Warga';
      }
    });

    // Logout
    $('btn-logout').addEventListener('click', async () => {
      try {
        await api.logout();
      } catch {
        // tetap bersihkan sesi lokal walau token sudah kedaluwarsa
      }
      api.clearSession();
      state.user = null;
      state.confirmedIds.clear();
      updateAuthUI();
      showToast('Anda telah keluar.', 'info');
    });

    // Create Report Submit (multipart/form-data)
    $('form-report').addEventListener('submit', async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      clearFormErrors(form);

      const submitBtn = $('btn-submit-report');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Mengirim...';

      const fd = new FormData();
      fd.append('title', $('rep-title').value.trim());
      fd.append('region_id', $('rep-region').value);
      fd.append('severity', $('rep-severity').value);
      fd.append('description', $('rep-description').value.trim());
      fd.append('latitude', $('rep-lat').value);
      fd.append('longitude', $('rep-lng').value);

      const address = $('rep-address').value.trim();
      if (address) fd.append('address_text', address);

      form.querySelectorAll('input[name="tag_ids[]"]:checked').forEach((chk) => {
        fd.append('tag_ids[]', chk.value);
      });

      const photoFile = $('rep-photo').files?.[0];
      if (photoFile) {
        fd.append('photo', photoFile);
      }

      try {
        const res = await api.createReport(fd);
        showToast(res?.message || 'Laporan berhasil dibuat.', 'success');
        form.reset();
        $('rep-photo-preview-wrap').classList.add('hidden');
        if (draftMarker) {
          map.removeLayer(draftMarker);
          draftMarker = null;
        }
        closeModal('modal-report');

        state.page = 1;
        await loadReports();
        if (res?.data?.id) {
          openReportDetail(res.data.id, true);
        }
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 422) {
          showFormErrors(form, err.errors);
        }
        handleApiError(err, 'Gagal mengirim laporan.');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim Laporan';
      }
    });

    // Escape key closes modal/pick-mode/drawer
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (state.isPickingLocation) {
        stopPickLocation(true);
      } else if (!$('modal-moderation').classList.contains('hidden')) {
        closeModal('modal-moderation');
      } else if (!$('modal-report').classList.contains('hidden')) {
        closeModal('modal-report');
      } else if (!$('modal-auth').classList.contains('hidden')) {
        closeModal('modal-auth');
      } else {
        closeDrawer();
      }
    });

    // Responsive sidebar auto-hide on narrow screens
    window.addEventListener('resize', () => {
      if (window.innerWidth < 768 && state.sidebarOpen) {
        state.sidebarOpen = false;
        applySidebarState();
      }
    });
  }

  // ---- Boot ----
  async function init() {
    initMap();
    applySidebarState();
    updateAuthUI();
    bindEvents();

    await Promise.all([restoreSession(), loadTags(), refreshAll()]);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
