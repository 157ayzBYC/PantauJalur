<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreCameraRequest;
use App\Http\Requests\UpdateCameraRequest;
use App\Models\Camera;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CameraController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $cameras = Camera::query()
            ->with('region:id,code,name')
            ->when($request->filled('region_id'), fn (Builder $query) => $query->where('region_id', $request->query('region_id')))
            ->when($request->filled('status'), fn (Builder $query) => $query->where('status', $request->query('status')))
            ->orderBy('name')
            ->get();

        return response()->json([
            'success' => true,
            'message' => 'Daftar kamera berhasil diambil.',
            'data' => $cameras,
        ]);
    }

    public function show(Camera $camera): JsonResponse
    {
        $camera->load('region:id,code,name');

        return response()->json([
            'success' => true,
            'message' => 'Detail kamera berhasil diambil.',
            'data' => $camera,
        ]);
    }

    public function store(StoreCameraRequest $request): JsonResponse
    {
        $attributes = $request->validated();
        $attributes['source_type'] = $this->legacyStreamType($attributes['stream_type']);
        $attributes['is_active'] = $attributes['status'] === 'online';

        $camera = Camera::query()->create($attributes);
        $camera->load('region:id,code,name');

        return response()->json([
            'success' => true,
            'message' => 'Kamera berhasil dibuat.',
            'data' => $camera,
        ], Response::HTTP_CREATED);
    }

    public function update(UpdateCameraRequest $request, Camera $camera): JsonResponse
    {
        $attributes = $request->validated();

        if (array_key_exists('stream_type', $attributes)) {
            $attributes['source_type'] = $this->legacyStreamType($attributes['stream_type']);
        }

        if (array_key_exists('status', $attributes)) {
            $attributes['is_active'] = $attributes['status'] === 'online';
        }

        $camera->update($attributes);
        $camera->load('region:id,code,name');

        return response()->json([
            'success' => true,
            'message' => 'Kamera berhasil diperbarui.',
            'data' => $camera,
        ]);
    }

    public function destroy(Camera $camera): JsonResponse
    {
        $cameraId = $camera->id;
        $camera->delete();

        return response()->json([
            'success' => true,
            'message' => 'Kamera berhasil dihapus.',
            'data' => ['id' => $cameraId],
        ]);
    }

    private function legacyStreamType(string $streamType): string
    {
        return $streamType === 'embed' ? 'iframe' : $streamType;
    }
}
