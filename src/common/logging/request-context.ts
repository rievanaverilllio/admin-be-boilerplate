import { ulid } from 'ulid';
import type { Request } from 'express';
import type { PermissionKey } from '../constants/permissions.constants.js';

/**
 * Strict safe format for externally provided X-Correlation-ID (BE-L4):
 * Prevents header injection, log forging, and oversized payloads.
 */
const VALID_CORRELATION_ID_REGEX = /^[A-Za-z0-9_-]{8,128}$/;

export function isValidCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && VALID_CORRELATION_ID_REGEX.test(value);
}

export function generateCorrelationId(): string {
  return `req_${ulid()}`;
}

export function generateRequestId(): string {
  return `api_${ulid()}`;
}

export function generateErrorReferenceId(): string {
  return `err_${ulid()}`;
}

export function generateAuditEventId(): string {
  return `evt_${ulid()}`;
}

export function resolveCorrelationId(headerValue: string | string[] | undefined): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  const trimmed = candidate?.trim();
  if (trimmed && isValidCorrelationId(trimmed)) {
    return trimmed;
  }
  return generateCorrelationId();
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  status: string;
  isPlatformAdmin: boolean;
  sessionId: string;
  tokenTenantId?: string;
}

export interface VerifiedTenantContext {
  id: string;
  slug: string;
  name: string;
  status: string;
  roleId: string;
  roleKey: string;
  permissions: PermissionKey[];
}

export interface RequestContext {
  correlationId: string;
  requestId: string;
  startedAt: number;
  actorId?: string;
  actorRef?: string;
  tenantId?: string;
  tenantRef?: string;
  errorLogged?: boolean;
}

export interface AppRequest extends Request {
  context: RequestContext;
  user?: AuthenticatedUser;
  tenant?: VerifiedTenantContext;
}

/**
 * Extracts a safe route template (e.g. /api/v1/projects/:id) without raw query strings
 * or untrusted path parameter values (BE-L4 & BE-L7).
 */
export function extractRouteTemplate(req: Request): string {
  const baseUrl = req.baseUrl || '';
  const routePath = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof routePath === 'string') {
    const normalizedRoute = routePath === '/' ? '' : routePath;
    return `${baseUrl}${normalizedRoute}` || '/';
  }
  // Fallback when no route matched (e.g. 404): strip query string completely
  const pathOnly = (req.originalUrl || req.url || '/').split('?')[0] ?? '/';
  return pathOnly.slice(0, 128);
}
