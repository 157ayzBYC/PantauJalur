<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Tag;
use Illuminate\Http\JsonResponse;

class TagController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'message' => 'Daftar tag berhasil diambil.',
            'data' => Tag::query()
                ->orderBy('name')
                ->get(['id', 'name', 'slug']),
        ]);
    }
}
