<?php

namespace Database\Seeders;

use App\Models\Camera;
use App\Models\Region;
use Illuminate\Database\Seeder;

class CameraSeeder extends Seeder
{
    public function run(): void
    {
        $regions = [
            'malang_kota' => [
                [
                    'name' => 'Simpang Balapan',
                    'location_hint' => 'Jalan Besar Ijen',
                    'latitude' => -7.970675,
                    'longitude' => 112.623582,
                    'stream_url' => 'https://cctv.example.test/malang/simpang-balapan.m3u8',
                    'stream_type' => 'hls',
                    'status' => 'online',
                ],
                [
                    'name' => 'Alun-Alun Tugu',
                    'location_hint' => 'Jalan Tugu',
                    'latitude' => -7.978684,
                    'longitude' => 112.634812,
                    'stream_url' => 'https://cctv.example.test/malang/alun-tugu/embed',
                    'stream_type' => 'embed',
                    'status' => 'maintenance',
                ],
                [
                    'name' => 'Simpang Soekarno-Hatta',
                    'location_hint' => 'Jalan Soekarno-Hatta',
                    'latitude' => -7.943260,
                    'longitude' => 112.614708,
                    'stream_url' => 'https://cctv.example.test/malang/suhat.jpg',
                    'stream_type' => 'snapshot',
                    'status' => 'offline',
                ],
            ],
            'kota_batu' => [
                [
                    'name' => 'Alun-Alun Kota Batu',
                    'location_hint' => 'Jalan Diponegoro',
                    'latitude' => -7.871168,
                    'longitude' => 112.526438,
                    'stream_url' => 'https://cctv.example.test/batu/alun-alun.m3u8',
                    'stream_type' => 'hls',
                    'status' => 'online',
                ],
                [
                    'name' => 'Simpang Selecta',
                    'location_hint' => 'Jalan Raya Selecta',
                    'latitude' => -7.827945,
                    'longitude' => 112.526196,
                    'stream_url' => 'https://cctv.example.test/batu/selecta/embed',
                    'stream_type' => 'embed',
                    'status' => 'online',
                ],
                [
                    'name' => 'Simpang Junrejo',
                    'location_hint' => 'Jalan Ir. Soekarno',
                    'latitude' => -7.907276,
                    'longitude' => 112.563208,
                    'stream_url' => 'https://cctv.example.test/batu/junrejo.jpg',
                    'stream_type' => 'snapshot',
                    'status' => 'offline',
                ],
            ],
        ];

        foreach ($regions as $regionCode => $cameras) {
            $region = Region::query()->where('code', $regionCode)->firstOrFail();

            foreach ($cameras as $attributes) {
                $streamType = $attributes['stream_type'];

                Camera::query()->updateOrCreate(
                    [
                        'region_id' => $region->id,
                        'name' => $attributes['name'],
                    ],
                    array_merge($attributes, [
                        'region_id' => $region->id,
                        'source_type' => $streamType === 'embed' ? 'iframe' : $streamType,
                        'is_active' => $attributes['status'] === 'online',
                    ]),
                );
            }
        }
    }
}
