<?php

namespace Tests\Feature;

use App\Models\Region;
use App\Models\Report;
use App\Models\Tag;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReportApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_endpoints_list_tags_and_filter_paginated_reports(): void
    {
        $region = $this->createRegion();
        $tag = Tag::query()->create(['name' => 'Banjir', 'slug' => 'banjir']);
        $report = $this->createReport($region, $this->createUser('reporter@example.test'), [
            'title' => 'Jalan banjir',
            'severity' => 'berat',
        ]);
        $report->tags()->attach($tag);

        $this->getJson('/api/tags')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.0.slug', 'banjir');

        $this->getJson('/api/reports?region_id='.$region->id.'&status=pending&severity=berat&tag=banjir&search=Jalan')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.per_page', 15)
            ->assertJsonPath('data.data.0.id', $report->id)
            ->assertJsonPath('data.data.0.user.name', 'User Test')
            ->assertJsonPath('data.data.0.region.code', $region->code)
            ->assertJsonPath('data.data.0.tags.0.slug', 'banjir');
    }

    public function test_report_detail_includes_relationships_and_vote_count(): void
    {
        $region = $this->createRegion();
        $reporter = $this->createUser('reporter@example.test');
        $report = $this->createReport($region, $reporter);
        $report->confirmations()->create([
            'user_id' => $this->createUser('voter@example.test')->id,
            'vote_type' => 'still_active',
        ]);

        $this->getJson('/api/reports/'.$report->id)
            ->assertOk()
            ->assertJsonPath('data.votes_count', 1)
            ->assertJsonPath('data.user.id', $reporter->id)
            ->assertJsonPath('data.region.id', $region->id)
            ->assertJsonPath('data.tags', []);
    }

    public function test_authenticated_report_creation_ignores_client_owned_fields(): void
    {
        $region = $this->createRegion();
        $user = $this->createUser('reporter@example.test');
        $otherUser = $this->createUser('forged@example.test');
        $tag = Tag::query()->create(['name' => 'Longsor', 'slug' => 'longsor']);
        $token = auth('api')->login($user);

        $response = $this->withToken($token)->postJson('/api/reports', [
            'title' => 'Tanah longsor',
            'description' => 'Material menutup jalan.',
            'region_id' => $region->id,
            'latitude' => -6.2,
            'longitude' => 106.8,
            'severity' => 'berat',
            'tag_ids' => [$tag->id],
            'user_id' => $otherUser->id,
            'status' => 'verified',
        ]);

        $response
            ->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.user_id', $user->id)
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.tags.0.id', $tag->id);

        $this->assertDatabaseHas('reports', [
            'id' => $response->json('data.id'),
            'user_id' => $user->id,
            'status' => 'pending',
        ]);
    }

    public function test_vote_is_recorded_once_and_duplicate_returns_conflict(): void
    {
        $report = $this->createReport($this->createRegion(), $this->createUser('reporter@example.test'));
        $token = auth('api')->login($this->createUser('voter@example.test'));

        $this->withToken($token)
            ->postJson('/api/reports/'.$report->id.'/vote')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.votes_count', 1);

        $this->withToken($token)
            ->postJson('/api/reports/'.$report->id.'/vote')
            ->assertStatus(409)
            ->assertJsonPath('success', false);

        $this->assertDatabaseCount('report_confirmations', 1);
        $this->assertDatabaseHas('reports', [
            'id' => $report->id,
            'confirm_count' => 1,
        ]);
    }

    public function test_only_owner_or_moderator_or_admin_can_delete_report(): void
    {
        $report = $this->createReport($this->createRegion(), $this->createUser('owner@example.test'));
        $otherUserToken = auth('api')->login($this->createUser('other@example.test'));

        $this->withToken($otherUserToken)
            ->deleteJson('/api/reports/'.$report->id)
            ->assertForbidden()
            ->assertJsonPath('success', false);

        $ownerToken = auth('api')->login(User::query()->findOrFail($report->user_id));

        $this->withToken($ownerToken)
            ->deleteJson('/api/reports/'.$report->id)
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseMissing('reports', ['id' => $report->id]);
    }

    public function test_api_not_found_and_validation_errors_use_the_api_json_shape(): void
    {
        $this->getJson('/api/reports/999')
            ->assertNotFound()
            ->assertJsonPath('success', false)
            ->assertJsonPath('message', 'Data tidak ditemukan.');

        $token = auth('api')->login($this->createUser('reporter@example.test'));

        $this->withToken($token)
            ->postJson('/api/reports', [])
            ->assertUnprocessable()
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['errors' => ['title', 'description', 'region_id']]);
    }

    public function test_cors_preflight_allows_configured_frontend_origin(): void
    {
        $this->options('/api/reports', [], [
            'Origin' => 'http://127.0.0.1:3000',
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'authorization,content-type',
        ])
            ->assertNoContent()
            ->assertHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:3000');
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

    private function createReport(Region $region, User $user, array $overrides = []): Report
    {
        return Report::query()->create(array_merge([
            'user_id' => $user->id,
            'region_id' => $region->id,
            'title' => 'Kondisi jalan',
            'description' => 'Laporan pengujian.',
            'address_text' => 'Alamat uji',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'severity' => 'sedang',
            'status' => 'pending',
        ], $overrides));
    }
}
