<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class AuthApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_registration_creates_a_warga_and_returns_a_token(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Warga Uji',
            'email' => 'warga@example.test',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'role' => User::ROLE_ADMIN,
        ]);

        $response
            ->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.user.role', User::ROLE_WARGA)
            ->assertJsonPath('data.token_type', 'bearer');

        $user = User::query()->where('email', 'warga@example.test')->firstOrFail();

        $this->assertSame(User::ROLE_WARGA, $user->role);
        $this->assertTrue(Hash::check('password123', $user->password));
    }

    public function test_token_authenticates_user_and_logout_revokes_token(): void
    {
        $user = $this->createUser('warga@example.test', User::ROLE_WARGA);
        $token = auth('api')->login($user);

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertOk()
            ->assertJsonPath('data.id', $user->id);

        $this->withToken($token)
            ->postJson('/api/auth/logout')
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertUnauthorized();
    }

    public function test_moderation_route_requires_a_moderator_or_admin(): void
    {
        $warga = $this->createUser('warga@example.test', User::ROLE_WARGA);
        $wargaToken = auth('api')->login($warga);

        $this->withToken($wargaToken)
            ->getJson('/api/moderation/ping')
            ->assertForbidden();

        $moderator = $this->createUser('moderator@example.test', User::ROLE_MODERATOR);
        $moderatorToken = auth('api')->login($moderator);

        $this->withToken($moderatorToken)
            ->getJson('/api/moderation/ping')
            ->assertOk()
            ->assertJsonPath('success', true);
    }

    private function createUser(string $email, string $role): User
    {
        $user = new User([
            'name' => 'User Test',
            'email' => $email,
            'password' => 'password123',
        ]);
        $user->forceFill(['role' => $role])->save();

        return $user;
    }
}
