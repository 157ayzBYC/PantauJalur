/**
 * Konfigurasi aplikasi PantauJalur Frontend.
 * Pastikan backend Laravel berjalan di http://127.0.0.1:8000
 * dan origin Live Server (http://127.0.0.1:5500) diizinkan di config/cors.php.
 */
window.APP_CONFIG = {
  API_BASE_URL: 'http://127.0.0.1:8000/api',
  MAP_CENTER: [-7.9666, 112.6326],
  MAP_ZOOM: 12,
  DEFAULT_BASEMAP: 'dark',
  BASEMAPS: {
    dark: {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      maxNativeZoom: 19,
      subdomains: 'abc',
      darkMode: true,
    },
    standard: {
      url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      maxNativeZoom: 19,
      subdomains: 'abc',
      darkMode: false,
    },
    satellite: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      maxNativeZoom: 19,
      darkMode: false,
    },
    topographic: {
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, <a href="https://opentopomap.org/" target="_blank" rel="noopener">SRTM</a> | Map style: &copy; <a href="https://opentopomap.org/" target="_blank" rel="noopener">OpenTopoMap</a> (CC-BY-SA)',
      maxNativeZoom: 17,
      subdomains: 'abc',
      darkMode: false,
    },
  },
  REGIONS: {
    1: { id: 1, code: 'malang_kota', name: 'Kota Malang', center: [-7.9666, 112.6326], zoom: 13 },
    2: { id: 2, code: 'kota_batu', name: 'Kota Batu', center: [-7.8712, 112.5264], zoom: 13 },
  },
  STORAGE_KEYS: {
    TOKEN: 'pantaujalur_jwt_token',
    USER: 'pantaujalur_user',
    BASEMAP: 'pantaujalur_basemap',
  },
  MAX_PHOTO_SIZE_BYTES: 2 * 1024 * 1024, // 2 MB (sesuai rule max:2048 di StoreReportRequest)
};
