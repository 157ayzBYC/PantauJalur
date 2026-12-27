<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreReportRequest;
use App\Models\Report;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

class ReportController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $reports = Report::query()
            ->with([
                'user:id,name',
                'region:id,code,name',
                'tags:id,name,slug',
            ])
            ->when($request->query('region_id'), fn (Builder $query, $regionId) => $query->where('region_id', $regionId))
            ->when($request->query('status'), fn (Builder $query, $status) => $query->where('status', $status))
            ->when($request->query('severity'), fn (Builder $query, $severity) => $query->where('severity', $severity))
            ->when($request->query('tag'), function (Builder $query, $tag): void {
                $query->whereHas('tags', function (Builder $tagQuery) use ($tag): void {
                    $tagQuery->where('slug', $tag)
                        ->orWhere('name', $tag);

                    if (is_numeric($tag)) {
                        $tagQuery->orWhereKey((int) $tag);
                    }
                });
            })
            ->when($request->query('search'), function (Builder $query, $search): void {
                $query->where(function (Builder $searchQuery) use ($search): void {
                    $searchQuery->where('title', 'like', '%'.$search.'%')
                        ->orWhere('description', 'like', '%'.$search.'%')
                        ->orWhere('address_text', 'like', '%'.$search.'%');
                });
            })
            ->latest()
            ->paginate(15)
            ->withQueryString();

        return response()->json([
            'success' => true,
            'message' => 'Daftar laporan berhasil diambil.',
            'data' => $reports,
        ]);
    }

    public function show(Report $report): JsonResponse
    {
        $report->load([
            'user',
            'region',
            'tags:id,name,slug',
        ])->loadCount(['confirmations as votes_count']);

        return response()->json([
            'success' => true,
            'message' => 'Detail laporan berhasil diambil.',
            'data' => $report,
        ]);
    }

    public function store(StoreReportRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $tagIds = $validated['tag_ids'] ?? [];
        $photoPath = null;

        if ($request->hasFile('photo')) {
            $photoPath = $request->file('photo')->store('reports', 'public');

            if (! is_string($photoPath)) {
                throw new \RuntimeException('Foto laporan gagal disimpan.');
            }
        }

        try {
            $report = DB::transaction(function () use ($validated, $tagIds, $request, $photoPath): Report {
                $report = Report::query()->create([
                    'user_id' => $request->user('api')->id,
                    'region_id' => $validated['region_id'],
                    'title' => $validated['title'],
                    'description' => $validated['description'],
                    'address_text' => $validated['address_text'] ?? '',
                    'latitude' => $validated['latitude'],
                    'longitude' => $validated['longitude'],
                    'photo_path' => $photoPath,
                    'severity' => $validated['severity'],
                    'status' => 'pending',
                ]);

                $report->tags()->sync($tagIds);

                return $report;
            });
        } catch (Throwable $exception) {
            try {
                $this->deleteReportPhoto($photoPath);
            } catch (Throwable $cleanupException) {
                Log::error('Foto laporan gagal dibersihkan setelah pembuatan laporan gagal.', [
                    'photo_path' => $photoPath,
                    'exception' => $cleanupException,
                ]);
            }

            throw $exception;
        }

        $report->load([
            'user:id,name',
            'region:id,code,name',
            'tags:id,name,slug',
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Laporan berhasil dibuat.',
            'data' => $report,
        ], Response::HTTP_CREATED);
    }

    public function destroy(Request $request, Report $report): JsonResponse
    {
        $user = $request->user('api');

        if (
            (int) $report->user_id !== (int) $user->id
            && ! in_array($user->role, ['moderator', 'admin'], true)
        ) {
            return response()->json([
                'success' => false,
                'message' => 'Anda tidak memiliki izin untuk menghapus laporan ini.',
            ], Response::HTTP_FORBIDDEN);
        }

        $photoPath = $report->photo_path;
        $report->delete();
        $this->deleteReportPhoto($photoPath);

        return response()->json([
            'success' => true,
            'message' => 'Laporan berhasil dihapus.',
            'data' => ['id' => $report->id],
        ]);
    }

    public function vote(Request $request, Report $report): JsonResponse
    {
        return $this->confirm($request, $report);
    }

    public function confirm(Request $request, Report $report): JsonResponse
    {
        $userId = $request->user('api')->id;

        $votesCount = DB::transaction(function () use ($report, $userId): ?int {
            $lockedReport = Report::query()
                ->whereKey($report->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedReport->confirmations()->where('user_id', $userId)->exists()) {
                return null;
            }

            $lockedReport->confirmations()->create([
                'user_id' => $userId,
                'vote_type' => 'still_active',
            ]);
            $lockedReport->increment('confirm_count');

            return (int) $lockedReport->confirm_count;
        });

        if ($votesCount === null) {
            return response()->json([
                'success' => false,
                'message' => 'Anda sudah pernah mengonfirmasi laporan ini.',
            ], Response::HTTP_CONFLICT);
        }

        return response()->json([
            'success' => true,
            'message' => 'Konfirmasi laporan berhasil.',
            'data' => [
                'report_id' => $report->id,
                'votes_count' => $votesCount,
            ],
        ]);
    }

    private function deleteReportPhoto(?string $photoPath): void
    {
        if ($photoPath === null) {
            return;
        }

        $photoPath = str_replace('\\', '/', $photoPath);

        if (
            ! str_starts_with($photoPath, 'reports/')
            || str_contains(substr($photoPath, strlen('reports/')), '/')
        ) {
            return;
        }

        $disk = Storage::disk('public');

        if ($disk->exists($photoPath) && ! $disk->delete($photoPath)) {
            throw new \RuntimeException('Foto laporan gagal dihapus dari storage.');
        }
    }
}
