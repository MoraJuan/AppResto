import { createApiClient } from '../../shared/api/client';
export const { request, setCsrfToken, sessionExpiredEvent } = createApiClient('/api/v1/plataforma', 'resto-platform');
