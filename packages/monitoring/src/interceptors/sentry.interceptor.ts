import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import * as Sentry from '@sentry/nestjs';
import { isSecretKey } from '../redaction/secret-key';
import { redactSecretUrl } from '../redaction/secret-url';

@Injectable()
export class SentryInterceptor implements NestInterceptor {
    intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
        const request = context.switchToHttp().getRequest();
        const { method, headers, body } = request;
        // Recorded URLs never carry a share token or a view session.
        const originalUrl = redactSecretUrl(request.originalUrl);

        if (request.user) {
            Sentry.setUser({
                id: request.user.id,
                email: request.user.email,
                username: request.user.username,
            });
        }

        // Set request context
        Sentry.setContext('request', {
            method,
            url: originalUrl,
            headers: this.sanitizeHeaders(headers),
            body: this.sanitizeBody(body),
        });

        Sentry.setTag('transaction', `${method} ${originalUrl}`);

        return next.handle().pipe(
            catchError((error) => {
                Sentry.captureException(error, {
                    tags: {
                        endpoint: `${method} ${originalUrl}`,
                        statusCode: error.status || 500,
                    },
                    extra: {
                        requestBody: this.sanitizeBody(body),
                        userAgent: headers['user-agent'],
                    },
                });

                return throwError(() => error);
            }),
        );
    }

    private sanitizeHeaders(headers: any): any {
        const entries = Object.entries(headers ?? {});
        return Object.fromEntries(entries.filter(([name]) => !isSecretKey(name)));
    }

    private sanitizeBody(body: any): any {
        if (!body || typeof body !== 'object') return body;

        if (Array.isArray(body)) {
            return body.map((item) => this.sanitizeBody(item));
        }

        const sanitized: Record<string, any> = {};
        for (const key of Object.keys(body)) {
            if (isSecretKey(key)) continue;
            sanitized[key] = this.sanitizeBody(body[key]);
        }
        return sanitized;
    }
}
