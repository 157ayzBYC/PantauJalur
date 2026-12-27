<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Requests\Auth\RegisterRequest;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Hash;
use PHPOpenSourceSaver\JWTAuth\Exceptions\JWTException;
use PHPOpenSourceSaver\JWTAuth\JWTGuard;
use Symfony\Component\HttpFoundation\Response;

class AuthController extends Controller
{
    public function register(RegisterRequest $request): JsonResponse
    {
        $validated = $request->validated();

        $user = new User;
        $user->name = $validated['name'];
        $user->email = strtolower($validated['email']);
        $user->password = Hash::driver('bcrypt')->make($validated['password']);
        $user->region_id = $validated['region_id'] ?? null;
        $user->role = User::ROLE_WARGA;
        $user->save();

        /** @var JWTGuard $guard */
        $guard = auth('api');
        $token = $guard->login($user);

        return $this->respondWithToken(
            $token,
            $user->load('region:id,code,name'),
            Response::HTTP_CREATED,
            'Registrasi berhasil.',
        );
    }

    public function login(LoginRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $credentials = [
            'email' => strtolower($validated['email']),
            'password' => $validated['password'],
        ];

        /** @var JWTGuard $guard */
        $guard = auth('api');
        $token = $guard->attempt($credentials);

        if (! is_string($token) || $token === '') {
            return response()->json([
                'success' => false,
                'message' => 'Email atau password salah.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        /** @var User $user */
        $user = $guard->user();

        return $this->respondWithToken(
            $token,
            $user->load('region:id,code,name'),
            Response::HTTP_OK,
            'Login berhasil.',
        );
    }

    public function me(): JsonResponse
    {
        /** @var User|null $user */
        $user = auth('api')->user();

        if (! $user) {
            return response()->json([
                'success' => false,
                'message' => 'Autentikasi diperlukan.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        return response()->json([
            'success' => true,
            'data' => $this->formatUser($user->load('region:id,code,name')),
        ]);
    }

    public function logout(): JsonResponse
    {
        try {
            /** @var JWTGuard $guard */
            $guard = auth('api');
            $guard->logout();
        } catch (JWTException) {
            return response()->json([
                'success' => false,
                'message' => 'Token tidak valid atau sudah kedaluwarsa.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        return response()->json([
            'success' => true,
            'message' => 'Logout berhasil.',
        ]);
    }

    private function respondWithToken(string $token, User $user, int $status, string $message): JsonResponse
    {
        /** @var JWTGuard $guard */
        $guard = auth('api');

        return response()->json([
            'success' => true,
            'message' => $message,
            'data' => [
                'access_token' => $token,
                'token_type' => 'bearer',
                'expires_in' => $guard->factory()->getTTL() * 60,
                'user' => $this->formatUser($user),
            ],
        ], $status);
    }

    private function formatUser(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'role' => $user->role,
            'region_id' => $user->region_id,
            'region' => $user->relationLoaded('region') && $user->region
                ? [
                    'id' => $user->region->id,
                    'code' => $user->region->code,
                    'name' => $user->region->name,
                ]
                : null,
            'created_at' => $user->created_at?->toIso8601String(),
        ];
    }
}
