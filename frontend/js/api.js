/**
 * Client HTTP untuk PantauJalur Laravel API.
 * Menyesuaikan struktur JSON { success, message, data, errors? }.
 */
(function () {
  const cfg = window.APP_CONFIG;

  class ApiError extends Error {
    constructor(message, { status = 0, errors = null, data = null, isNetworkError = false } = {}) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.errors = errors;
      this.data = data;
      this.isNetworkError = isNetworkError;
    }
  }

  let onUnauthorizedHandler = null;

  function setUnauthorizedHandler(fn) {
    onUnauthorizedHandler = typeof fn === 'function' ? fn : null;
  }

  function getToken() {
    try {
      return localStorage.getItem(cfg.STORAGE_KEYS.TOKEN) || '';
    } catch {
      return '';
    }
  }

  function setToken(token) {
    try {
      if (token) {
        localStorage.setItem(cfg.STORAGE_KEYS.TOKEN, token);
      } else {
        localStorage.removeItem(cfg.STORAGE_KEYS.TOKEN);
      }
    } catch {
      // ignore storage errors
    }
  }

  function getStoredUser() {
    try {
      const raw = localStorage.getItem(cfg.STORAGE_KEYS.USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setStoredUser(user) {
    try {
      if (user) {
        localStorage.setItem(cfg.STORAGE_KEYS.USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(cfg.STORAGE_KEYS.USER);
      }
    } catch {
      // ignore storage errors
    }
  }

  function clearSession() {
    setToken('');
    setStoredUser(null);
  }

  function buildQuery(params = {}) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        search.append(key, String(value));
      }
    });
    const qs = search.toString();
    return qs ? `?${qs}` : '';
  }

  async function request(path, options = {}) {
    const {
      method = 'GET',
      body = null,
      auth = true,
      skipUnauthorizedCallback = false,
      query = null,
    } = options;

    const url = `${cfg.API_BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}${query ? buildQuery(query) : ''}`;
    const headers = {
      Accept: 'application/json',
    };

    const token = getToken();
    if (auth && token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const fetchOptions = { method, headers };

    if (body instanceof FormData) {
      fetchOptions.body = body;
    } else if (body !== null && body !== undefined) {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(url, fetchOptions);
    } catch {
      throw new ApiError(
        'Tidak dapat terhubung ke server API. Pastikan backend aktif di http://127.0.0.1:8000 dan CORS mengizinkan origin ini.',
        { status: 0, isNetworkError: true }
      );
    }

    let payload = null;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      const defaultMessages = {
        401: 'Sesi Anda telah berakhir atau belum login. Silakan masuk terlebih dahulu.',
        403: 'Anda tidak memiliki izin untuk melakukan tindakan ini.',
        404: 'Data yang diminta tidak ditemukan.',
        409: 'Tindakan ini sudah pernah dilakukan sebelumnya.',
        422: 'Data yang dikirim tidak valid. Periksa kembali isian formulir.',
        429: 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.',
        500: 'Terjadi kesalahan pada server backend.',
      };

      const message = (payload && payload.message) || defaultMessages[response.status] || `Permintaan gagal (HTTP ${response.status}).`;

      if (response.status === 401 && !skipUnauthorizedCallback && token) {
        clearSession();
        if (onUnauthorizedHandler) {
          onUnauthorizedHandler(message);
        }
      }

      throw new ApiError(message, {
        status: response.status,
        errors: (payload && payload.errors) || null,
        data: payload,
      });
    }

    return payload;
  }

  async function downloadFile(path, options = {}) {
    const {
      query = null,
      accept = 'text/csv, application/json',
      fallbackFilename = 'laporan-pantaujalur.csv',
    } = options;

    const url = `${cfg.API_BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}${query ? buildQuery(query) : ''}`;
    const headers = { Accept: accept };
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(url, { method: 'GET', headers });
    } catch {
      throw new ApiError(
        'Tidak dapat terhubung ke server API. Pastikan backend aktif di http://127.0.0.1:8000 dan CORS mengizinkan origin ini.',
        { status: 0, isNetworkError: true }
      );
    }

    if (!response.ok) {
      let payload = null;
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }
      }

      const defaultMessages = {
        401: 'Sesi Anda telah berakhir atau belum login. Silakan masuk terlebih dahulu.',
        403: 'Anda tidak memiliki izin untuk mengekspor laporan.',
        500: 'Terjadi kesalahan pada server backend.',
      };
      const message = (payload && payload.message) || defaultMessages[response.status] || `Gagal mengunduh file (HTTP ${response.status}).`;

      if (response.status === 401 && token) {
        clearSession();
        if (onUnauthorizedHandler) {
          onUnauthorizedHandler(message);
        }
      }

      throw new ApiError(message, {
        status: response.status,
        errors: (payload && payload.errors) || null,
        data: payload,
      });
    }

    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const filename = match && match[1] ? decodeURIComponent(match[1].trim()) : fallbackFilename;
    const blob = await response.blob();

    return { blob, filename };
  }

  window.PantauApi = {
    ApiError,
    setUnauthorizedHandler,
    getToken,
    setToken,
    getStoredUser,
    setStoredUser,
    clearSession,

    // Auth
    login(credentials) {
      return request('/auth/login', {
        method: 'POST',
        body: credentials,
        auth: false,
        skipUnauthorizedCallback: true,
      });
    },
    register(data) {
      return request('/auth/register', {
        method: 'POST',
        body: data,
        auth: false,
        skipUnauthorizedCallback: true,
      });
    },
    me() {
      return request('/auth/me', { method: 'GET' });
    },
    logout() {
      return request('/auth/logout', { method: 'POST', skipUnauthorizedCallback: true });
    },

    // Public catalogs
    getTags() {
      return request('/tags', { method: 'GET', auth: false });
    },
    getCameras(params = {}) {
      return request('/cameras', { method: 'GET', auth: false, query: params });
    },
    getCamera(id) {
      return request(`/cameras/${id}`, { method: 'GET', auth: false });
    },
    createCamera(data) {
      return request('/cameras', { method: 'POST', body: data });
    },
    updateCamera(id, data) {
      return request(`/cameras/${id}`, { method: 'PATCH', body: data });
    },
    deleteCamera(id) {
      return request(`/cameras/${id}`, { method: 'DELETE' });
    },

    // Reports
    getReports(params = {}) {
      return request('/reports', { method: 'GET', auth: false, query: params });
    },
    getReport(id) {
      return request(`/reports/${id}`, { method: 'GET', auth: false });
    },
    createReport(formData) {
      return request('/reports', { method: 'POST', body: formData });
    },
    deleteReport(id) {
      return request(`/reports/${id}`, { method: 'DELETE' });
    },
    confirmReport(id) {
      return request(`/reports/${id}/confirm`, { method: 'POST' });
    },

    // Moderation & administration
    getModerationReports(params = {}) {
      return request('/moderation/reports', { method: 'GET', query: params });
    },
    exportReportsCsv(params = {}) {
      return downloadFile('/admin/reports/export', { query: params });
    },
    updateModerationReportStatus(id, data) {
      return request(`/moderation/reports/${id}/status`, { method: 'PATCH', body: data });
    },
    getAuditLogs(params = {}) {
      return request('/moderation/audit-logs', { method: 'GET', query: params });
    },
  };
})();
