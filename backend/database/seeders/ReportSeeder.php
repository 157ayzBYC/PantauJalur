<?php

namespace Database\Seeders;

use App\Models\Region;
use App\Models\Report;
use App\Models\Tag;
use App\Models\User;
use Illuminate\Database\Seeder;

class ReportSeeder extends Seeder
{
    public function run(): void
    {
        $reporter = User::query()->where('email', 'warga@pantaujalur.test')->firstOrFail();

        $regions = Region::query()
            ->whereIn('code', ['malang_kota', 'kota_batu'])
            ->pluck('id', 'code');

        $malangId = $regions->get('malang_kota');
        $batuId = $regions->get('kota_batu');

        if (! $malangId || ! $batuId) {
            throw new \RuntimeException('Region malang_kota atau kota_batu belum tersedia. Jalankan DatabaseSeeder terlebih dahulu.');
        }

        $tagIdsBySlug = Tag::query()->pluck('id', 'slug');

        $reports = [
            // Kota Malang (7 laporan)
            [
                'region_id' => $malangId,
                'title' => 'Genangan banjir di Jl. Soekarno-Hatta dekat Taman Krida',
                'description' => 'Air setinggi 25-35 cm menggenangi lajur kiri arah Universitas Brawijaya setelah hujan deras. Pengendara motor diimbau mengambil lajur kanan atau jalur alternatif.',
                'address_text' => 'Jl. Soekarno-Hatta No. 9, Lowokwaru, Kota Malang',
                'latitude' => -7.94381200,
                'longitude' => 112.61524000,
                'severity' => 'berat',
                'status' => 'verified',
                'confirm_count' => 8,
                'resolved_vote_count' => 1,
                'expires_at' => now()->addHours(10),
                'tags' => ['banjir', 'macet'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Lampu PJU padam sepanjang koridor Jl. Besar Ijen',
                'description' => 'Beberapa titik lampu penerangan jalan di sisi timur Jl. Besar Ijen menuju Simpang Balapan mati sejak semalam, membuat jalur cukup gelap bagi pesepeda motor.',
                'address_text' => 'Jl. Besar Ijen, Klojen, Kota Malang',
                'latitude' => -7.97214500,
                'longitude' => 112.62431000,
                'severity' => 'sedang',
                'status' => 'pending',
                'confirm_count' => 3,
                'resolved_vote_count' => 0,
                'expires_at' => now()->addHours(24),
                'tags' => ['pju-mati'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Lubang jalan cukup dalam di Jl. Veteran depan Gerbang UB',
                'description' => 'Terdapat lubang selebar sekitar 50 cm di lajur tengah arah barat. Sudah ada ranting sebagai penanda sementara, namun tetap membahayakan saat malam.',
                'address_text' => 'Jl. Veteran, Ketawanggede, Lowokwaru, Kota Malang',
                'latitude' => -7.95248000,
                'longitude' => 112.61376000,
                'severity' => 'sedang',
                'status' => 'verified',
                'confirm_count' => 5,
                'resolved_vote_count' => 0,
                'expires_at' => now()->addHours(36),
                'tags' => ['jalan-rusak'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Parkir liar memakan satu lajur di dekat Pasar Besar',
                'description' => 'Antrean mobil dan angkutan parkir ganda di sisi utara Pasar Besar sehingga arus lalu lintas tersendat hingga persimpangan Jl. Gatot Subroto.',
                'address_text' => 'Jl. Pasar Besar, Sukoharjo, Klojen, Kota Malang',
                'latitude' => -7.98412000,
                'longitude' => 112.63654000,
                'severity' => 'ringan',
                'status' => 'pending',
                'confirm_count' => 2,
                'resolved_vote_count' => 0,
                'expires_at' => now()->addHours(8),
                'tags' => ['parkir-liar', 'macet'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Pohon tumbang menutup separuh Jl. Bandung',
                'description' => 'Dahan besar pohon peneduh tumbang akibat angin kencang dan sempat menghalangi lajur menuju Jl. Jakarta. Petugas sudah mulai melakukan evakuasi.',
                'address_text' => 'Jl. Bandung, Penanggungan, Klojen, Kota Malang',
                'latitude' => -7.96391000,
                'longitude' => 112.62195000,
                'severity' => 'berat',
                'status' => 'resolved',
                'confirm_count' => 11,
                'resolved_vote_count' => 6,
                'expires_at' => now()->subHours(2),
                'tags' => ['pohon-tumbang', 'macet'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Kemacetan padat di Simpang Alun-Alun Tugu',
                'description' => 'Kepadatan arus kendaraan dari arah Stasiun Kotabaru menuju Jl. Tugu pada jam pulang kerja. Lampu merah di simpang terpantau normal.',
                'address_text' => 'Jl. Tugu, Kiduldalem, Klojen, Kota Malang',
                'latitude' => -7.97794000,
                'longitude' => 112.63389000,
                'severity' => 'ringan',
                'status' => 'expired',
                'confirm_count' => 4,
                'resolved_vote_count' => 2,
                'expires_at' => now()->subHours(12),
                'tags' => ['macet'],
            ],
            [
                'region_id' => $malangId,
                'title' => 'Laporan dugaan genangan di Jl. Galunggung',
                'description' => 'Dilaporkan ada genangan tipis setelah hujan rintik, namun setelah dicek ulang permukaan aspal sudah kering dan arus lancar.',
                'address_text' => 'Jl. Galunggung, Gadingkasri, Klojen, Kota Malang',
                'latitude' => -7.96752000,
                'longitude' => 112.61598000,
                'severity' => 'ringan',
                'status' => 'rejected',
                'confirm_count' => 0,
                'resolved_vote_count' => 0,
                'expires_at' => now()->subHours(6),
                'tags' => ['banjir'],
            ],

            // Kota Batu (5 laporan)
            [
                'region_id' => $batuId,
                'title' => 'Kemacetan akhir pekan sekitar Alun-Alun Kota Batu',
                'description' => 'Volume kendaraan wisata meningkat tajam di sekitar Alun-Alun Kota Batu dan Jl. Diponegoro. Disarankan gunakan jalur lingkar barat.',
                'address_text' => 'Jl. Diponegoro, Sisir, Kota Batu',
                'latitude' => -7.87165000,
                'longitude' => 112.52692000,
                'severity' => 'berat',
                'status' => 'verified',
                'confirm_count' => 9,
                'resolved_vote_count' => 1,
                'expires_at' => now()->addHours(6),
                'tags' => ['macet', 'parkir-liar'],
            ],
            [
                'region_id' => $batuId,
                'title' => 'Aspal retak dan bergelombang di tanjakan Jl. Raya Selecta',
                'description' => 'Permukaan aspal mulai terkelupas di tikungan menuju wisata Selecta sehingga licin saat turun hujan atau berkabut.',
                'address_text' => 'Jl. Raya Selecta, Tulungrejo, Bumiaji, Kota Batu',
                'latitude' => -7.82864000,
                'longitude' => 112.52581000,
                'severity' => 'sedang',
                'status' => 'pending',
                'confirm_count' => 4,
                'resolved_vote_count' => 0,
                'expires_at' => now()->addHours(48),
                'tags' => ['jalan-rusak'],
            ],
            [
                'region_id' => $batuId,
                'title' => 'PJU mati di jalur menurun Simpang Junrejo',
                'description' => 'Tiga tiang lampu penerangan di dekat tikungan Jl. Ir. Soekarno padam sehingga jarak pandang malam hari berkurang.',
                'address_text' => 'Jl. Ir. Soekarno, Junrejo, Kota Batu',
                'latitude' => -7.90684000,
                'longitude' => 112.56241000,
                'severity' => 'sedang',
                'status' => 'resolved',
                'confirm_count' => 6,
                'resolved_vote_count' => 4,
                'expires_at' => now()->subHours(4),
                'tags' => ['pju-mati'],
            ],
            [
                'region_id' => $batuId,
                'title' => 'Ranting pohon tumbang di bahu Jl. Panglima Sudirman',
                'description' => 'Ranting pohon sempat jatuh ke bahu jalan usai angin kencang sore hari, namun tidak mengganggu arus utama dan sudah dibersihkan warga.',
                'address_text' => 'Jl. Panglima Sudirman, Pesanggrahan, Kota Batu',
                'latitude' => -7.86892000,
                'longitude' => 112.51734000,
                'severity' => 'berat',
                'status' => 'expired',
                'confirm_count' => 3,
                'resolved_vote_count' => 2,
                'expires_at' => now()->subHours(18),
                'tags' => ['pohon-tumbang'],
            ],
            [
                'region_id' => $batuId,
                'title' => 'Laporan parkir liar di Jl. Brantas dekat persimpangan',
                'description' => 'Laporan kendaraan parkir di bahu jalan pada jam sibuk; hasil pemantauan lapangan menunjukkan kendaraan hanya berhenti sebentar menurunkan penumpang.',
                'address_text' => 'Jl. Brantas, Sisir, Kota Batu',
                'latitude' => -7.87643000,
                'longitude' => 112.53312000,
                'severity' => 'ringan',
                'status' => 'rejected',
                'confirm_count' => 1,
                'resolved_vote_count' => 0,
                'expires_at' => now()->subHours(8),
                'tags' => ['parkir-liar'],
            ],
        ];

        foreach ($reports as $data) {
            $tagSlugs = $data['tags'];
            unset($data['tags']);

            $report = Report::query()->firstOrCreate(
                [
                    'user_id' => $reporter->id,
                    'region_id' => $data['region_id'],
                    'title' => $data['title'],
                ],
                $data,
            );

            $tagIds = collect($tagSlugs)
                ->map(fn (string $slug) => $tagIdsBySlug->get($slug))
                ->filter()
                ->values()
                ->all();

            if ($tagIds !== []) {
                $report->tags()->syncWithoutDetaching($tagIds);
            }
        }
    }
}
