<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\UpdateReportStatusRequest;
use App\Models\AuditLog;
use App\Models\Report;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class ModerationController extends Controller
{
    public function reports(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user('api');
        $reports = Report::query()
            ->with([
                'user:id,name',
                'region:id,code,name',
                'tags:id,name,slug',
            ])
            ->when($request->query('region_id'), fn (Builder $query, $regionId) => $query->where('region_id', $regionId))
            ->when($request->query('status'), fn (Builder $query, $status) => $query->where('status', $status))
            ->when($request->query('severity'), fn (Builder $query, $severity) => $query->where('severity', $severity))
            ->when(
                $user->role === User::ROLE_MODERATOR && $user->region_id !== null,
                fn (Builder $query) => $query->where('region_id', $user->region_id),
            )
            ->when($request->filled('search'), function (Builder $query) use ($request): void {
                $search = $request->query('search');
                $query->where(function (Builder $searchQuery) use ($search): void {
                    $searchQuery->where('title', 'like', '%'.$search.'%')
                        ->orWhere('description', 'like', '%'.$search.'%')
                        ->orWhere('address_text', 'like', '%'.$search.'%');
                });
            })
            ->orderByRaw("CASE WHEN status = 'pending' THEN 0 ELSE 1 END")
            ->latest()
            ->paginate(15)
            ->withQueryString();

        return response()->json([
            'success' => true,
            'message' => 'Antrean moderasi berhasil diambil.',
            'data' => $reports,
        ]);
    }

    public function updateReportStatus(UpdateReportStatusRequest $request, int $id): JsonResponse
    {
        /** @var User $user */
        $user = $request->user('api');
        $validated = $request->validated();

        return DB::transaction(function () use ($id, $user, $validated): JsonResponse {
            $report = Report::query()->whereKey($id)->lockForUpdate()->first();

            if (! $report) {
                return response()->json([
                    'success' => false,
                    'message' => 'Laporan tidak ditemukan.',
                    'data' => null,
                ], Response::HTTP_NOT_FOUND);
            }

            if (! $user->canModerateRegion((int) $report->region_id)) {
                return response()->json([
                    'success' => false,
                    'message' => 'Anda tidak memiliki akses untuk memoderasi laporan di wilayah ini.',
                    'data' => null,
                ], Response::HTTP_FORBIDDEN);
            }

            $oldStatus = $report->status;
            $report->update(['status' => $validated['status']]);

            $auditLog = AuditLog::query()->create([
                'user_id' => $user->id,
                'action' => 'report.status_updated',
                'target_type' => 'report',
                'target_id' => $report->id,
                'old_status' => $oldStatus,
                'new_status' => $report->status,
                'note' => $validated['note'] ?? null,
            ]);

            $report->load([
                'user:id,name',
                'region:id,code,name',
                'tags:id,name,slug',
            ]);

            return response()->json([
                'success' => true,
                'message' => 'Status laporan berhasil diperbarui.',
                'data' => [
                    'report' => $report,
                    'audit_log' => $auditLog,
                ],
            ]);
        });
    }

    public function auditLogs(Request $request): JsonResponse
    {
        $auditLogs = AuditLog::query()
            ->with('user:id,name,role')
            ->when($request->query('action'), fn (Builder $query, $action) => $query->where('action', $action))
            ->when($request->query('user_id'), fn (Builder $query, $userId) => $query->where('user_id', $userId))
            ->when($request->query('target_id'), fn (Builder $query, $targetId) => $query->where('target_id', $targetId))
            ->latest()
            ->paginate(20)
            ->withQueryString();

        return response()->json([
            'success' => true,
            'message' => 'Riwayat audit berhasil diambil.',
            'data' => $auditLogs,
        ]);
    }
}
