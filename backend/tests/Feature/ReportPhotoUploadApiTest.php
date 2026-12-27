<?php

namespace Tests\Feature;

use App\Models\Region;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ReportPhotoUploadApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_report_can_be_created_with_a_public_photo(): void
    {
        Storage::fake('public');
        $region = $this->createRegion();
        $user = $this->createUser('reporter@example.test');
        $token = auth('api')->login($user);

        $response = $this->withToken($token)->post('/api/reports', [
            ...$this->reportPayload($region),
            'photo' => UploadedFile::fake()->image('evidence.jpg'),
        ], ['Accept' => 'application/json']);

        $response
            ->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.user_id', $user->id);

        $photoPath = $response->json('data.photo_path');
        $this->assertStringStartsWith('reports/', $photoPath);
        $this->assertSame(Storage::disk('public')->url($photoPath), $response->json('data.photo_url'));
        Storage::disk('public')->assertExists($photoPath);
        $this->assertDatabaseHas('reports', [
            'id' => $response->json('data.id'),
            'photo_path' => $photoPath,
        ]);
    }

    public function test_non_image_and_oversized_photos_are_rejected(): void
    {
        Storage::fake('public');
        $region = $this->createRegion();
        $token = auth('api')->login($this->createUser('reporter@example.test'));

        $this->withToken($token)->post('/api/reports', [
            ...$this->reportPayload($region),
            'photo' => UploadedFile::fake()->create('document.txt', 100, 'text/plain'),
        ], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonStructure(['errors' => ['photo']]);

        $this->withToken($token)->post('/api/reports', [
            ...$this->reportPayload($region),
            'photo' => UploadedFile::fake()->image('large.jpg')->size(2049),
        ], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonStructure(['errors' => ['photo']]);

        $this->assertDatabaseCount('reports', 0);
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_report_can_be_created_without_a_photo(): void
    {
        Storage::fake('public');
        $region = $this->createRegion();
        $token = auth('api')->login($this->createUser('reporter@example.test'));

        $response = $this->withToken($token)->postJson('/api/reports', $this->reportPayload($region));

        $response
            ->assertCreated()
            ->assertJsonPath('data.photo_path', null)
            ->assertJsonPath('data.photo_url', null);
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_deleting_a_report_removes_its_photo_from_storage(): void
    {
        Storage::fake('public');
        $region = $this->createRegion();
        $user = $this->createUser('reporter@example.test');
        $token = auth('api')->login($user);

        $response = $this->withToken($token)->post('/api/reports', [
            ...$this->reportPayload($region),
            'photo' => UploadedFile::fake()->image('evidence.png'),
        ], ['Accept' => 'application/json']);
        $response->assertCreated();
        $photoPath = $response->json('data.photo_path');
        Storage::disk('public')->assertExists($photoPath);

        $this->withToken($token)
            ->deleteJson('/api/reports/'.$response->json('data.id'))
            ->assertOk();

        Storage::disk('public')->assertMissing($photoPath);
        $this->assertDatabaseMissing('reports', ['id' => $response->json('data.id')]);
    }

    private function createRegion(): Region
    {
        return Region::query()->create([
            'code' => 'TEST',
            'name' => 'Wilayah Uji',
        ]);
    }

    private function createUser(string $email): User
    {
        $user = new User([
            'name' => 'User Test',
            'email' => $email,
            'password' => 'password123',
        ]);
        $user->save();

        return $user;
    }

    private function reportPayload(Region $region): array
    {
        return [
            'title' => 'Kondisi jalan',
            'description' => 'Laporan pengujian.',
            'address_text' => 'Alamat uji',
            'region_id' => $region->id,
            'latitude' => -6.2,
            'longitude' => 106.8,
            'severity' => 'sedang',
        ];
    }
}
