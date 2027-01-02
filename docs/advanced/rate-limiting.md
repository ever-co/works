---
id: rate-limiting
title: Rate Limiting
sidebar_label: Rate Limiting
sidebar_position: 9
---

# Rate Limiting

The Ever Works platform uses the NestJS Throttler module to protect API endpoints from abuse. The system implements a multi-tier rate limiting strategy with short, medium, and long windows applied globally via guards.

## Architecture Overview

```
                    Incoming Request
                          |
                 +--------v---------+
                 | AuthSessionGuard |  (APP_GUARD, runs first)
                 +--------+---------+
                          |
                    scope guards
                          |
             +------------v------------+
             | UserAwareThrottlerGuard |  (APP_GUARD, runs last)
             +------------+------------+
                          |
              +-----------+-----------+
              |           |           |
         +----v---+  +---v----+  +---v----+
         | Short  |  | Medium |  |  Long  |
         | 1s/50  |  | 10s/300|  | 60s/1k |
         +----+---+  +---+----+  +---+----+
              |           |           |
              +-----+-----+-----------+
                    |
              All pass? --> Route Handler
              Any fail? --> 429 Too Many Requests
```

## Configuration

The throttler configuration lives in `apps/api/src/config/throttler.config.ts` and defines three concurrent rate windows:

```typescript
// apps/api/src/config/throttler.config.ts
import { ThrottlerModuleOptions } from '@nestjs/throttler';

export const throttlerConfig: ThrottlerModuleOptions = {
	throttlers: [
		{
			name: 'short',
			ttl: 1000, // 1 second window
			limit: 50 // 50 requests per second
		},
		{
			name: 'medium',
			ttl: 10000, // 10 second window
			limit: 300 // 300 requests per 10 seconds
		},
		{
			name: 'long',
			ttl: 60000, // 60 second window
			limit: 1000 // 1000 requests per minute
		}
	]
};
```

The module is registered globally in `ApiModule`:

```typescript
// apps/api/src/api.module.ts
@Module({
	imports: [
		ThrottlerModule.forRootAsync({
			useFactory: () => buildThrottlerConfig()
		})
		// ...
	],
	providers: [
		{
			provide: APP_GUARD,
			useClass: UserAwareThrottlerGuard
		}
	]
})
export class ApiModule {}
```

`buildThrottlerConfig()` returns the windows above and adds the shared counter when one is set (see [Storage Backends](#storage-backends)).

## How Multi-Tier Throttling Works

Each incoming request is checked against all three windows simultaneously. A request is only allowed through if it satisfies **all** tiers:

| Tier   | Window | Limit | Purpose                                   |
| ------ | ------ | ----- | ----------------------------------------- |
| Short  | 1s     | 50    | Burst protection against rapid-fire calls |
| Medium | 10s    | 300   | Sustained traffic smoothing               |
| Long   | 60s    | 1000  | Overall per-minute cap                    |

`UserAwareThrottlerGuard` counts a signed-in caller by user and everyone else by IP address. An integration key has limits of its own.

## Per-Route Customization

Override the global limits on specific routes using the `@Throttle()` decorator:

```typescript
import { Throttle, SkipThrottle } from '@nestjs/throttler';

@Controller('auth')
export class AuthController {
	// Stricter limit for login attempts (5 per 60 seconds)
	@Throttle([{ name: 'long', ttl: 60000, limit: 5 }])
	@Post('login')
	async login(@Body() loginDto: LoginDto) {
		// ...
	}

	// Skip throttling entirely for health checks
	@SkipThrottle()
	@Get('status')
	getStatus() {
		return { status: 'ok' };
	}
}
```

## User-Based Rate Limiting

The global guard, `UserAwareThrottlerGuard` (`apps/api/src/config/user-aware-throttler.guard.ts`), already counts by user. It extends `ThrottlerGuard` and decides whom a request counts for. In short:

```typescript
@Injectable()
export class UserAwareThrottlerGuard extends ThrottlerGuard {
	protected getTracker(req: ThrottledRequest): Promise<string> {
		// The user when there is one, otherwise the IP address
		const userId = firstString(req.user?.userId, req.user?.id, req.user?.sub);
		if (userId) return Promise.resolve(`user:${userId}`);
		return Promise.resolve(`ip:${req.ip}`);
	}
}
```

It runs after `AuthSessionGuard`, so the user is known by then. No controller has to add a guard for this.

## Sensitive Endpoint Protection

Critical endpoints like authentication and password reset should have tighter limits:

```typescript
// Recommended limits for sensitive endpoints
const SENSITIVE_LIMITS = {
	login: { ttl: 60000, limit: 5 }, // 5 attempts/min
	register: { ttl: 3600000, limit: 10 }, // 10 registrations/hour
	forgotPassword: { ttl: 3600000, limit: 3 }, // 3 resets/hour
	verifyEmail: { ttl: 60000, limit: 10 } // 10 verifications/min
};
```

## Response Headers

When rate limiting is active, the Throttler module sets standard headers on every response:

```
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 997
X-RateLimit-Reset: 1709654400
Retry-After: 42          (only on 429 responses)
```

## Storage Backends

By default, each API process counts in its own memory. With several API replicas, set `THROTTLER_REDIS_URL` to the same Redis on every one of them, so that they share one count:

```bash
THROTTLER_REDIS_URL=redis://your-redis.example.com:6379
```

This needs no code change. `buildThrottlerConfig()` in `apps/api/src/config/throttler.config.ts` reads the variable and adds the Redis storage, whose package (`@nest-lab/throttler-storage-redis`) is already a dependency of the API.

If this storage cannot be set up when the API starts, the API logs a warning and starts anyway. The Work SI routes that depend on it then answer `503`, and all other routes count in memory (see [Running Work SI and Company SI](../work-si-hosting.md)).

## Best Practices

1. **Keep global limits generous** -- The default 1000 req/min is appropriate for most API consumers. Tighten only on sensitive endpoints.

2. **Use per-user tracking for authenticated routes** -- IP-based throttling can be too aggressive when many users share a single IP (corporate proxies, NAT).

3. **Separate read and write limits** -- GET endpoints can tolerate higher limits than POST/PUT/DELETE.

4. **Monitor 429 responses** -- Track rate limit rejections in your monitoring dashboard to detect legitimate users hitting limits.

5. **Combine with the security middleware** -- Rate limiting works alongside Helmet and CORS (see [Security Hardening](./security-hardening.md)).

## Troubleshooting

### "Too Many Requests" errors in development

The default limits are generous, but hot-reload during development can trigger them. Either increase limits in development or skip throttling:

```typescript
ThrottlerModule.forRoot({
	throttlers:
		process.env.NODE_ENV === 'development' ? [{ name: 'dev', ttl: 1000, limit: 10000 }] : throttlerConfig.throttlers
});
```

### Rate limits not applying to certain routes

Check if the route uses the `@Public()` decorator -- this skips authentication but NOT the throttler. Throttling still applies. If throttling is explicitly skipped, check for `@SkipThrottle()`.

### Multiple instances counting separately

In production with multiple API replicas, each instance maintains its own in-memory counter. Set `THROTTLER_REDIS_URL` on every replica so all instances share one count (see [Storage Backends](#storage-backends)).

## Related Documentation

- [Security Hardening](./security-hardening.md) -- Helmet, CORS, and CSP configuration
- [Middleware Pipeline](../architecture/middleware-pipeline.md) -- Guard execution order
- [Kubernetes Deployment](../devops/kubernetes.md) -- Multi-replica deployments
- [Monitoring Deep Dive](./monitoring-deep-dive.md) -- Tracking 429 responses
