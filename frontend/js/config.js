/**
 * Konfigurasi aplikasi PantauJalur Frontend.
 * Pastikan backend Laravel berjalan di http://127.0.0.1:8000
 * dan origin Live Server (http://127.0.0.1:5500) diizinkan di config/cors.php.
 */
window.APP_CONFIG = {
  API_BASE_URL: 'http://127.0.0.1:8000/api',
  MAP_CENTER: [-7.9666, 112.6326],
  MAP_ZOOM: 12,
  TILE_URL: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  TILE_ATTRIBUTION: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  REGIONS: {
    1: { id: 1, code: 'malang_kota', name: 'Kota Malang', center: [-7.9666, 112.6326], zoom: 13 },
    2: { id: 2, code: 'kota_batu', name: 'Kota Batu', center: [-7.8712, 112.5264], zoom: 13 },
  },
  STORAGE_KEYS: {
    TOKEN: 'pantaujalur_jwt_token',
    USER: 'pantaujalur_user',
  },
  MAX_PHOTO_SIZE_BYTES: 2 * 1024 * 1024, // 2 MB (sesuai rule max:2048 di StoreReportRequest)
};
