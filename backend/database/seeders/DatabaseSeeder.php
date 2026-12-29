<?php

namespace Database\Seeders;

use App\Models\Region;
use App\Models\Tag;
use App\Models\User;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $malang = Region::query()->updateOrCreate(
            ['code' => 'malang_kota'],
            ['name' => 'Kota Malang'],
        );
        $batu = Region::query()->updateOrCreate(
            ['code' => 'kota_batu'],
            ['name' => 'Kota Batu'],
        );

        $this->call(CameraSeeder::class);

        foreach ([
            ['name' => 'Banjir', 'slug' => 'banjir'],
            ['name' => 'Macet', 'slug' => 'macet'],
            ['name' => 'PJU Mati', 'slug' => 'pju-mati'],
            ['name' => 'Pohon Tumbang', 'slug' => 'pohon-tumbang'],
            ['name' => 'Jalan Rusak', 'slug' => 'jalan-rusak'],
            ['name' => 'Parkir Liar', 'slug' => 'parkir-liar'],
        ] as $tag) {
            Tag::query()->updateOrCreate(
                ['slug' => $tag['slug']],
                ['name' => $tag['name']],
            );
        }

        $this->seedUser('Admin PantauJalur', 'admin@pantaujalur.test', 'admin', null);
        $this->seedUser('Moderator Malang', 'moderator.malang@pantaujalur.test', 'moderator', $malang->id);
        $this->seedUser('Moderator Batu', 'moderator.batu@pantaujalur.test', 'moderator', $batu->id);
        $this->seedUser('Warga Demo', 'warga@pantaujalur.test', 'warga', $malang->id);
    }

    private function seedUser(string $name, string $email, string $role, ?int $regionId): void
    {
        $user = User::query()->firstOrNew(['email' => $email]);
        $user->forceFill([
            'name' => $name,
            'role' => $role,
            'region_id' => $regionId,
            'password' => bcrypt('password'),
        ])->save();
    }
}
