<?php

namespace Tests\Feature;

use App\Models\Camera;
use App\Models\Region;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CameraApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_listing_can_filter_by_region_and_status(): void
    {
        $malang = $this->createRegion('malang');
        $batu = $this->createRegion('batu');
        $onlineCamera = $this->createCamera($malang, ['status' => 'online']);
        $this->createCamera($malang, ['status' => 'offline', 'name' => 'Kamera Offline']);
        $this->createCamera($batu, ['status' => 'online', 'name' => 'Kamera Batu']);

        $this->getJson('/api/cameras')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonCount(3, 'data');

        $this->getJson('/api/cameras?region_id='.$malang->id.'&status=online')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $onlineCamera->id)
            ->assertJsonPath('data.0.region.id', $malang->id)
            ->assertJsonPath('data.0.stream_type', 'hls');
    }

    public function test_public_detail_returns_camera_and_unknown_camera_is_not_found(): void
    {
        $camera = $this->createCamera($this->createRegion('malang'));

        $this->getJson('/api/cameras/'.$camera->id)
            ->assertOk()
            ->assertJsonPath('data.id', $camera->id)
            ->assertJsonPath('data.status', 'online');

        $this->getJson('/api/cameras/999')
            ->assertNotFound()
            ->assertJsonPath('success', false);
    }

    public function test_camera_mutations_require_authentication_and_admin_role(): void
    {
        $camera = $this->createCamera($this->createRegion('malang'));

        $this->postJson('/api/cameras', [])
            ->assertUnauthorized();
        $this->patchJson('/api/cameras/'.$camera->id, [])
            ->assertUnauthorized();
        $this->deleteJson('/api/cameras/'.$camera->id)
            ->assertUnauthorized();

        $token = auth('api')->login($this->createUser('warga@example.test', User::ROLE_WARGA));

        $this->withToken($token)->postJson('/api/cameras', [])
            ->assertForbidden();
        $this->withToken($token)->patchJson('/api/cameras/'.$camera->id, [])
            ->assertForbidden();
        $this->withToken($token)->deleteJson('/api/cameras/'.$camera->id)
            ->assertForbidden();
    }

    public function test_admin_can_create_update_and_delete_camera(): void
    {
        $region = $this->createRegion('malang');
        $adminToken = auth('api')->login($this->createUser('admin@example.test', User::ROLE_ADMIN));
        $attributes = [
            'region_id' => $region->id,
            'name' => 'Simpang Uji',
            'location_hint' => 'Jalan Pengujian',
            'latitude' => -7.970675,
            'longitude' => 112.623582,
            'stream_url' => 'https://cctv.example.test/test/embed',
            'stream_type' => 'embed',
            'status' => 'online',
        ];

        $created = $this->withToken($adminToken)
            ->postJson('/api/cameras', $attributes)
            ->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.stream_type', 'embed')
            ->assertJsonPath('data.status', 'online');

        $cameraId = $created->json('data.id');
        $this->assertDatabaseHas('cameras', [
            'id' => $cameraId,
            'source_type' => 'iframe',
            'is_active' => true,
        ]);

        $this->withToken($adminToken)
            ->patchJson('/api/cameras/'.$cameraId, [
                'stream_type' => 'snapshot',
                'status' => 'maintenance',
            ])
            ->assertOk()
            ->assertJsonPath('data.stream_type', 'snapshot')
            ->assertJsonPath('data.status', 'maintenance');

        $this->assertDatabaseHas('cameras', [
            'id' => $cameraId,
            'source_type' => 'snapshot',
            'is_active' => false,
        ]);

        $this->withToken($adminToken)
            ->deleteJson('/api/cameras/'.$cameraId)
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseMissing('cameras', ['id' => $cameraId]);
    }

    public function test_admin_camera_validation_rejects_invalid_values(): void
    {
        $token = auth('api')->login($this->createUser('admin@example.test', User::ROLE_ADMIN));

        $this->withToken($token)
            ->postJson('/api/cameras', [
                'region_id' => 999,
                'name' => 'Kamera invalid',
                'location_hint' => 'Lokasi',
                'latitude' => 100,
                'longitude' => 200,
                'stream_url' => 'bukan-url',
                'stream_type' => 'iframe',
                'status' => 'unknown',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['errors' => ['region_id', 'latitude', 'longitude', 'stream_url', 'stream_type', 'status']]);
    }

    private function createRegion(string $code): Region
    {
        return Region::query()->create([
            'code' => $code,
            'name' => ucfirst($code),
        ]);
    }

    private function createUser(string $email, string $role): User
    {
        $user = new User([
            'name' => 'User Test',
            'email' => $email,
            'password' => 'password123',
        ]);
        $user->forceFill(['role' => $role])->save();

        return $user;
    }

    private function createCamera(Region $region, array $overrides = []): Camera
    {
        $attributes = array_merge([
            'region_id' => $region->id,
            'name' => 'Kamera Test',
            'location_hint' => 'Lokasi test',
            'latitude' => -7.970675,
            'longitude' => 112.623582,
            'stream_url' => 'https://cctv.example.test/test.m3u8',
            'stream_type' => 'hls',
            'status' => 'online',
        ], $overrides);
        $attributes['source_type'] = $attributes['stream_type'] === 'embed' ? 'iframe' : $attributes['stream_type'];
        $attributes['is_active'] = $attributes['status'] === 'online';

        return Camera::query()->create($attributes);
    }
}
