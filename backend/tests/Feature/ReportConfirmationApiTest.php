<?php

namespace Tests\Feature;

use App\Models\Region;
use App\Models\Report;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ReportConfirmationApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_confirmation_requires_authentication(): void
    {
        $report = $this->createReport();

        $this->postJson('/api/reports/'.$report->id.'/confirm')
            ->assertUnauthorized()
            ->assertJsonPath('success', false);
    }

    public function test_confirmation_returns_not_found_for_missing_report(): void
    {
        $token = auth('api')->login($this->createUser('voter@example.test'));

        $this->withToken($token)
            ->postJson('/api/reports/999/confirm')
            ->assertNotFound()
            ->assertJsonPath('success', false);
    }

    public function test_authenticated_user_can_confirm_report_and_counter_is_updated(): void
    {
        $report = $this->createReport();
        $user = $this->createUser('voter@example.test');
        $token = auth('api')->login($user);

        $this->withToken($token)
            ->postJson('/api/reports/'.$report->id.'/confirm')
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.report_id', $report->id)
            ->assertJsonPath('data.votes_count', 1);

        $this->assertDatabaseHas('report_confirmations', [
            'report_id' => $report->id,
            'user_id' => $user->id,
            'vote_type' => 'still_active',
        ]);
        $this->assertDatabaseHas('reports', [
            'id' => $report->id,
            'confirm_count' => 1,
        ]);
    }

    public function test_duplicate_confirmation_returns_conflict_without_incrementing_counter(): void
    {
        $report = $this->createReport();
        $token = auth('api')->login($this->createUser('voter@example.test'));

        $this->withToken($token)
            ->postJson('/api/reports/'.$report->id.'/confirm')
            ->assertOk();

        $this->withToken($token)
            ->postJson('/api/reports/'.$report->id.'/confirm')
            ->assertStatus(409)
            ->assertJsonPath('success', false);

        $this->assertDatabaseCount('report_confirmations', 1);
        $this->assertDatabaseHas('reports', [
            'id' => $report->id,
            'confirm_count' => 1,
        ]);
    }

    private function createReport(): Report
    {
        $region = Region::query()->create([
            'code' => 'TEST',
            'name' => 'Wilayah Uji',
        ]);
        $reporter = $this->createUser('reporter@example.test');

        return Report::query()->create([
            'user_id' => $reporter->id,
            'region_id' => $region->id,
            'title' => 'Kondisi jalan',
            'description' => 'Laporan pengujian.',
            'address_text' => 'Alamat uji',
            'latitude' => -6.2,
            'longitude' => 106.8,
            'severity' => 'sedang',
            'status' => 'pending',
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
}
