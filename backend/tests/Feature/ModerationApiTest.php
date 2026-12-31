<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Region;
use App\Models\Report;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ModerationApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_warga_is_forbidden_from_all_moderation_endpoints(): void
    {
        $region = $this->createRegion('WARGA');
        $report = $this->createReport($region);
        $token = auth('api')->login($this->createUser('warga@example.test', User::ROLE_WARGA));

        $this->withToken($token)
            ->getJson('/api/moderation/reports')
            ->assertForbidden();

        $this->withToken($token)
            ->patchJson('/api/moderation/reports/'.$report->id.'/status', ['status' => 'verified'])
            ->assertForbidden();

        $this->withToken($token)
            ->getJson('/api/moderation/audit-logs')
            ->assertForbidden();
    }

    public function test_moderator_can_list_own_region_and_update_report_with_audit_log(): void
    {
        $moderatorRegion = $this->createRegion('MOD');
        $otherRegion = $this->createRegion('OTHER');
        $report = $this->createReport($moderatorRegion);
        $this->createReport($otherRegion, ['title' => 'Laporan wilayah lain']);
        $moderator = $this->createUser('moderator@example.test', User::ROLE_MODERATOR, $moderatorRegion->id);
        $token = auth('api')->login($moderator);

        $this->withToken($token)
            ->getJson('/api/moderation/reports?region_id='.$otherRegion->id)
            ->assertOk()
            ->assertJsonPath('data.per_page', 15)
            ->assertJsonPath('data.total', 0);

        $this->withToken($token)
            ->getJson('/api/moderation/reports')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.data.0.id', $report->id)
            ->assertJsonPath('data.data.0.user.name', 'User Test')
            ->assertJsonPath('data.data.0.region.code', 'MOD');

        $this->withToken($token)
            ->patchJson('/api/moderation/reports/'.$report->id.'/status', [
                'status' => 'verified',
                'note' => 'Bukti telah diperiksa.',
            ])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.report.status', 'verified')
            ->assertJsonPath('data.audit_log.action', 'report.status_updated');

        $this->assertDatabaseHas('reports', [
            'id' => $report->id,
            'status' => 'verified',
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $moderator->id,
            'action' => 'report.status_updated',
            'target_type' => 'report',
            'target_id' => $report->id,
            'old_status' => 'pending',
            'new_status' => 'verified',
            'note' => 'Bukti telah diperiksa.',
        ]);
    }

    public function test_moderator_cannot_update_a_report_outside_their_region(): void
    {
        $moderatorRegion = $this->createRegion('MOD');
        $report = $this->createReport($this->createRegion('OTHER'));
        $token = auth('api')->login(
            $this->createUser('moderator@example.test', User::ROLE_MODERATOR, $moderatorRegion->id),
        );

        $this->withToken($token)
            ->patchJson('/api/moderation/reports/'.$report->id.'/status', ['status' => 'verified'])
            ->assertForbidden()
            ->assertJsonPath('success', false);

        $this->assertDatabaseHas('reports', [
            'id' => $report->id,
            'status' => 'pending',
        ]);
        $this->assertDatabaseCount('audit_logs', 0);
    }

    public function test_only_admin_can_read_paginated_filtered_audit_logs(): void
    {
        $admin = $this->createUser('admin@example.test', User::ROLE_ADMIN);
        $actor = $this->createUser('actor@example.test', User::ROLE_MODERATOR);
        AuditLog::query()->create([
            'user_id' => $actor->id,
            'action' => 'report.status_updated',
            'target_type' => 'report',
            'target_id' => 42,
            'old_status' => 'pending',
            'new_status' => 'rejected',
            'note' => 'Laporan duplikat.',
        ]);

        $this->withToken(auth('api')->login($admin))
            ->getJson('/api/moderation/audit-logs?action=report.status_updated&user_id='.$actor->id.'&target_id=42')
            ->assertOk()
            ->assertJsonPath('data.per_page', 20)
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.data.0.user.id', $actor->id)
            ->assertJsonPath('data.data.0.user.role', User::ROLE_MODERATOR);

        $this->withToken(auth('api')->login($actor))
            ->getJson('/api/moderation/audit-logs')
            ->assertForbidden();
    }

    public function test_unauthenticated_csv_export_returns_json_401_for_any_accept_header(): void
    {
        foreach (['text/csv', null] as $accept) {
            $server = $accept === null ? [] : ['HTTP_ACCEPT' => $accept];

            $this->call('GET', '/api/admin/reports/export', [], [], [], $server)
                ->assertUnauthorized()
                ->assertJsonPath('success', false)
                ->assertJsonPath('message', 'Autentikasi diperlukan.');
        }
    }

    public function test_csv_export_enforces_roles_and_moderator_region_scope(): void
    {
        $malang = $this->createRegion('malang_kota');
        $batu = $this->createRegion('kota_batu');
        $malangReport = $this->createReport($malang, ['title' => 'Laporan Malang']);
        $this->createReport($batu, ['title' => 'Laporan Batu']);

        $warga = $this->createUser('warga-export@example.test', User::ROLE_WARGA);
        $this->withToken(auth('api')->login($warga))
            ->get('/api/admin/reports/export')
            ->assertForbidden();

        $unassignedModerator = $this->createUser(
            'unassigned-mod-export@example.test',
            User::ROLE_MODERATOR,
        );
        $this->withToken(auth('api')->login($unassignedModerator))
            ->get('/api/admin/reports/export')
            ->assertForbidden();

        $moderator = $this->createUser('mod-export@example.test', User::ROLE_MODERATOR, $malang->id);
        $modToken = auth('api')->login($moderator);

        $modFilteredResponse = $this->withToken($modToken)
            ->get('/api/admin/reports/export?region_id='.$batu->id);
        $modFilteredResponse->assertOk();
        $this->assertStringNotContainsString('Laporan Batu', $modFilteredResponse->streamedContent());

        $modResponse = $this->withToken($modToken)
            ->get('/api/admin/reports/export');

        $modResponse->assertOk();
        $this->assertStringContainsString('text/csv', (string) $modResponse->headers->get('content-type'));
        $this->assertStringContainsString('attachment;', (string) $modResponse->headers->get('content-disposition'));
        $modCsv = $modResponse->streamedContent();
        $this->assertStringContainsString('Laporan Malang', $modCsv);
        $this->assertStringNotContainsString('Laporan Batu', $modCsv);

        $admin = $this->createUser('admin-export@example.test', User::ROLE_ADMIN);
        $adminResponse = $this->withToken(auth('api')->login($admin))
            ->get('/api/admin/reports/export');

        $adminResponse->assertOk();
        $adminCsv = $adminResponse->streamedContent();
        $this->assertStringContainsString('Laporan Malang', $adminCsv);
        $this->assertStringContainsString('Laporan Batu', $adminCsv);
        $this->assertStringContainsString((string) $malangReport->id, $adminCsv);
    }

    public function test_status_validation_and_missing_report_use_json_errors(): void
    {
        $region = $this->createRegion('MOD');
        $token = auth('api')->login(
            $this->createUser('moderator@example.test', User::ROLE_MODERATOR, $region->id),
        );

        $this->withToken($token)
            ->patchJson('/api/moderation/reports/999/status', ['status' => 'invalid'])
            ->assertUnprocessable()
            ->assertJsonPath('success', false)
            ->assertJsonStructure(['errors' => ['status']]);

        $this->withToken($token)
            ->patchJson('/api/moderation/reports/999/status', ['status' => 'verified'])
            ->assertNotFound()
            ->assertJsonPath('success', false)
            ->assertJsonPath('data', null);
    }

    private function createRegion(string $code): Region
    {
        return Region::query()->create([
            'code' => $code,
            'name' => 'Wilayah '.$code,
        ]);
    }

    private function createUser(string $email, string $role, ?int $regionId = null): User
    {
        $user = new User([
            'name' => 'User Test',
            'email' => $email,
            'password' => 'password123',
        ]);
        $user->forceFill([
            'role' => $role,
            'region_id' => $regionId,
        ])->save();

        return $user;
    }

    private function createReport(Region $region, array $overrides = []): Report
    {
        $reporter = $this->createUser('reporter'.$region->id.'@example.test', User::ROLE_WARGA);

        return Report::query()->create(array_merge([
            'user_id' => $reporter->id,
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
