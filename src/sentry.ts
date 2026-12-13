import * as Sentry from '@sentry/node';

function isValidDsn(rawDsn: string) {
  if (!rawDsn) return false;
  try {
    const u = new URL(String(rawDsn).trim());
    const projectId = u.pathname.replace(/^\/+/, '').split('/')[0];
    return Boolean(u.username && projectId && (u.protocol === 'https:' || u.protocol === 'http:'));
  } catch {
    return false;
  }
}

function scrubMessage(text: unknown) {
  return String(text || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/chotmau_(?:sid|admin|pin_[^=]+)=[^;\s]+/gi, '[redacted-cookie]');
}

let initializedDsn = '';

export function createSentryReporter(dsn = process.env.SENTRY_DSN || '') {
  const normalizedDsn = String(dsn || '').trim();
  const valid = isValidDsn(normalizedDsn);
  const env = process.env.SENTRY_ENV || process.env.NODE_ENV || 'production';

  if (valid && initializedDsn !== normalizedDsn) {
    Sentry.init({
      dsn: normalizedDsn,
      environment: env,
      dataCollection: {
        userInfo: false, cookies: false, httpHeaders: false, httpBodies: [],
        urlQueryParams: false, databaseQueryData: false, stackFrameVariables: false,
      },
      beforeSend(event) {
        if (event.tags?.method && event.tags.method !== 'INTERNAL') {
          delete event.request;
          delete event.transaction;
          delete event.breadcrumbs;
          delete event.contexts?.trace;
        }
        if (event.request) {
          delete event.request.cookies;
          delete event.request.data;
          if (event.request.headers) {
            delete event.request.headers.cookie;
            delete event.request.headers.authorization;
          }
        }
        if (event.user) {
          delete event.user.email;
          delete event.user.ip_address;
        }
        if (event.exception?.values) {
          for (const ex of event.exception.values) {
            if (ex.value) ex.value = scrubMessage(ex.value);
          }
        }
        return event;
      },
    });
    initializedDsn = normalizedDsn;
  }

  return {
    enabled: valid,
    async captureException(err: unknown, context: { method?: string; pathname?: string; statusCode?: number } = {}) {
      if (!valid) return false;
      try {
        const e = err instanceof Error ? err : new Error(scrubMessage(err || 'Unknown error'));
        Sentry.withScope((scope) => {
          scope.setTag('method', String(context.method || 'INTERNAL'));
          scope.setTag('path', String(context.pathname || '/').split('?')[0]);
          scope.setTag('statusCode', String(context.statusCode || 500));
          Sentry.captureException(e);
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
