<?php

use App\Http\Middleware\CheckRole;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use PHPOpenSourceSaver\JWTAuth\Exceptions\JWTException;
use PHPOpenSourceSaver\JWTAuth\Exceptions\TokenExpiredException;
use PHPOpenSourceSaver\JWTAuth\Exceptions\TokenInvalidException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'role' => CheckRole::class,
        ]);
        $middleware->redirectGuestsTo(
            static fn (Request $request): ?string => $request->is('api/*')
                ? null
                : route('login'),
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            static fn (Request $request): bool => $request->is('api/*') || $request->expectsJson(),
        );

        $exceptions->render(
            static fn (AuthenticationException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Autentikasi diperlukan.',
                ], Response::HTTP_UNAUTHORIZED)
                : null,
        );

        $exceptions->render(
            static fn (TokenExpiredException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Token sudah kedaluwarsa.',
                ], Response::HTTP_UNAUTHORIZED)
                : null,
        );

        $exceptions->render(
            static fn (TokenInvalidException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Token tidak valid.',
                ], Response::HTTP_UNAUTHORIZED)
                : null,
        );

        $exceptions->render(
            static fn (JWTException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Token tidak ditemukan atau gagal diproses.',
                ], Response::HTTP_UNAUTHORIZED)
                : null,
        );

        $exceptions->render(
            static fn (ValidationException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Data yang diberikan tidak valid.',
                    'errors' => $e->errors(),
                ], $e->status)
                : null,
        );

        $exceptions->render(
            static fn (NotFoundHttpException $e, Request $request) => $request->is('api/*')
                ? response()->json([
                    'success' => false,
                    'message' => 'Data tidak ditemukan.',
                ], Response::HTTP_NOT_FOUND)
                : null,
        );
    })
    ->create();
